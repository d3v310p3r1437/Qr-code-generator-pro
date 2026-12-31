import { Router, type Request, type Response } from 'express';
import {
  PayloadError, buildICalendar, buildVCard, safeFileName, vcardFileName, DEFAULT_TZ, type VCardContent,
} from '../../shared/qr/payloads.js';
import { getAdmin } from '../lib/auth.js';
import { appOrigin } from '../lib/env.js';
import { asyncHandler, sendError } from '../lib/errors.js';
import { gateFailure, loadGateRecord, type GateRecord } from '../lib/gate.js';
import { hasValidScanPass } from '../lib/scanPass.js';
import { attachmentHeader, publicContent, vcardSource } from '../lib/publicContent.js';
import type { Limiters } from '../lib/rateLimits.js';
import { publicFileUrl } from '../lib/storage.js';
import { hasValidUnlock, setUnlockCookie } from '../lib/unlock.js';
import { verifySeqToken } from '../lib/seqToken.js';
import { publicSequence, seqImages } from '../../shared/qr/imageSequence.js';
import { feedbackAnswerSchema, unlockSchema } from '../lib/validation.js';
import { checkPassword } from '../lib/passwords.js';
import { clientIp, hashIp } from '../lib/scan.js';
import { FEEDBACK_LIMITS, cleanAnswerText, sanitizeFeedback } from '../../shared/qr/feedback.js';

const isUuidLike = (id: string) => /^[0-9a-f-]{36}$/i.test(id);

const PAGE_TYPES = new Set(['bio', 'mini_web_contact', 'file', 'event', 'vcard', 'app', 'menu', 'feedback', 'image_sequence']);

/** Two answers from one address within this time count as one (a double tap). */
const FEEDBACK_REPEAT_MS = 60_000;

/** Applies the /r gate for the public API. Sends the error and returns null on failure. */
async function gatedRecord(req: Request, res: Response, types: Set<string>): Promise<GateRecord | null> {
  res.set('Cache-Control', 'no-store');
  const rec = await loadGateRecord(getAdmin(res), String(req.params.id));
  if (!rec || !types.has(rec.row.type)) {
    sendError(res, 'not_found');
    return null;
  }
  const failure = gateFailure(rec);
  if (failure === 'not_found') {
    sendError(res, 'not_found');
    return null;
  }
  if (failure === 'expired') {
    sendError(res, 'expired');
    return null;
  }
  // The scan that reached the limit was counted by /r, which gave it a pass for its own page.
  if (failure === 'limit' && !hasValidScanPass(req.cookies, rec.row.id)) {
    sendError(res, 'limit_reached');
    return null;
  }
  if (rec.passwordHash && !hasValidUnlock(req.cookies, rec.row.id)) {
    sendError(res, 'password_required');
    return null;
  }
  return rec;
}

/**
 * An image sequence page opened from /r with its token: the scan was already counted (and
 * unlocked when a password is set), so the scan limit does not hide its own picture.
 * Answers and returns true, or returns false to fall back to the normal gate.
 */
async function sequenceWithToken(req: Request, res: Response, token: string): Promise<boolean> {
  res.set('Cache-Control', 'no-store');
  const admin = getAdmin(res);
  const badge = ownerShowsBadge(admin, String(req.params.id));
  const rec = await loadGateRecord(admin, String(req.params.id));
  if (!rec || rec.row.type !== 'image_sequence') return false;
  const imageId = verifySeqToken(rec.row.id, token);
  if (!imageId) return false;
  const failure = gateFailure(rec);
  if (failure === 'not_found') {
    sendError(res, 'not_found');
    return true;
  }
  if (failure === 'expired') {
    sendError(res, 'expired');
    return true;
  }
  const img = seqImages(rec.row.bio_data).find((i) => i.id === imageId);
  const url = img ? await publicFileUrl(admin, img.path) : null;
  res.json({
    id: rec.row.id,
    type: rec.row.type,
    title: rec.row.title ?? '',
    content: publicSequence(rec.row.bio_data),
    image: img && url ? { url, mime: img.mime } : null,
    badge: await badge,
  });
  return true;
}

/**
 * Whether a page should show the small «QR Manager» mark: its owner is on Үнэгүй. Any error
 * means no mark (the page itself must never fail because of it).
 */
export async function ownerShowsBadge(admin: ReturnType<typeof getAdmin>, qrId: string): Promise<boolean> {
  try {
    const q = await admin.from('qr_codes').select('user_id').eq('id', qrId).maybeSingle();
    const owner = (q.data as { user_id?: string } | null)?.user_id;
    if (q.error || !owner) return false;
    const p = await admin.from('profiles').select('role, plan_code').eq('id', owner).maybeSingle();
    const prof = p.data as { role?: string; plan_code?: string | null } | null;
    return !p.error && !!prof && prof.role !== 'admin' && prof.plan_code === 'free';
  } catch {
    return false;
  }
}

/** vCard text, dropping fields a legacy row stored in a form the builder rejects. */
export function lenientVCard(content: VCardContent): string | null {
  const c: Record<string, string | undefined> = { ...content };
  for (let i = 0; i < 12; i++) {
    try {
      return buildVCard(c);
    } catch (e) {
      if (!(e instanceof PayloadError) || c[e.field] === undefined || e.field === 'firstName') return null;
      delete c[e.field];
    }
  }
  return null;
}

export function publicRouter(limiters: Limiters): Router {
  const router = Router();

  router.get(
    '/public/qr-codes/:id',
    asyncHandler(async (req, res) => {
      const token = typeof req.query.t === 'string' ? req.query.t : '';
      if (token && (await sequenceWithToken(req, res, token))) return;
      const badge = isUuidLike(String(req.params.id)) ? ownerShowsBadge(getAdmin(res), String(req.params.id)) : Promise.resolve(false);
      const rec = await gatedRecord(req, res, PAGE_TYPES);
      if (!rec) return;
      const { row } = rec;
      const body: Record<string, unknown> = {
        id: row.id,
        type: row.type,
        title: row.title ?? '',
        content: publicContent(row.type, row.bio_data),
      };
      if (row.type === 'file') {
        body.file_url = await publicFileUrl(getAdmin(res), row.file_url);
        body.file_type = row.file_type ?? null;
      }
      // Opened without a scan (or with an expired token): no picture, the page asks to scan.
      if (row.type === 'image_sequence') body.image = null;
      body.badge = await badge;
      res.json(body);
    }),
  );

  router.post(
    '/public/qr-codes/:id/unlock',
    limiters.unlock,
    asyncHandler(async (req, res) => {
      res.set('Cache-Control', 'no-store');
      const parsed = unlockSchema.safeParse(req.body);
      if (!parsed.success) return sendError(res, 'validation');
      const admin = getAdmin(res);
      const rec = await loadGateRecord(admin, String(req.params.id));
      const failure = gateFailure(rec);
      if (failure === 'not_found' || !rec) return sendError(res, 'not_found');
      if (failure === 'expired') return sendError(res, 'expired');
      if (failure === 'limit') return sendError(res, 'limit_reached');
      if (!rec.passwordHash) {
        res.status(204).end();
        return;
      }
      const ok = await checkPassword(admin, parsed.data.password, rec.passwordHash);
      if (!ok) return sendError(res, 'wrong_password');
      setUnlockCookie(res, rec.row.id);
      res.status(204).end();
    }),
  );

  router.post(
    '/public/qr-codes/:id/feedback',
    limiters.feedback,
    asyncHandler(async (req, res) => {
      const parsed = feedbackAnswerSchema.safeParse(req.body);
      if (!parsed.success) {
        res.set('Cache-Control', 'no-store');
        return sendError(res, 'validation');
      }
      const rec = await gatedRecord(req, res, new Set(['feedback']));
      if (!rec) return;
      const form = sanitizeFeedback(rec.row.bio_data);
      const admin = getAdmin(res);
      const ipHash = hashIp(clientIp(req));
      if (ipHash) {
        const since = new Date(Date.now() - FEEDBACK_REPEAT_MS).toISOString();
        const recent = await admin
          .from('feedback_responses')
          .select('id')
          .eq('qr_code_id', rec.row.id)
          .eq('ip_hash', ipHash)
          .gte('created_at', since)
          .limit(1);
        if (recent.error) throw recent.error;
        if (recent.data?.length) {
          res.status(201).json({ ok: true });
          return;
        }
      }
      const { error } = await admin.from('feedback_responses').insert({
        qr_code_id: rec.row.id,
        rating: parsed.data.rating,
        comment: form.ask_comment ? cleanAnswerText(parsed.data.comment, FEEDBACK_LIMITS.comment, true) : null,
        contact: form.ask_contact ? cleanAnswerText(parsed.data.contact, FEEDBACK_LIMITS.contact, false) : null,
        ip_hash: ipHash || null,
      });
      if (error) throw error;
      res.status(201).json({ ok: true });
    }),
  );

  router.get(
    '/public/qr-codes/:id/vcard',
    asyncHandler(async (req, res) => {
      const rec = await gatedRecord(req, res, new Set(['vcard', 'mini_web_contact']));
      if (!rec) return;
      const source = vcardSource(rec.row.type, rec.row.bio_data);
      const text = lenientVCard(source);
      if (!text) return sendError(res, 'not_found');
      res.set('Content-Type', 'text/vcard; charset=utf-8');
      res.set('Content-Disposition', attachmentHeader(vcardFileName(source), 'contact.vcf'));
      res.send(text);
    }),
  );

  router.get(
    '/public/qr-codes/:id/ics',
    asyncHandler(async (req, res) => {
      const rec = await gatedRecord(req, res, new Set(['event']));
      if (!rec) return;
      const content = publicContent('event', rec.row.bio_data) as Record<string, string>;
      const origin = appOrigin(req);
      const host = origin ? new URL(origin).host : 'qr-code-generator-pro.local';
      let text: string;
      try {
        text = buildICalendar(
          {
            title: content.title || rec.row.title || '',
            description: content.description,
            location: content.location,
            startDate: content.startDate,
            endDate: content.endDate,
            tz: content.tz || rec.row.tz || DEFAULT_TZ,
          },
          { uid: `${rec.row.id}@${host}` },
        );
      } catch (e) {
        if (e instanceof PayloadError) return sendError(res, 'not_found');
        throw e;
      }
      const name = `${safeFileName(content.title || rec.row.title || 'event')}.ics`;
      res.set('Content-Type', 'text/calendar; charset=utf-8');
      res.set('Content-Disposition', attachmentHeader(name, 'event.ics'));
      res.send(text);
    }),
  );

  return router;
}
