import { Router } from 'express';
import { getAdmin, getAuth } from '../lib/auth.js';
import {
  RENEW_MONTHS,
  accessUntil,
  billingRpcError,
  billingStatus,
  daysLeft,
  isBillingMissing,
  monthlyPrice,
  renewAmount,
  type ClaimRow,
  type PlanRow,
  type SubscriptionRow,
} from '../lib/billing.js';
import { HttpError, asyncHandler, sendError, zodFields } from '../lib/errors.js';
import { appOrigin, supabaseUrl } from '../lib/env.js';
import { claimMessage, notifyAdmin, telegramConfigured } from '../lib/notify.js';
import { emailConfigured, sendEmail } from '../lib/email.js';
import { reminderEmail } from '../lib/reminders.js';
import { isUuid } from '../lib/gate.js';
import type { AdminClient } from '../lib/supabase.js';
import {
  adminApproveClaimSchema,
  adminBlockSchema,
  adminBonusSchema,
  adminRejectClaimSchema,
  billingClaimSchema,
  billingConfigSchema,
  claimsListQuerySchema,
} from '../lib/validation.js';

const PLAN_COLUMNS = 'code, name, price_mnt, dynamic_limit, rank';
const CLAIM_COLUMNS = 'id, user_id, kind, plan_code, months, amount_mnt, reference, status, paid_mnt, decision_note, decided_at, created_at';
const CONFIG_COLUMNS = 'bank_name, account_number, account_holder, bank_qr_path, support_phone, trial_days, signup_open, updated_at';

interface ConfigRow {
  bank_name: string | null;
  account_number: string | null;
  account_holder: string | null;
  bank_qr_path: string | null;
  support_phone: string | null;
  trial_days: number;
  signup_open?: boolean;
  updated_at?: string;
}

/** Throws billing_unavailable when the billing tables are not there yet, the original error otherwise. */
function check(error: { code?: string; message?: string } | null): void {
  if (!error) return;
  if (isBillingMissing(error)) throw billingRpcError(error);
  throw error;
}

async function plans(admin: AdminClient): Promise<PlanRow[]> {
  const { data, error } = await admin.from('plans').select(PLAN_COLUMNS).eq('active', true).order('rank');
  check(error);
  return (data ?? []) as PlanRow[];
}

async function config(admin: AdminClient): Promise<ConfigRow | null> {
  const { data, error } = await admin.from('billing_config').select(CONFIG_COLUMNS).eq('id', true).maybeSingle();
  check(error);
  return (data as ConfigRow | null) ?? null;
}

function bankQrUrl(path: string | null): string | null {
  const base = supabaseUrl();
  return path && base ? `${base}/storage/v1/object/public/qrcodes/${path}` : null;
}

function subscriptionOut(s: SubscriptionRow, plan: PlanRow | undefined, planList: PlanRow[] = []) {
  const status = billingStatus(s);
  // On Үнэгүй after a trial or paid period: show that plan, and the end of its edit window.
  const free = status === 'free' && s.plan_code !== 'free' ? planList.find((p) => p.code === 'free') : undefined;
  if (free) {
    const end = s.free_until ? Date.parse(s.free_until) : NaN;
    return {
      plan_code: free.code,
      plan_name: free.name,
      status,
      access_until: s.free_until ?? null,
      days_left: Number.isFinite(end) ? Math.max(0, Math.ceil((end - Date.now()) / 86_400_000)) : 0,
      trial_ends_at: s.trial_ends_at,
      paid_until: s.paid_until,
      bonus_until: s.bonus_until,
      unlimited: false,
      qr_limit: free.dynamic_limit,
      reference: s.reference,
    };
  }
  return {
    plan_code: s.plan_code,
    plan_name: plan?.name ?? s.plan_code,
    status,
    access_until: accessUntil(s),
    days_left: daysLeft(s),
    trial_ends_at: s.trial_ends_at,
    paid_until: s.paid_until,
    bonus_until: s.bonus_until,
    unlimited: s.unlimited,
    qr_limit: s.qr_limit_override ?? plan?.dynamic_limit ?? null,
    reference: s.reference,
  };
}

async function subscriptionWithPlan(admin: AdminClient, s: SubscriptionRow) {
  const planList = await plans(admin);
  return subscriptionOut(s, planList.find((p) => p.code === s.plan_code), planList);
}

function claimOut(c: ClaimRow) {
  return {
    id: c.id,
    kind: c.kind,
    plan_code: c.plan_code,
    months: c.months,
    amount_mnt: c.amount_mnt,
    reference: c.reference,
    status: c.status,
    paid_mnt: c.paid_mnt ?? null,
    decision_note: c.decision_note ?? null,
    decided_at: c.decided_at ?? null,
    created_at: c.created_at,
  };
}

/** Public: whether the login page offers «Бүртгүүлэх» and how long the trial is. Fails closed. */
export function signupStatusRouter(): Router {
  const router = Router();
  router.get(
    '/signup',
    asyncHandler(async (_req, res) => {
      const admin = getAdmin(res);
      const { data, error } = await admin.from('billing_config').select('signup_open, trial_days').eq('id', true).maybeSingle();
      const row = data as { signup_open?: boolean; trial_days?: number } | null;
      res.set('Cache-Control', 'public, max-age=60');
      res.json(error || !row ? { open: false, trial_days: 0 } : { open: row.signup_open === true, trial_days: row.trial_days ?? 14 });
    }),
  );
  return router;
}

/** Endpoints for a signed-in person. Not behind requireActiveAccount: an expired account must be able to pay. */
export function billingRouter(): Router {
  const router = Router();

  router.get(
    '/billing',
    asyncHandler(async (_req, res) => {
      const admin = getAdmin(res);
      const auth = getAuth(res);
      res.set('Cache-Control', 'no-store');
      const planList = await plans(admin);
      const planOut = planList.map((p) => ({ code: p.code, name: p.name, price_mnt: p.price_mnt, dynamic_limit: p.dynamic_limit }));
      if (auth.isAdmin) {
        res.json({ role: 'admin', plans: planOut, subscription: null, open_claim: null, claims: [], payment: null, renew_options: [] });
        return;
      }
      const ensured = await admin.rpc('ensure_subscription', { p_user: auth.userId });
      if (ensured.error) throw billingRpcError(ensured.error);
      const sub = ensured.data as SubscriptionRow;
      const plan = planList.find((p) => p.code === sub.plan_code);

      const { data: claimRows, error: claimError } = await admin
        .from('payment_claims')
        .select(CLAIM_COLUMNS)
        .eq('user_id', auth.userId)
        .order('created_at', { ascending: false })
        .limit(20);
      check(claimError);
      const claims = ((claimRows ?? []) as ClaimRow[]).map(claimOut);
      const blocked = sub.suspended || sub.revoked;
      const cfg = blocked ? null : await config(admin);
      const payment = cfg && cfg.account_number
        ? { bank_name: cfg.bank_name, account_number: cfg.account_number, account_holder: cfg.account_holder, support_phone: cfg.support_phone, bank_qr_url: bankQrUrl(cfg.bank_qr_path) }
        : null;

      const renewOptions = planList
        .filter((p) => p.price_mnt > 0)
        .flatMap((p) => RENEW_MONTHS.map((m) => ({ plan_code: p.code, months: m, amount_mnt: renewAmount(monthlyPrice(p, sub), m) })));

      res.json({
        role: 'user',
        plans: planOut,
        subscription: subscriptionOut(sub, plan, planList),
        open_claim: claims.find((c) => c.status === 'pending') ?? null,
        claims,
        payment,
        renew_options: blocked ? [] : renewOptions,
      });
    }),
  );

  router.post(
    '/billing/quote',
    asyncHandler(async (req, res) => {
      const parsed = billingClaimSchema.safeParse(req.body);
      if (!parsed.success) return sendError(res, 'validation', undefined, zodFields(parsed.error));
      const admin = getAdmin(res);
      const auth = getAuth(res);
      if (auth.isAdmin) return sendError(res, 'forbidden');
      const ensured = await admin.rpc('ensure_subscription', { p_user: auth.userId });
      if (ensured.error) throw billingRpcError(ensured.error);
      const { kind, plan_code, months } = parsed.data;
      const { data, error } = await admin.rpc('billing_quote', { p_user: auth.userId, p_kind: kind, p_plan: plan_code, p_months: months ?? 0 });
      if (error) throw billingRpcError(error);
      res.set('Cache-Control', 'no-store');
      res.json({ kind, plan_code, months: kind === 'upgrade' ? 0 : (months ?? 0), amount_mnt: Number(data) });
    }),
  );

  router.post(
    '/billing/claims',
    asyncHandler(async (req, res) => {
      const parsed = billingClaimSchema.safeParse(req.body);
      if (!parsed.success) return sendError(res, 'validation', undefined, zodFields(parsed.error));
      const admin = getAdmin(res);
      const auth = getAuth(res);
      if (auth.isAdmin) return sendError(res, 'forbidden');
      const { kind, plan_code, months } = parsed.data;
      const { data, error } = await admin.rpc('create_payment_claim', { p_user: auth.userId, p_kind: kind, p_plan: plan_code, p_months: months ?? 0 });
      if (error) throw billingRpcError(error);
      const claim = data as ClaimRow;
      // Tell the admin at once. Awaited (at most a few seconds) because a Worker may stop
      // background work once the response is sent; a failure is logged, never shown.
      if (telegramConfigured()) {
        const plan = (await plans(admin).catch(() => [] as PlanRow[])).find((p) => p.code === claim.plan_code);
        const origin = appOrigin(req);
        await notifyAdmin(
          claimMessage(
            { email: auth.profile.email ?? auth.email, kind: claim.kind, plan_name: plan?.name ?? claim.plan_code, months: claim.months, amount_mnt: claim.amount_mnt, reference: claim.reference },
            origin ? `${origin}/admin` : null,
          ),
        );
      }
      res.status(201).json(claimOut(claim));
    }),
  );

  router.delete(
    '/billing/claims/open',
    asyncHandler(async (_req, res) => {
      const admin = getAdmin(res);
      const auth = getAuth(res);
      const { data, error } = await admin.rpc('cancel_payment_claim', { p_user: auth.userId });
      if (error) throw billingRpcError(error);
      if (!data) return sendError(res, 'not_found');
      res.status(204).end();
    }),
  );

  return router;
}

/** Endpoints for admins. Mounted after requireAdminRole; every RPC checks the admin again in the database. */
export function adminBillingRouter(): Router {
  const router = Router();

  router.get(
    '/admin/billing/claims',
    asyncHandler(async (req, res) => {
      const parsed = claimsListQuerySchema.safeParse(req.query);
      if (!parsed.success) return sendError(res, 'validation', undefined, zodFields(parsed.error));
      const admin = getAdmin(res);
      let q = admin.from('payment_claims').select(CLAIM_COLUMNS);
      if (parsed.data.status !== 'all') q = q.eq('status', parsed.data.status);
      const { data, error } = await q.order('created_at', { ascending: false }).limit(200);
      check(error);
      const rows = (data ?? []) as ClaimRow[];
      const ids = [...new Set(rows.map((r) => r.user_id))];
      const emails = new Map<string, string | null>();
      if (ids.length) {
        const { data: profs, error: profError } = await admin.from('profiles').select('id, email').in('id', ids);
        if (profError) throw profError;
        for (const p of (profs ?? []) as { id: string; email: string | null }[]) emails.set(p.id, p.email);
      }
      res.set('Cache-Control', 'no-store');
      res.json(rows.map((r) => ({ ...claimOut(r), user_id: r.user_id, email: emails.get(r.user_id) ?? null })));
    }),
  );

  router.post(
    '/admin/billing/claims/:id/approve',
    asyncHandler(async (req, res) => {
      const id = String(req.params.id);
      if (!isUuid(id)) return sendError(res, 'not_found');
      const parsed = adminApproveClaimSchema.safeParse(req.body ?? {});
      if (!parsed.success) return sendError(res, 'validation', undefined, zodFields(parsed.error));
      const admin = getAdmin(res);
      const auth = getAuth(res);
      const { data, error } = await admin.rpc('approve_payment_claim', {
        p_claim: id,
        p_admin: auth.userId,
        p_paid_mnt: parsed.data.paid_mnt ?? null,
        p_months: parsed.data.months ?? null,
        p_note: parsed.data.note ?? null,
      });
      if (error) throw billingRpcError(error);
      res.json({ subscription: await subscriptionWithPlan(admin, data as SubscriptionRow) });
    }),
  );

  router.post(
    '/admin/billing/claims/:id/reject',
    asyncHandler(async (req, res) => {
      const id = String(req.params.id);
      if (!isUuid(id)) return sendError(res, 'not_found');
      const parsed = adminRejectClaimSchema.safeParse(req.body ?? {});
      if (!parsed.success) return sendError(res, 'validation', undefined, zodFields(parsed.error));
      const admin = getAdmin(res);
      const auth = getAuth(res);
      const { data, error } = await admin.rpc('reject_payment_claim', { p_claim: id, p_admin: auth.userId, p_note: parsed.data.note ?? null });
      if (error) throw billingRpcError(error);
      res.json(claimOut(data as ClaimRow));
    }),
  );

  router.post(
    '/admin/billing/users/:id/bonus',
    asyncHandler(async (req, res) => {
      const id = String(req.params.id);
      if (!isUuid(id)) return sendError(res, 'not_found');
      const parsed = adminBonusSchema.safeParse(req.body);
      if (!parsed.success) return sendError(res, 'validation', undefined, zodFields(parsed.error));
      const admin = getAdmin(res);
      const auth = getAuth(res);
      const { data, error } = await admin.rpc('grant_bonus', { p_user: id, p_admin: auth.userId, p_days: parsed.data.days, p_note: parsed.data.note ?? null });
      if (error) throw billingRpcError(error);
      res.json({ subscription: await subscriptionWithPlan(admin, data as SubscriptionRow) });
    }),
  );

  router.post(
    '/admin/billing/users/:id/status',
    asyncHandler(async (req, res) => {
      const id = String(req.params.id);
      if (!isUuid(id)) return sendError(res, 'not_found');
      const parsed = adminBlockSchema.safeParse(req.body);
      if (!parsed.success) return sendError(res, 'validation', undefined, zodFields(parsed.error));
      const admin = getAdmin(res);
      const auth = getAuth(res);
      if (id === auth.userId) return sendError(res, 'validation', 'Өөрийн бүртгэлийг хаах боломжгүй');
      const { data, error } = await admin.rpc('set_subscription_block', { p_user: id, p_admin: auth.userId, p_action: parsed.data.action, p_note: parsed.data.note ?? null });
      if (error) throw billingRpcError(error);
      res.json({ subscription: await subscriptionWithPlan(admin, data as SubscriptionRow) });
    }),
  );

  router.get(
    '/admin/billing/users/:id',
    asyncHandler(async (req, res) => {
      const id = String(req.params.id);
      if (!isUuid(id)) return sendError(res, 'not_found');
      const admin = getAdmin(res);
      const { data: sub, error } = await admin.from('subscriptions').select('*').eq('user_id', id).maybeSingle();
      check(error);
      const { data: events, error: evError } = await admin
        .from('billing_events')
        .select('id, type, plan_code, months, amount_mnt, access_until, claim_id, actor_id, note, created_at')
        .eq('user_id', id)
        .order('created_at', { ascending: false })
        .limit(100);
      check(evError);
      const planList = await plans(admin);
      const s = sub as SubscriptionRow | null;
      res.set('Cache-Control', 'no-store');
      res.json({
        subscription: s ? { ...subscriptionOut(s, planList.find((p) => p.code === s.plan_code), planList), suspended: s.suspended, revoked: s.revoked, custom_price_mnt: s.custom_price_mnt, note: s.note ?? null, last_paid_at: s.last_paid_at ?? null } : null,
        events: events ?? [],
      });
    }),
  );

  router.get(
    '/admin/billing/config',
    asyncHandler(async (_req, res) => {
      const admin = getAdmin(res);
      const cfg = await config(admin);
      res.set('Cache-Control', 'no-store');
      res.json(cfg ? { ...cfg, bank_qr_url: bankQrUrl(cfg.bank_qr_path), telegram_configured: telegramConfigured(), email_configured: emailConfigured() } : null);
    }),
  );

  router.put(
    '/admin/billing/config',
    asyncHandler(async (req, res) => {
      const parsed = billingConfigSchema.safeParse(req.body);
      if (!parsed.success) return sendError(res, 'validation', undefined, zodFields(parsed.error));
      const patch: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(parsed.data)) {
        if (v === undefined) continue;
        patch[k] = typeof v === 'string' && v === '' ? null : v;
      }
      if (!Object.keys(patch).length) return sendError(res, 'validation');
      const admin = getAdmin(res);
      const auth = getAuth(res);
      patch.updated_at = new Date().toISOString();
      patch.updated_by = auth.userId;
      const { data, error } = await admin.from('billing_config').update(patch).eq('id', true).select(CONFIG_COLUMNS).maybeSingle();
      check(error);
      if (!data) throw new HttpError('billing_unavailable', 'Төлбөрийн хэсэг одоохондоо идэвхжээгүй байна');
      const cfg = data as ConfigRow;
      res.json({ ...cfg, bank_qr_url: bankQrUrl(cfg.bank_qr_path), telegram_configured: telegramConfigured(), email_configured: emailConfigured() });
    }),
  );

  router.post(
    '/admin/billing/notify-test',
    asyncHandler(async (_req, res) => {
      const auth = getAuth(res);
      if (!telegramConfigured()) return res.json({ configured: false, sent: false });
      const sent = await notifyAdmin(`QR Код Үүсгэгч: туршилтын мэдэгдэл (${auth.profile.email ?? auth.email ?? 'админ'}). Telegram мэдэгдэл ажиллаж байна.`);
      res.json({ configured: true, sent });
    }),
  );

  // A sample 7-day reminder to the admin's own address, in their language.
  router.post(
    '/admin/billing/email-test',
    asyncHandler(async (req, res) => {
      const auth = getAuth(res);
      if (!emailConfigured()) return res.json({ configured: false, sent: false });
      const to = auth.profile.email ?? auth.email;
      if (!to) return res.json({ configured: true, sent: false });
      const lang = typeof req.body?.lang === 'string' ? req.body.lang : 'mn';
      const msg = reminderEmail({ deadline: new Date(Date.now() + 7 * 86_400_000 - 60_000).toISOString(), plan_code: 'business', on_trial: false, lang }, appOrigin());
      const sent = await sendEmail({ to, subject: `[Test] ${msg.subject}`, text: msg.text });
      res.json({ configured: true, sent, to });
    }),
  );

  return router;
}
