/**
 * Billing helpers shared by the user and admin billing routes.
 *
 * The rules themselves (prices, extensions, approvals) live in the database
 * (migration 0014), so a payment can never be approved or priced by the
 * browser. This file only reads the result and turns database errors into
 * API errors.
 */
import { HttpError, logError } from './errors.js';

export const PLAN_CODES = ['free', 'basic', 'business'] as const;
export type PlanCode = (typeof PLAN_CODES)[number];
export const RENEW_MONTHS = [1, 3, 6, 12] as const;

export interface PlanRow {
  code: string;
  name: string;
  price_mnt: number;
  dynamic_limit: number;
  rank: number;
  active?: boolean;
}

export interface SubscriptionRow {
  user_id: string;
  plan_code: string;
  trial_ends_at: string | null;
  paid_until: string | null;
  bonus_until: string | null;
  unlimited: boolean;
  qr_limit_override: number | null;
  custom_price_mnt: number | null;
  reference: string;
  suspended: boolean;
  revoked: boolean;
  note?: string | null;
  last_paid_at?: string | null;
  /** Migration 0016: end of the Free window after a trial; null for accounts from before. */
  free_until?: string | null;
}

export interface ClaimRow {
  id: string;
  user_id: string;
  kind: 'renew' | 'upgrade';
  plan_code: string;
  months: number;
  amount_mnt: number;
  reference: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  paid_mnt?: number | null;
  decision_note?: string | null;
  decided_at?: string | null;
  created_at: string;
}

export type BillingStatus = 'unlimited' | 'trial' | 'active' | 'bonus' | 'expired' | 'suspended' | 'revoked' | 'free';

function ms(v: string | null | undefined): number | null {
  if (!v) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
}

/** End of access as an ISO string; null for unlimited or when there is none. Same rule as `_billing_access_until`. */
export function accessUntil(s: SubscriptionRow): string | null {
  if (s.unlimited) return null;
  const times = [ms(s.trial_ends_at), ms(s.paid_until), ms(s.bonus_until)].filter((t): t is number => t !== null);
  return times.length ? new Date(Math.max(...times)).toISOString() : null;
}

/** What the person sees as the state of their account. */
export function billingStatus(s: SubscriptionRow, now = Date.now()): BillingStatus {
  if (s.revoked) return 'revoked';
  if (s.suspended) return 'suspended';
  if (s.unlimited) return 'unlimited';
  if (s.plan_code === 'free') return 'free';
  if ((ms(s.paid_until) ?? 0) > now) return 'active';
  if ((ms(s.bonus_until) ?? 0) > now) return 'bonus';
  if ((ms(s.trial_ends_at) ?? 0) > now) return 'trial';
  // Since 0016 an ended trial or paid period falls back to Үнэгүй (accounts from before do not).
  if (s.free_until) return 'free';
  return 'expired';
}

/** Whole days left, rounded up; null when there is no end. */
export function daysLeft(s: SubscriptionRow, now = Date.now()): number | null {
  const until = ms(accessUntil(s));
  if (until === null) return s.unlimited || s.plan_code === 'free' ? null : 0;
  return Math.max(0, Math.ceil((until - now) / 86_400_000));
}

/** Renewal price for `months`. Same rule as `billing_quote`: 12 months cost 10. */
export function renewAmount(monthly: number, months: number): number {
  return monthly * (months === 12 ? 10 : months);
}

/** The monthly price this account pays for a plan: its agreed price applies to its own plan only. */
export function monthlyPrice(plan: PlanRow, s: SubscriptionRow | null): number {
  if (s && s.custom_price_mnt !== null && s.custom_price_mnt !== undefined && s.plan_code === plan.code) return s.custom_price_mnt;
  return plan.price_mnt;
}

const VALIDATION: Record<string, [string, string]> = {
  invalid_plan: ['plan_code', 'Ийм багц алга'],
  invalid_months: ['months', 'Хугацаа буруу'],
  invalid_kind: ['kind', 'Хүсэлтийн төрөл буруу'],
  invalid_days: ['days', 'Хоногийн тоо буруу'],
  invalid_action: ['action', 'Үйлдэл буруу'],
  invalid_amount: ['paid_mnt', 'Дүн буруу'],
  unlimited_account: ['_', 'Хугацаагүй эрхтэй бүртгэл'],
};

/** True when the billing tables or functions are not in the database yet (migration 0014 not run). */
export function isBillingMissing(err: { code?: string; message?: string } | null | undefined): boolean {
  return err?.code === 'PGRST202' || err?.code === 'PGRST205' || err?.code === '42P01' || err?.code === '42883';
}

/** Maps an error from a billing RPC to an API error. */
export function billingRpcError(err: { code?: string; message?: string } | null): HttpError {
  if (isBillingMissing(err)) {
    logError('billing', err);
    return new HttpError('billing_unavailable', 'Төлбөрийн хэсэг одоохондоо идэвхжээгүй байна');
  }
  const msg = err?.message ?? '';
  if (err?.code === 'P0001') {
    if (msg.includes('claim_not_open')) return new HttpError('claim_not_open', 'Энэ хүсэлт шийдэгдсэн байна');
    if (msg.includes('claim_open')) return new HttpError('claim_open', 'Танд хүлээгдэж буй хүсэлт байна');
    if (msg.includes('account_blocked')) return new HttpError('account_blocked', 'Бүртгэл түр хаагдсан байна');
    if (msg.includes('not_upgradable')) return new HttpError('not_upgradable', 'Энэ багц руу одоо ахиулах боломжгүй');
    if (msg.includes('no_subscription')) return new HttpError('not_found');
    if (msg.includes('no_profile')) return new HttpError('no_profile');
    if (msg.includes('forbidden')) return new HttpError('forbidden');
    for (const [code, [field, text]] of Object.entries(VALIDATION)) {
      if (msg.includes(code)) return new HttpError('validation', text, { [field]: text });
    }
  }
  logError('billing', err);
  return new HttpError('server_error');
}
