import crypto from 'node:crypto';
import { unlockSecret } from './env.js';
import { isSeqImageId } from '../../shared/qr/imageSequence.js';

/**
 * A short-lived proof that one counted scan of an image sequence got one picture.
 * /r/{id} puts it in the page address (`/g/{id}?t=...`); the public API shows that
 * picture only with a valid token, so opening the page again or sharing its address
 * never gives a new picture and never skips the scan count.
 *
 * Format: `${exp}.${imageId}.${sig}`, sig = HMAC-SHA256(secret, `seq.${qrId}.${imageId}.${exp}`).
 * The `seq.` prefix keeps these apart from unlock cookies signed with the same secret.
 */
export const SEQ_TOKEN_TTL_SEC = 30 * 60;

function sign(qrId: string, imageId: string, exp: number): string {
  return crypto.createHmac('sha256', unlockSecret()).update(`seq.${qrId.toLowerCase()}.${imageId}.${exp}`).digest('base64url');
}

export function createSeqToken(qrId: string, imageId: string, now = Date.now(), ttlSec = SEQ_TOKEN_TTL_SEC): string {
  const exp = Math.floor(now / 1000) + ttlSec;
  const id = imageId.toLowerCase();
  return `${exp}.${id}.${sign(qrId, id, exp)}`;
}

/** The picture id a valid token names, or null. */
export function verifySeqToken(qrId: string, token: unknown, now = Date.now()): string | null {
  if (typeof token !== 'string' || token.length > 200) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [expStr, imageId, sig] = parts;
  if (!/^\d{1,12}$/.test(expStr) || !isSeqImageId(imageId) || !sig) return null;
  const exp = Number(expStr);
  if (exp * 1000 <= now) return null;
  const expected = Buffer.from(sign(qrId, imageId.toLowerCase(), exp));
  const given = Buffer.from(sig);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  return imageId.toLowerCase();
}
