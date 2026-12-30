import crypto from 'node:crypto';
import { Router } from 'express';
import { DEFAULT_TZ, isDynamicType, type QrType } from '../../shared/qr/payloads.js';
import type { QrRow } from '../../lib/apiTypes.js';
import { getAdmin, getAuth, requireActiveAccount, type AuthContext } from '../lib/auth.js';
import { HttpError, asyncHandler, logError, sendError, zodFields } from '../lib/errors.js';
import { isUuid } from '../lib/gate.js';
import {
  QR_COLUMNS, QR_COLUMNS_WITH_SECRET, buildContent, embeddedHasSecret, buildOrganize, buildStyle, checkDynamicOnly, checkFileType, checkFileUrl, checkImageUrl,
  effectiveRouting, effectiveScanLimit, legacyPasswordHash, sequenceScanLimit, stripLegacyConfig, storedType, toQrRow, type DbQrRow,
} from '../lib/qr.js';
import { hashPassword } from '../lib/passwords.js';
import { checkPlanCreate, checkPlanUpdate } from '../lib/planGate.js';
import { planAllowsFeature } from '../../shared/billing/tiers.js';
import { publicFileUrl, removeDroppedImages, removeQrStorage, removeReplacedImage } from '../lib/storage.js';
import { chunk, fetchAll, type AdminClient } from '../lib/supabase.js';
import { analyticsQuerySchema, bulkSchema, createQrSchema, feedbackListQuerySchema, patchQrSchema } from '../lib/validation.js';
import { FEEDBACK_LIMITS, summarizeRatings, type FeedbackResponse } from '../../shared/qr/feedback.js';
import { sanitizeSequence, seqCounts } from '../../shared/qr/imageSequence.js';


/** Maps errors raised inside the quota RPCs to API errors. */
export function rpcError(err: { code?: string; message?: string } | null): HttpError {
  const msg = err?.message ?? '';
  if (err?.code === '23505') return new HttpError('conflict');
  for (const code of ['quota_exceeded', 'type_not_allowed', 'account_expired', 'no_profile'] as const) {
    if (msg.includes(code)) return new HttpError(code);
  }
  logError('rpc', err);
  return new HttpError('server_error');
}

/** Which of these QR ids have a row in qr_secrets. */
export async function idsWithSecrets(admin: AdminClient, ids: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  for (const part of chunk(ids, 150)) {
    const { data, error } = await admin.from('qr_secrets').select('qr_code_id').in('qr_code_id', part);
    if (error) throw error;
    for (const r of data ?? []) out.add((r as { qr_code_id: string }).qr_code_id);
  }
  return out;
}

export async function rowsToApi(admin: AdminClient, rows: DbQrRow[], emails?: Map<string, string | null>): Promise<QrRow[]> {
  // Rows read with QR_COLUMNS_WITH_SECRET already say whether a password is set.
  const embedded = rows.every((r) => embeddedHasSecret(r) !== undefined);
  const secrets = embedded ? null : await idsWithSecrets(admin, rows.map((r) => r.id));
  return rows.map((r) =>
    toQrRow(r, secrets ? secrets.has(r.id) : embeddedHasSecret(r) === true, emails ? emails.get(r.user_id) ?? null : undefined),
  );
}

/** True when PostgREST cannot use the qr_secrets relationship (schema cache): read without it. */
function isEmbedError(error: { code?: string } | null | undefined): boolean {
  return !!error && (error.code === 'PGRST200' || error.code === 'PGRST201');
}

/** Row by id if the caller owns it or is admin; null otherwise (callers answer 404). */
async function loadOwnedRow(admin: AdminClient, auth: AuthContext, id: string, withSecret = false): Promise<DbQrRow | null> {
  if (!isUuid(id)) return null;
  let { data, error } = await admin.from('qr_codes').select(withSecret ? QR_COLUMNS_WITH_SECRET : QR_COLUMNS).eq('id', id).maybeSingle();
  if (withSecret && isEmbedError(error)) ({ data, error } = await admin.from('qr_codes').select(QR_COLUMNS).eq('id', id).maybeSingle());
  if (error) throw error;
  const row = data as DbQrRow | null;
  if (!row) return null;
  if (row.user_id !== auth.userId && !auth.isAdmin) return null;
  return row;
}

/** The caller's plan for limits; admins have none. */
function planOf(auth: AuthContext) {
  return auth.isAdmin ? null : auth.profile.plan;
}

function profileTz(tz: string | undefined): string {
  return tz || DEFAULT_TZ;
}

export function qrRouter(): Router {
  const router = Router();

  // ---------------------------------------------------------------- list
  router.get(
    '/qr-codes',
    asyncHandler(async (_req, res) => {
      const admin = getAdmin(res);
      const auth = getAuth(res);
      const list = (cols: string) =>
        fetchAll<DbQrRow>((from, to) =>
          admin.from('qr_codes').select(cols).eq('user_id', auth.userId).order('created_at', { ascending: false }).range(from, to),
        );
      // One request instead of two: the password flag comes embedded.
      let rows: DbQrRow[];
      try {
        rows = await list(QR_COLUMNS_WITH_SECRET);
      } catch (e) {
        if (!isEmbedError(e as { code?: string })) throw e;
        rows = await list(QR_COLUMNS);
      }
      res.json(await rowsToApi(admin, rows));
    }),
  );

  // ---------------------------------------------------------------- one row (owner or admin)
  router.get(
    '/qr-codes/:id',
    asyncHandler(async (req, res) => {
      const admin = getAdmin(res);
      const auth = getAuth(res);
      const row = await loadOwnedRow(admin, auth, String(req.params.id), true);
      if (!row) return sendError(res, 'not_found');
      const [out] = await rowsToApi(admin, [row]);
      res.json(out);
    }),
  );

  // ---------------------------------------------------------------- create
  router.post(
    '/qr-codes',
    requireActiveAccount,
    asyncHandler(async (req, res) => {
      const admin = getAdmin(res);
      const auth = getAuth(res);
      const parsed = createQrSchema.safeParse(req.body);
      if (!parsed.success) return sendError(res, 'validation', undefined, zodFields(parsed.error));
      const body = parsed.data;
      const type = body.type as QrType;
      checkDynamicOnly(type, body);
      // A locked type is refused before its content is checked.
      checkPlanCreate(planOf(auth), type, {});

      const id = body.id ?? crypto.randomUUID();
      const tz = profileTz(body.tz);
      const { bio_data, target_url } = buildContent(type, body.content, { ownerId: auth.userId, qrId: id, tz });
      let scanLimit = isDynamicType(type) ? body.scan_limit ?? null : null;
      if (type === 'image_sequence') scanLimit = sequenceScanLimit(bio_data, scanLimit);
      const config = buildStyle(body.style, auth.userId);
      const organize = buildOrganize(body);
      checkPlanCreate(planOf(auth), type, {
        folder: organize.folder,
        tags: organize.tags,
        scan_limit: isDynamicType(type) ? body.scan_limit : null,
        expires_at: isDynamicType(type) ? body.expires_at : null,
        password: isDynamicType(type) ? body.password : null,
        once_per_device: isDynamicType(type) && body.once_per_device === true,
        routing_rules: type === 'url' ? body.routing_rules ?? null : null,
      });
      const record = {
        id,
        title: body.title,
        description: body.description ?? null,
        type: storedType(type),
        target_url,
        config,
        bio_data,
        expires_at: isDynamicType(type) ? body.expires_at ?? null : null,
        scan_limit: scanLimit,
        once_per_device: isDynamicType(type) && body.once_per_device === true,
        routing_rules: type === 'url' && body.routing_rules?.length ? body.routing_rules : null,
        tz,
        qr_image_url: checkImageUrl(body.qr_image_url, auth.userId) ?? null,
        file_url: type === 'file' ? checkFileUrl(body.file_url, auth.userId, id) ?? null : null,
        file_type: type === 'file' ? checkFileType(body.file_type) ?? null : null,
        folder: organize.folder ?? null,
        tags: organize.tags ?? [],
      };
      const passwordHash = isDynamicType(type) && body.password ? await hashPassword(admin, body.password) : null;

      const { data, error } = await admin.rpc('create_qr_code', {
        p_user_id: auth.userId,
        p_quota_type: type,
        p_row: record,
        p_password_hash: passwordHash,
      });
      if (error) throw rpcError(error);
      const created = (Array.isArray(data) ? data[0] : data) as DbQrRow | null;
      if (!created?.id) throw new HttpError('server_error');
      res.status(201).json(toQrRow(created, !!passwordHash));
    }),
  );

  // ---------------------------------------------------------------- bulk create
  router.post(
    '/qr-codes/bulk',
    requireActiveAccount,
    asyncHandler(async (req, res) => {
      const admin = getAdmin(res);
      const auth = getAuth(res);
      const parsed = bulkSchema.safeParse(req.body);
      if (!parsed.success) return sendError(res, 'validation', undefined, zodFields(parsed.error));
      const { type, items, style } = parsed.data;
      const config = buildStyle(style, auth.userId);
      const organize = buildOrganize(parsed.data);
      checkPlanCreate(planOf(auth), type, { folder: organize.folder, tags: organize.tags });
      const rows: Record<string, unknown>[] = [];
      const errors: { index: number; message: string }[] = [];
      items.forEach((item, index) => {
        try {
          const { bio_data, target_url } = buildContent(type, item.content, { ownerId: auth.userId, tz: DEFAULT_TZ });
          const c = bio_data as Record<string, string>;
          const fallbackTitle =
            type === 'vcard_bulk' ? [c.firstName, c.lastName].filter(Boolean).join(' ') || c.organization || 'vCard' : c.phone;
          const title = (item.title?.trim() || fallbackTitle || 'QR').slice(0, 120);
          rows.push({
            id: crypto.randomUUID(),
            title,
            description: null,
            type: storedType(type),
            target_url,
            config,
            bio_data,
            tz: DEFAULT_TZ,
            folder: organize.folder ?? null,
            tags: organize.tags ?? [],
          });
        } catch (e) {
          if (e instanceof HttpError) {
            const first = e.fields ? Object.values(e.fields)[0] : undefined;
            errors.push({ index, message: e.safeMessage || first || 'Буруу мөр' });
          } else throw e;
        }
      });
      let created: DbQrRow[] = [];
      if (rows.length) {
        const { data, error } = await admin.rpc('create_qr_codes_bulk', {
          p_user_id: auth.userId,
          p_quota_type: type,
          p_rows: rows,
        });
        if (error) throw rpcError(error);
        created = (Array.isArray(data) ? data : data ? [data] : []) as DbQrRow[];
      }
      res.status(201).json({ created: created.map((r) => toQrRow(r, false)), errors });
    }),
  );

  // ---------------------------------------------------------------- update
  router.patch(
    '/qr-codes/:id',
    requireActiveAccount,
    asyncHandler(async (req, res) => {
      const admin = getAdmin(res);
      const auth = getAuth(res);
      const parsed = patchQrSchema.safeParse(req.body);
      if (!parsed.success) return sendError(res, 'validation', undefined, zodFields(parsed.error));
      const body = parsed.data;
      const row = await loadOwnedRow(admin, auth, String(req.params.id));
      if (!row) return sendError(res, 'not_found');
      const type = row.type as QrType;
      if (body.type !== undefined && body.type !== type) {
        return sendError(res, 'validation', 'QR-ын төрлийг өөрчлөх боломжгүй', { type: 'QR-ын төрлийг өөрчлөх боломжгүй' });
      }
      checkDynamicOnly(type, body);
      const organize = buildOrganize(body);
      checkPlanUpdate(planOf(auth), row, {
        folder: organize.folder,
        tags: organize.tags,
        scan_limit: body.scan_limit,
        expires_at: body.expires_at,
        password: body.password,
        once_per_device: body.once_per_device,
        routing_rules: body.routing_rules,
      });
      const owner = row.user_id;
      const tz = body.tz ?? row.tz ?? DEFAULT_TZ;
      const patch: Record<string, unknown> = {};

      if (body.title !== undefined) patch.title = body.title;
      if (body.description !== undefined) patch.description = body.description;
      if (body.tz !== undefined) patch.tz = body.tz;
      if (body.is_active !== undefined) patch.is_active = body.is_active;
      Object.assign(patch, organize);
      if (body.content !== undefined) {
        const built = buildContent(type, body.content, { ownerId: owner, qrId: row.id, previous: row.bio_data, tz });
        patch.bio_data = built.bio_data;
        patch.target_url = built.target_url;
      }
      // style: rebuild from the body, or keep the stored one minus legacy fields
      patch.config = body.style !== undefined ? buildStyle(body.style, owner, row.config) : stripLegacyConfig(row.config);
      if (isDynamicType(type)) {
        patch.expires_at = body.expires_at !== undefined ? body.expires_at : row.expires_at;
        patch.scan_limit = body.scan_limit !== undefined ? body.scan_limit : effectiveScanLimit(row);
        // Written only when sent, so saving works the same on a database without 0012.
        if (body.once_per_device !== undefined) patch.once_per_device = body.once_per_device;
        if (type === 'url') {
          const rules = body.routing_rules !== undefined ? body.routing_rules : effectiveRouting(row);
          patch.routing_rules = rules && rules.length ? rules : null;
        }
        if (type === 'image_sequence') {
          // A limit equal to the picture count without repeats was set by us ("each picture once"):
          // when the request leaves the limit alone, follow the new picture count.
          let limit = (patch.scan_limit as number | null) ?? null;
          const before = sanitizeSequence(row.bio_data);
          if (body.scan_limit === undefined && !before.repeat && limit === before.images.length) limit = null;
          patch.scan_limit = sequenceScanLimit(patch.bio_data !== undefined ? patch.bio_data : row.bio_data, limit);
        }
      }
      if (body.qr_image_url !== undefined) patch.qr_image_url = checkImageUrl(body.qr_image_url, owner, row.qr_image_url);
      if (type === 'file') {
        if (body.file_url !== undefined) patch.file_url = checkFileUrl(body.file_url, owner, row.id, row.file_url);
        if (body.file_type !== undefined) patch.file_type = checkFileType(body.file_type, row.file_type);
      } else if ((body.file_url ?? null) !== null || (body.file_type ?? null) !== null) {
        return sendError(res, 'validation', undefined, { file_url: 'Зөвхөн файл төрөлд' });
      }

      // password: undefined = keep (moving a legacy hash into qr_secrets), null = remove, string = set
      const legacyHash = legacyPasswordHash(row.config);
      let hasPassword: boolean;
      if (body.password === null || !isDynamicType(type)) {
        const { error } = await admin.from('qr_secrets').delete().eq('qr_code_id', row.id);
        if (error) throw error;
        hasPassword = false;
      } else if (typeof body.password === 'string') {
        const hash = await hashPassword(admin, body.password);
        const { error } = await admin
          .from('qr_secrets')
          .upsert({ qr_code_id: row.id, password_hash: hash, updated_at: new Date().toISOString() }, { onConflict: 'qr_code_id' });
        if (error) throw error;
        hasPassword = true;
      } else {
        const existing = await idsWithSecrets(admin, [row.id]);
        hasPassword = existing.has(row.id);
        if (!hasPassword && legacyHash) {
          const { error } = await admin
            .from('qr_secrets')
            .upsert({ qr_code_id: row.id, password_hash: legacyHash, updated_at: new Date().toISOString() }, { onConflict: 'qr_code_id' });
          if (error) throw error;
          hasPassword = true;
        }
      }

      const { data, error } = await admin.from('qr_codes').update(patch).eq('id', row.id).select(QR_COLUMNS).maybeSingle();
      if (error) throw error;
      if (!data) return sendError(res, 'not_found');
      // A new picture gets a new file name (long browser/CDN cache): drop the old file.
      if (patch.qr_image_url !== undefined) await removeReplacedImage(admin, owner, row.id, row.qr_image_url, patch.qr_image_url as string | null);
      // Pictures taken out of an image sequence: drop their files.
      if (type === 'image_sequence' && patch.bio_data !== undefined) await removeDroppedImages(admin, owner, row.id, row.bio_data, patch.bio_data);
      res.json(toQrRow(data as unknown as DbQrRow, hasPassword));
    }),
  );

  // ---------------------------------------------------------------- delete
  router.delete(
    '/qr-codes/:id',
    asyncHandler(async (req, res) => {
      const admin = getAdmin(res);
      const auth = getAuth(res);
      const row = await loadOwnedRow(admin, auth, String(req.params.id));
      if (!row) return sendError(res, 'not_found');
      await removeQrStorage(admin, [row]);
      const { error } = await admin.from('qr_codes').delete().eq('id', row.id);
      if (error) throw error;
      res.status(204).end();
    }),
  );

  // ---------------------------------------------------------------- image sequence pictures
  // Pictures with 10-minute signed links (private bucket) and how many times each was shown.
  router.get(
    '/qr-codes/:id/images',
    asyncHandler(async (req, res) => {
      res.set('Cache-Control', 'no-store');
      const admin = getAdmin(res);
      const auth = getAuth(res);
      const row = await loadOwnedRow(admin, auth, String(req.params.id));
      if (!row || row.type !== 'image_sequence') return sendError(res, 'not_found');
      const seq = sanitizeSequence(row.bio_data);
      // variant_state comes with migration 0011; before it, every count is 0.
      const st = await admin.from('qr_codes').select('variant_state').eq('id', row.id).maybeSingle();
      const state = st.error ? null : (st.data as { variant_state?: unknown } | null)?.variant_state ?? null;
      const counts = seqCounts(state, seq.images);
      const urls = await Promise.all(seq.images.map((img) => publicFileUrl(admin, img.path)));
      const last = state && typeof state === 'object' ? (state as { last?: unknown }).last : null;
      res.json({
        images: seq.images.map((img, i) => ({ id: img.id, name: img.name, mime: img.mime, size: img.size ?? null, url: urls[i], count: counts[i] })),
        last: typeof last === 'string' ? last : null,
        repeat: seq.repeat,
        order: seq.order,
      });
    }),
  );

  // ---------------------------------------------------------------- feedback
  router.get(
    '/qr-codes/:id/feedback',
    asyncHandler(async (req, res) => {
      const admin = getAdmin(res);
      const auth = getAuth(res);
      const q = feedbackListQuerySchema.safeParse(req.query);
      if (!q.success) return sendError(res, 'validation', undefined, zodFields(q.error));
      const row = await loadOwnedRow(admin, auth, String(req.params.id));
      if (!row || row.type !== 'feedback') return sendError(res, 'not_found');
      const limit = q.data.limit ?? FEEDBACK_LIMITS.page;
      const [ratings, latest] = await Promise.all([
        fetchAll<{ rating: number }>((from, to) =>
          admin.from('feedback_responses').select('rating').eq('qr_code_id', row.id).order('created_at', { ascending: true }).range(from, to),
        ),
        admin
          .from('feedback_responses')
          .select('id, rating, comment, contact, created_at')
          .eq('qr_code_id', row.id)
          .order('created_at', { ascending: false })
          .limit(limit),
      ]);
      if (latest.error) throw latest.error;
      res.set('Cache-Control', 'no-store');
      res.json({
        summary: summarizeRatings(ratings.map((r) => r.rating)),
        responses: (latest.data ?? []) as FeedbackResponse[],
      });
    }),
  );

  router.delete(
    '/qr-codes/:id/feedback/:responseId',
    asyncHandler(async (req, res) => {
      const admin = getAdmin(res);
      const auth = getAuth(res);
      const responseId = String(req.params.responseId);
      const row = await loadOwnedRow(admin, auth, String(req.params.id));
      if (!row || row.type !== 'feedback' || !isUuid(responseId)) return sendError(res, 'not_found');
      const { data, error } = await admin
        .from('feedback_responses')
        .delete()
        .eq('id', responseId)
        .eq('qr_code_id', row.id)
        .select('id');
      if (error) throw error;
      if (!data?.length) return sendError(res, 'not_found');
      res.status(204).end();
    }),
  );

  // ---------------------------------------------------------------- analytics
  router.get(
    '/qr-codes/:id/analytics',
    asyncHandler(async (req, res) => {
      const admin = getAdmin(res);
      const auth = getAuth(res);
      const q = analyticsQuerySchema.safeParse(req.query);
      if (!q.success) return sendError(res, 'validation', undefined, zodFields(q.error));
      const row = await loadOwnedRow(admin, auth, String(req.params.id));
      if (!row) return sendError(res, 'not_found');
      const out = await analyticsFor(admin, row, q.data.days);
      // Every plan sees how many scans; where and on which device is a Бизнес feature.
      if (!planAllowsFeature(planOf(auth), 'analytics')) {
        res.json({ ...out, byCountry: {}, byCity: {}, byDevice: {}, byOs: {}, byBrowser: {}, recent: [], locked: true });
        return;
      }
      res.json(out);
    }),
  );

  return router;
}

function dayKey(date: Date, tz: string): string {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
  return p; // en-CA formats as YYYY-MM-DD
}

interface AnalyticsRpc {
  today?: number;
  by_day?: { date: string; count: number }[];
  by_country?: Record<string, number>;
  by_city?: Record<string, number>;
  by_device?: Record<string, number>;
  by_os?: Record<string, number>;
  by_browser?: Record<string, number>;
}

/** Aggregates in SQL (qr_analytics RPC) plus the 20 latest scans; never returns IPs or hashes. */
async function analyticsFor(admin: AdminClient, row: DbQrRow, days: number) {
  const tz = row.tz || DEFAULT_TZ;
  const now = new Date();
  const since = new Date(now.getTime() - (days - 1) * 86_400_000);
  const sinceDay = dayKey(since, tz);
  const [agg, recent] = await Promise.all([
    admin.rpc('qr_analytics', { p_qr_id: row.id, p_since_day: sinceDay, p_tz: tz }),
    admin
      .from('scan_logs')
      .select('scanned_at, country, city, device_type, os_name, browser_name')
      .eq('qr_code_id', row.id)
      .order('scanned_at', { ascending: false })
      .limit(20),
  ]);
  if (agg.error) throw agg.error;
  if (recent.error) throw recent.error;
  const a = (agg.data ?? {}) as AnalyticsRpc;
  const counts = new Map((a.by_day ?? []).map((d) => [String(d.date).slice(0, 10), Number(d.count) || 0]));
  const byDay: { date: string; count: number }[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const key = dayKey(new Date(now.getTime() - i * 86_400_000), tz);
    if (!byDay.length || byDay[byDay.length - 1].date !== key) byDay.push({ date: key, count: counts.get(key) ?? 0 });
  }
  return {
    total: row.scan_count ?? 0,
    today: Number(a.today) || 0,
    byDay,
    byCountry: a.by_country ?? {},
    byCity: a.by_city ?? {},
    byDevice: a.by_device ?? {},
    byOs: a.by_os ?? {},
    byBrowser: a.by_browser ?? {},
    recent: (recent.data ?? []).map((r) => ({
      scanned_at: r.scanned_at,
      country: r.country ?? null,
      city: r.city ?? null,
      device_type: r.device_type ?? null,
      os_name: r.os_name ?? null,
      browser_name: r.browser_name ?? null,
    })),
  };
}

