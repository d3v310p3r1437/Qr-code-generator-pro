import type { BillingClaim, BillingStatus, ClaimStatus, Me } from '../lib/apiTypes';
import { daysUntil } from './qrMeta';

/** "29,900₮" */
export function fmtMnt(n: number): string {
  return `${Math.round(n).toLocaleString('en-US')}₮`;
}

/** "3 сар"; 12 months cost 10, so it says so. */
export function monthsLabel(m: number): string {
  return m === 12 ? '12 сар (2 сар үнэгүй)' : `${m} сар`;
}

export type Tone = 'ok' | 'warn' | 'bad' | 'muted';

export function statusLabel(s: BillingStatus): { text: string; tone: Tone } {
  switch (s) {
    case 'active': return { text: 'Идэвхтэй', tone: 'ok' };
    case 'trial': return { text: 'Туршилт', tone: 'ok' };
    case 'bonus': return { text: 'Бонус хугацаа', tone: 'ok' };
    case 'unlimited': return { text: 'Хугацаагүй', tone: 'ok' };
    case 'free': return { text: 'Үнэгүй', tone: 'muted' };
    case 'expired': return { text: 'Хугацаа дууссан', tone: 'bad' };
    case 'suspended': return { text: 'Түр хаагдсан', tone: 'bad' };
    case 'revoked': return { text: 'Цуцлагдсан', tone: 'bad' };
  }
}

export function claimStatusLabel(s: ClaimStatus): { text: string; tone: Tone } {
  switch (s) {
    case 'pending': return { text: 'Шалгагдаж байна', tone: 'warn' };
    case 'approved': return { text: 'Баталгаажсан', tone: 'ok' };
    case 'rejected': return { text: 'Татгалзсан', tone: 'bad' };
    case 'cancelled': return { text: 'Цуцалсан', tone: 'muted' };
  }
}

/** One line about what a claim was for: "Энгийн, 3 сар" or "Бизнес руу ахиулах". */
export function claimWhat(c: Pick<BillingClaim, 'kind' | 'plan_code' | 'months'>, planName: (code: string) => string): string {
  return c.kind === 'upgrade' ? `${planName(c.plan_code)} руу ахиулах` : `${planName(c.plan_code)}, ${monthsLabel(c.months)}`;
}

/** Days within which the app warns that access ends. */
export const WARN_DAYS = 7;

/** The account notice shown above every page: expired, or ending soon. Null for admins and open-ended accounts. */
export function accountNotice(me: Pick<Me, 'role' | 'expires_at'>, now = Date.now()): { tone: 'bad' | 'warn'; text: string } | null {
  if (me.role === 'admin' || !me.expires_at) return null;
  const t = Date.parse(me.expires_at);
  if (!Number.isFinite(t)) return null;
  if (t <= now) {
    return { tone: 'bad', text: 'Эрхийн хугацаа дууссан. Хэвлэсэн QR кодууд уншигдсаар байгаа ч шинээр үүсгэх, засах боломжгүй.' };
  }
  const days = Math.ceil((t - now) / 86_400_000);
  if (days <= WARN_DAYS) return { tone: 'warn', text: `Эрхийн хугацаа ${days} хоногийн дараа дуусна.` };
  return null;
}

/** True when the account may not create or edit codes (same rule as the server's requireActiveAccount). */
export function isAccountExpired(me: Pick<Me, 'role' | 'expires_at'>, now = Date.now()): boolean {
  if (me.role === 'admin' || !me.expires_at) return false;
  const t = Date.parse(me.expires_at);
  return Number.isFinite(t) && t <= now;
}

export { daysUntil };

/** Admin history line for one billing event. */
export function eventLabel(type: string): string {
  switch (type) {
    case 'start': return 'Төлбөрийн бүртгэл үүссэн';
    case 'trial': return 'Туршилт эхэлсэн';
    case 'claim': return '«Төлсөн» хүсэлт ирсэн';
    case 'cancel': return 'Хүсэлт цуцалсан';
    case 'approve': return 'Төлбөр баталсан';
    case 'reject': return 'Хүсэлт татгалзсан';
    case 'bonus': return 'Бонус хоног өгсөн';
    case 'suspend': return 'Түр хаасан';
    case 'resume': return 'Дахин нээсэн';
    case 'revoke': return 'Цуцалсан';
    case 'restore': return 'Сэргээсэн';
    case 'manual': return 'Админ огноо, хязгаар өөрчилсөн';
    default: return type;
  }
}

/** Sum of real payments, total and in the current calendar month (Ulaanbaatar time). */
export function revenue(claims: { status: string; paid_mnt: number | null; amount_mnt: number; decided_at: string | null }[], now = new Date()): { month: number; total: number } {
  const ym = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ulaanbaatar', year: 'numeric', month: '2-digit' }).format(d);
  const thisMonth = ym(now);
  let month = 0;
  let total = 0;
  for (const c of claims) {
    if (c.status !== 'approved') continue;
    const paid = c.paid_mnt ?? c.amount_mnt;
    total += paid;
    if (c.decided_at && ym(new Date(c.decided_at)) === thisMonth) month += paid;
  }
  return { month, total };
}
