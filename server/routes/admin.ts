import { Router } from 'express';
import { getAdmin, getAuth, PROFILE_COLUMNS } from '../lib/auth.js';
import { HttpError, asyncHandler, logError, sendError, zodFields } from '../lib/errors.js';
import { billingRpcError, isBillingMissing } from '../lib/billing.js';
import { isUuid } from '../lib/gate.js';
import { QR_COLUMNS, type DbQrRow } from '../lib/qr.js';
import { removeQrStorage, removeUserFolders } from '../lib/storage.js';
import { chunk, fetchAll, type AdminClient } from '../lib/supabase.js';
import { adminCreateUserSchema, adminPatchUserSchema, bulkDeleteSchema } from '../lib/validation.js';
import { rowsToApi } from './qrCodes.js';
import { asPlan } from '../../shared/billing/tiers.js';

interface ProfileRow {
  id: string;
  email: string | null;
  role: string;
  qr_limit: number;
  allowed_qr_types: string[] | null;
  expires_at: string | null;
  created_at?: string;
  /** Migration 0016. */
  plan_code?: string | null;
}

async function qrCounts(admin: AdminClient): Promise<Map<string, number>> {
  const rows = await fetchAll<{ user_id: string }>((from, to) => admin.from('qr_codes').select('user_id').order('id').range(from, to));
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.user_id, (counts.get(r.user_id) ?? 0) + 1);
  return counts;
}

function profileOut(p: ProfileRow, qrCount: number) {
  return {
    id: p.id,
    email: p.email ?? '',
    role: p.role === 'admin' ? 'admin' : 'user',
    qr_limit: p.qr_limit ?? 0,
    qr_count: qrCount,
    allowed_qr_types: Array.isArray(p.allowed_qr_types) && p.allowed_qr_types.length ? p.allowed_qr_types : null,
    expires_at: p.expires_at ?? null,
    created_at: p.created_at ?? null,
    // Plan in force (0016); only the list reads it, edits keep what the list showed.
    ...(p.plan_code !== undefined ? { plan: p.role === 'admin' ? null : asPlan(p.plan_code) } : {}),
  };
}

async function deleteQrRows(admin: AdminClient, rows: DbQrRow[]): Promise<number> {
  if (!rows.length) return 0;
  await removeQrStorage(admin, rows);
  let deleted = 0;
  for (const part of chunk(rows.map((r) => r.id), 150)) {
    // scan_logs and qr_secrets cascade in the migrated schema; delete explicitly for older schemas.
    const logs = await admin.from('scan_logs').delete().in('qr_code_id', part);
    if (logs.error) throw logs.error;
    const secrets = await admin.from('qr_secrets').delete().in('qr_code_id', part);
    if (secrets.error) throw secrets.error;
    const { data, error } = await admin.from('qr_codes').delete().in('id', part).select('id');
    if (error) throw error;
    deleted += (data ?? []).length;
  }
  return deleted;
}

export function adminRouter(): Router {
  const router = Router();

  router.get(
    '/admin/users',
    asyncHandler(async (_req, res) => {
      const admin = getAdmin(res);
      const list = (cols: string) =>
        fetchAll<ProfileRow>((from, to) => admin.from('profiles').select(cols).order('created_at', { ascending: false }).range(from, to));
      const [profiles, counts] = await Promise.all([
        // With the plan (0016); without it on a database that lacks the column.
        list(`${PROFILE_COLUMNS}, created_at, plan_code`).catch((e: { code?: string }) => {
          if (e?.code === '42703') return list(`${PROFILE_COLUMNS}, created_at`);
          throw e;
        }),
        qrCounts(admin),
      ]);
      res.json(profiles.map((p) => profileOut(p, counts.get(p.id) ?? 0)));
    }),
  );

  router.post(
    '/admin/users',
    asyncHandler(async (req, res) => {
      const admin = getAdmin(res);
      const parsed = adminCreateUserSchema.safeParse(req.body);
      if (!parsed.success) return sendError(res, 'validation', undefined, zodFields(parsed.error));
      const body = parsed.data;
      const { data, error } = await admin.auth.admin.createUser({
        email: body.email,
        password: body.password,
        email_confirm: true,
        // Marks the account as made here, so the sign-up trigger (0015) keeps the admin's limits and starts no trial.
        app_metadata: { qr_admin_created: true },
      });
      if (error || !data?.user) {
        const status = (error as { status?: number } | null)?.status;
        const code = (error as { code?: string } | null)?.code;
        if (status === 422 || code === 'email_exists' || code === 'user_already_exists') return sendError(res, 'conflict');
        logError('admin.createUser', error);
        return sendError(res, 'server_error');
      }
      const profile = {
        id: data.user.id,
        email: body.email,
        role: body.role,
        qr_limit: body.qr_limit,
        allowed_qr_types: body.allowed_qr_types && body.allowed_qr_types.length ? body.allowed_qr_types : null,
        expires_at: body.expires_at ?? null,
      };
      const up = await admin.from('profiles').upsert(profile, { onConflict: 'id' }).select(`${PROFILE_COLUMNS}, created_at`).maybeSingle();
      if (up.error || !up.data) {
        logError('admin.createUser.profile', up.error);
        const rollback = await admin.auth.admin.deleteUser(data.user.id);
        if (rollback.error) logError('admin.createUser.rollback', rollback.error);
        return sendError(res, 'server_error');
      }
      if (body.role !== 'admin') {
        // Billing record with the limits the admin just set (kept on Бизнес). Skipped until migration 0014 runs.
        const sub = await admin.rpc('ensure_subscription', { p_user: data.user.id });
        if (sub.error && !isBillingMissing(sub.error)) logError('admin.createUser.subscription', sub.error);
      }
      res.status(201).json(profileOut(up.data as ProfileRow, 0));
    }),
  );

  router.patch(
    '/admin/users/:id',
    asyncHandler(async (req, res) => {
      const admin = getAdmin(res);
      const auth = getAuth(res);
      const id = String(req.params.id);
      if (!isUuid(id)) return sendError(res, 'not_found');
      const parsed = adminPatchUserSchema.safeParse(req.body);
      if (!parsed.success) return sendError(res, 'validation', undefined, zodFields(parsed.error));
      const body = parsed.data;
      if (id === auth.userId && body.role !== undefined && body.role !== 'admin') {
        return sendError(res, 'validation', 'Өөрийн админ эрхийг хасах боломжгүй', { role: 'Өөрийн админ эрхийг хасах боломжгүй' });
      }
      const patch: Record<string, unknown> = {};
      if (body.role !== undefined) patch.role = body.role;
      if (body.qr_limit !== undefined) patch.qr_limit = body.qr_limit;
      if (body.allowed_qr_types !== undefined) patch.allowed_qr_types = body.allowed_qr_types && body.allowed_qr_types.length ? body.allowed_qr_types : null;
      if (body.expires_at !== undefined) patch.expires_at = body.expires_at;
      if (!Object.keys(patch).length) return sendError(res, 'validation');
      const { data, error } = await admin.from('profiles').update(patch).eq('id', id).select(`${PROFILE_COLUMNS}, created_at`).maybeSingle();
      if (error) throw error;
      if (!data) return sendError(res, 'not_found');
      if ((body.expires_at !== undefined || body.qr_limit !== undefined) && (data as ProfileRow).role !== 'admin') {
        // Keep the billing record in step, so a later payment extends from this date. Skipped until 0014 runs.
        const sync = await admin.rpc('admin_set_access', {
          p_user: id,
          p_admin: auth.userId,
          p_set_expiry: body.expires_at !== undefined,
          p_expires_at: body.expires_at ?? null,
          p_qr_limit: body.qr_limit ?? null,
          p_note: null,
        });
        if (sync.error && !isBillingMissing(sync.error)) throw billingRpcError(sync.error);
      }
      const { count, error: countError } = await admin.from('qr_codes').select('id', { count: 'exact', head: true }).eq('user_id', id);
      if (countError) throw countError;
      res.json(profileOut(data as ProfileRow, count ?? 0));
    }),
  );

  router.delete(
    '/admin/users/:id',
    asyncHandler(async (req, res) => {
      const admin = getAdmin(res);
      const auth = getAuth(res);
      const id = String(req.params.id);
      if (!isUuid(id)) return sendError(res, 'not_found');
      if (id === auth.userId) return sendError(res, 'validation', 'Өөрийгөө устгах боломжгүй');
      const { data: prof, error: profError } = await admin.from('profiles').select('id').eq('id', id).maybeSingle();
      if (profError) throw profError;
      const { data: authUser } = await admin.auth.admin.getUserById(id);
      if (!prof && !authUser?.user) return sendError(res, 'not_found');

      const rows = await fetchAll<DbQrRow>((from, to) => admin.from('qr_codes').select(QR_COLUMNS).eq('user_id', id).order('id').range(from, to));
      await deleteQrRows(admin, rows);
      await removeUserFolders(admin, id);
      if (authUser?.user) {
        const del = await admin.auth.admin.deleteUser(id);
        if (del.error) {
          logError('admin.deleteUser', del.error);
          throw new HttpError('server_error');
        }
      }
      const { error } = await admin.from('profiles').delete().eq('id', id);
      if (error) throw error;
      res.status(204).end();
    }),
  );

  router.get(
    '/admin/qr-codes',
    asyncHandler(async (_req, res) => {
      const admin = getAdmin(res);
      const [rows, profiles] = await Promise.all([
        fetchAll<DbQrRow>((from, to) => admin.from('qr_codes').select(QR_COLUMNS).order('created_at', { ascending: false }).range(from, to)),
        fetchAll<{ id: string; email: string | null }>((from, to) => admin.from('profiles').select('id, email').order('id').range(from, to)),
      ]);
      const emails = new Map(profiles.map((p) => [p.id, p.email]));
      res.json(await rowsToApi(admin, rows, emails));
    }),
  );

  router.post(
    '/admin/qr-codes/bulk-delete',
    asyncHandler(async (req, res) => {
      const admin = getAdmin(res);
      const parsed = bulkDeleteSchema.safeParse(req.body);
      if (!parsed.success) return sendError(res, 'validation', undefined, zodFields(parsed.error));
      const ids = [...new Set(parsed.data.ids)];
      const rows: DbQrRow[] = [];
      for (const part of chunk(ids, 150)) {
        const { data, error } = await admin.from('qr_codes').select(QR_COLUMNS).in('id', part);
        if (error) throw error;
        rows.push(...((data ?? []) as unknown as DbQrRow[]));
      }
      res.json({ deleted: await deleteQrRows(admin, rows) });
    }),
  );

  router.post(
    '/admin/sync-counts',
    asyncHandler(async (_req, res) => {
      const admin = getAdmin(res);
      const { data, error } = await admin.rpc('sync_scan_counts');
      if (error) throw error;
      res.json({ updated: Number(data) || 0 });
    }),
  );

  return router;
}
