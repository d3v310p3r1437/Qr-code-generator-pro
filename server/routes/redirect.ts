import { Router, type Request, type Response } from 'express';
import { normalizeHttpUrl, pickRoute, primaryLanguage, DEFAULT_TZ, type RoutingDevice } from '../../shared/qr/payloads.js';
import { getAdmin } from '../lib/auth.js';
import { logError } from '../lib/errors.js';
import { gateFailure, isUuid, loadGateRecord, type GateRecord } from '../lib/gate.js';
import { effectiveRouting, effectiveScanLimit } from '../lib/qr.js';
import {
  anonymizeIp, clientIp, detectPlatform, deviceIdFor, geoFromHeaders, hashDeviceId, hashIp, isNonHumanRequest, parseUserAgent,
} from '../lib/scan.js';
import { hasValidUnlock } from '../lib/unlock.js';
import { createSeqToken } from '../lib/seqToken.js';
import { setScanPassCookie } from '../lib/scanPass.js';
import { isSeqImageId } from '../../shared/qr/imageSequence.js';
import type { Limiters } from '../lib/rateLimits.js';

const STATIC_TYPES = new Set(['text', 'phone', 'wifi', 'phone_bulk']);

type ErrorReason = 'not_found' | 'expired' | 'limit' | 'error' | 'static' | 'repeat';

function go(res: Response, location: string): void {
  res.set('Cache-Control', 'no-store');
  res.set('Referrer-Policy', 'no-referrer');
  res.redirect(302, location);
}

function fail(res: Response, reason: ErrorReason): void {
  go(res, `/qr-error?reason=${reason}`);
}

/** What a routing rule can look at for one scan. */
export interface ScanContext {
  ua: string;
  now: Date;
  acceptLanguage?: string | null;
  country?: string | null;
  random?: () => number;
  /** Image sequence: the picture this counted scan got, if any. */
  variant?: string | null;
}

/** iPadOS in desktop mode reports Macintosh, so it counts as "other" here. */
function routingDevice(ua: string): RoutingDevice {
  const p = detectPlatform(ua);
  return p === 'ios' || p === 'android' ? p : 'other';
}

/** Where a scan of this row should land, or null when it has no usable target. */
export function destinationFor(rec: GateRecord, scan: ScanContext): string | null {
  const { row } = rec;
  const { ua, now } = scan;
  const id = encodeURIComponent(row.id);
  switch (row.type) {
    case 'url': {
      const routed = pickRoute(effectiveRouting(row), {
        now,
        tz: row.tz || DEFAULT_TZ,
        device: routingDevice(ua),
        lang: primaryLanguage(scan.acceptLanguage),
        country: scan.country,
        scanCount: typeof row.scan_count === 'number' ? row.scan_count : null,
        random: scan.random,
      });
      return routed ?? normalizeHttpUrl(row.target_url);
    }
    case 'bio':
    case 'mini_web_contact':
      return `/p/${id}`;
    case 'file':
      return `/view/${id}`;
    case 'vcard':
      return `/c/${id}`;
    case 'event':
      return `/e/${id}`;
    case 'feedback':
      return `/f/${id}`;
    case 'menu':
      return `/m/${id}`;
    case 'image_sequence':
      // Without a counted scan (link preview, refused record) the page asks to scan the code.
      return scan.variant ? `/g/${id}?t=${encodeURIComponent(createSeqToken(row.id, scan.variant))}` : `/g/${id}`;
    case 'app': {
      const c = (row.bio_data ?? {}) as { iosUrl?: string; androidUrl?: string; fallbackUrl?: string };
      const platform = detectPlatform(ua);
      if (platform === 'ios') {
        const u = normalizeHttpUrl(c.iosUrl);
        if (u) return u;
      } else if (platform === 'android') {
        const u = normalizeHttpUrl(c.androidUrl);
        if (u) return u;
      } else if (platform === 'other') {
        const u = normalizeHttpUrl(c.fallbackUrl);
        if (u) return u;
      }
      // Macintosh may be an iPad in desktop mode: the chooser page decides with touch detection.
      return `/a/${id}`;
    }
    default:
      return null;
  }
}

interface ScanResolveResult {
  row: GateRecord['row'];
  has_password: boolean;
  recorded: boolean | null;
  /** Migration 0011: the image sequence picture of this scan. */
  variant?: string | null;
  /** Migration 0012: this device was already counted on a one-scan-per-device code. */
  repeat?: boolean;
}

/** True when the database does not have the function yet (0007 not run): use the two-step path. */
function isMissingFunction(error: { code?: string; message?: string } | null): boolean {
  return !!error && (error.code === 'PGRST202' || error.code === '42883');
}

/**
 * Loads the row and records a human scan in one database call (scan_resolve, migration 0007).
 * `recorded` is null when nothing was attempted, false when the scan limit refused it.
 */
async function resolveAndRecord(
  admin: ReturnType<typeof getAdmin>,
  req: Request,
  response: Response,
  id: string,
): Promise<{ rec: GateRecord | null; recorded: boolean | null; recordError: unknown; variant?: string | null; repeat?: boolean }> {
  const human = !isNonHumanRequest(req);
  const unlocked = hasValidUnlock(req.cookies, id);
  const ua = req.get('user-agent') || '';
  const ip = human ? clientIp(req) : '';
  const parsed = human ? parseUserAgent(ua) : null;
  const geo = human ? geoFromHeaders(req) : { country: null, city: null };
  const scanArgs = {
    p_ip_hash: human ? hashIp(ip) : null,
    p_ip_anon: human ? anonymizeIp(ip) : null,
    p_device: parsed?.device ?? null,
    p_os: parsed?.os ?? null,
    p_browser: parsed?.browser ?? null,
    p_country: geo.country,
    p_city: geo.city,
  };

  const resolveArgs = { p_qr_id: id, p_record: human, p_unlocked: unlocked, ...scanArgs };
  let { data, error } = await admin.rpc('scan_resolve', { ...resolveArgs, p_device_id: human ? hashDeviceId(deviceIdFor(req, response)) : null });
  // A database without 0012 has scan_resolve only without p_device_id.
  if (isMissingFunction(error)) ({ data, error } = await admin.rpc('scan_resolve', resolveArgs));
  if (!error) {
    const r = data as ScanResolveResult | null;
    if (!r || !r.row) return { rec: null, recorded: null, recordError: null };
    return {
      rec: { row: r.row, passwordHash: r.has_password ? 'set' : null },
      recorded: r.recorded,
      recordError: null,
      variant: typeof r.variant === 'string' && isSeqImageId(r.variant) ? r.variant : null,
      repeat: r.repeat === true,
    };
  }
  if (!isMissingFunction(error)) throw error;

  // Fallback for a database without 0007: two selects, then record_scan.
  const rec = await loadGateRecord(admin, id);
  if (!rec || !human || STATIC_TYPES.has(rec.row.type) || gateFailure(rec)) return { rec, recorded: null, recordError: null };
  if (rec.passwordHash && !unlocked) return { rec, recorded: null, recordError: null };
  const res = await admin.rpc('record_scan', { p_qr_id: rec.row.id, p_ua: null, ...scanArgs });
  if (res.error) return { rec, recorded: null, recordError: res.error };
  return { rec, recorded: res.data === false ? false : true, recordError: null };
}

export function redirectRouter(limiters: Limiters): Router {
  const router = Router();

  router.get('/:id', limiters.scan, async (req: Request, res: Response) => {
    const id = String(req.params.id);
    try {
      if (!isUuid(id)) return fail(res, 'not_found');
      const admin = getAdmin(res);
      const { rec, recorded, recordError, variant, repeat } = await resolveAndRecord(admin, req, res, id);
      if (rec && STATIC_TYPES.has(rec.row.type) && rec.row.is_active !== false) return fail(res, 'static');

      if (recordError) {
        logError('scan.record', recordError);
        // A limit cannot be enforced without counting: fail closed only then.
        if (rec && effectiveScanLimit(rec.row) !== null) return fail(res, 'error');
      }
      // One scan per device: this device was already counted. Not counted again, whatever the limit.
      if (recorded === false && repeat) return fail(res, 'repeat');
      if (recorded === false) {
        const again = gateFailure(rec);
        return fail(res, again === 'expired' ? 'expired' : again === 'not_found' ? 'not_found' : 'limit');
      }
      // A recorded scan already passed every check; the returned count includes it.
      if (recorded !== true) {
        const failure = gateFailure(rec);
        if (failure || !rec) return fail(res, failure ?? 'not_found');
      }
      if (!rec) return fail(res, 'not_found');

      if (rec.passwordHash && !hasValidUnlock(req.cookies, rec.row.id)) {
        return go(res, `/secure/${encodeURIComponent(rec.row.id)}`);
      }

      const destination = destinationFor(rec, {
        ua: req.get('user-agent') || '',
        now: new Date(),
        acceptLanguage: req.get('accept-language'),
        country: geoFromHeaders(req).country,
        variant: recorded === true ? variant ?? null : null,
      });
      if (!destination) return fail(res, 'error');
      // A counted scan that opens one of our pages may see it even if it used up the limit.
      if (recorded === true && destination.startsWith('/')) setScanPassCookie(res, rec.row.id);
      return go(res, destination);
    } catch (e) {
      logError('redirect', e);
      return fail(res, 'error');
    }
  });

  return router;
}
