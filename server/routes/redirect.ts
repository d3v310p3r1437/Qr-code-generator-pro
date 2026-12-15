import { Router, type Request, type Response } from 'express';
import { normalizeHttpUrl, pickRoutedUrl, DEFAULT_TZ } from '../../shared/qr/payloads.js';
import { getAdmin } from '../lib/auth.js';
import { logError } from '../lib/errors.js';
import { gateFailure, loadGateRecord, type GateRecord } from '../lib/gate.js';
import { effectiveRouting, effectiveScanLimit } from '../lib/qr.js';
import {
  anonymizeIp, clientIp, detectPlatform, geoFromHeaders, hashIp, isNonHumanRequest, parseUserAgent,
} from '../lib/scan.js';
import { hasValidUnlock } from '../lib/unlock.js';
import type { Limiters } from '../lib/rateLimits.js';

const STATIC_TYPES = new Set(['text', 'phone', 'wifi', 'phone_bulk']);

type ErrorReason = 'not_found' | 'expired' | 'limit' | 'error' | 'static';

function go(res: Response, location: string): void {
  res.set('Cache-Control', 'no-store');
  res.set('Referrer-Policy', 'no-referrer');
  res.redirect(302, location);
}

function fail(res: Response, reason: ErrorReason): void {
  go(res, `/qr-error?reason=${reason}`);
}

/** Where a scan of this row should land, or null when it has no usable target. */
export function destinationFor(rec: GateRecord, ua: string, now: Date): string | null {
  const { row } = rec;
  const id = encodeURIComponent(row.id);
  switch (row.type) {
    case 'url': {
      const routed = pickRoutedUrl(effectiveRouting(row), now, row.tz || DEFAULT_TZ);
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

export function redirectRouter(limiters: Limiters): Router {
  const router = Router();

  router.get('/:id', limiters.scan, async (req: Request, res: Response) => {
    const id = String(req.params.id);
    try {
      const admin = getAdmin(res);
      const rec = await loadGateRecord(admin, id);
      if (rec && STATIC_TYPES.has(rec.row.type) && rec.row.is_active !== false) return fail(res, 'static');
      const failure = gateFailure(rec);
      if (failure || !rec) return fail(res, failure ?? 'not_found');

      if (rec.passwordHash && !hasValidUnlock(req.cookies, rec.row.id)) {
        return go(res, `/secure/${encodeURIComponent(rec.row.id)}`);
      }

      const ua = req.get('user-agent') || '';
      const now = new Date();
      const destination = destinationFor(rec, ua, now);
      if (!destination) return fail(res, 'error');

      if (!isNonHumanRequest(req)) {
        const ip = clientIp(req);
        const parsed = parseUserAgent(ua);
        const geo = geoFromHeaders(req);
        const { data: allowed, error } = await admin.rpc('record_scan', {
          p_qr_id: rec.row.id,
          p_ip_hash: hashIp(ip),
          p_ip_anon: anonymizeIp(ip),
          p_ua: ua.slice(0, 512),
          p_device: parsed.device,
          p_os: parsed.os,
          p_browser: parsed.browser,
          p_country: geo.country,
          p_city: geo.city,
        });
        if (error) {
          logError('scan.record', error);
          // A limit cannot be enforced without counting: fail closed only then.
          if (effectiveScanLimit(rec.row) !== null) return fail(res, 'error');
        } else if (allowed === false) {
          const again = gateFailure(rec);
          return fail(res, again === 'expired' ? 'expired' : again === 'not_found' ? 'not_found' : 'limit');
        }
      }

      return go(res, destination);
    } catch (e) {
      logError('redirect', e);
      return fail(res, 'error');
    }
  });

  return router;
}
