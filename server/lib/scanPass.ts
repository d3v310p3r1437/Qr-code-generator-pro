import crypto from 'node:crypto';
import type { Response } from 'express';
import { isProduction, unlockSecret } from './env.js';

/**
 * Proof that this browser's scan of a code was counted. /r/{id} counts the scan and then sends
 * the person to the code's page (/p, /c, /m …); the page's data comes from the public API, which
 * checks the scan limit again. Without this pass, the scan that used up the limit (the 5th of 5)
 * would be told "limit reached" on its own page. With it, that scan sees its page, and only a
 * scan that /r refused gets the limit page.
 *
 * Cookie `qrs_{id}` = `${exp}.${sig}`, sig = HMAC-SHA256(secret, `pass.${id}.${exp}`). The
 * `pass.` prefix keeps it apart from unlock cookies and image sequence tokens signed with the
 * same secret. It lasts 30 minutes, long enough to read the page and send a feedback form.
 */
export const SCAN_PASS_TTL_SEC = 30 * 60;

export function scanPassCookieName(id: string): string {
  return `qrs_${id.toLowerCase()}`;
}

function sign(id: string, exp: number): string {
  return crypto.createHmac('sha256', unlockSecret()).update(`pass.${id.toLowerCase()}.${exp}`).digest('base64url');
}

export function createScanPass(id: string, now = Date.now(), ttlSec = SCAN_PASS_TTL_SEC): string {
  const exp = Math.floor(now / 1000) + ttlSec;
  return `${exp}.${sign(id, exp)}`;
}

export function verifyScanPass(id: string, token: unknown, now = Date.now()): boolean {
  if (typeof token !== 'string' || token.length > 200) return false;
  const dot = token.indexOf('.');
  if (dot <= 0) return false;
  const expStr = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!/^\d{1,12}$/.test(expStr) || !sig) return false;
  const exp = Number(expStr);
  if (exp * 1000 <= now) return false;
  const expected = Buffer.from(sign(id, exp));
  const given = Buffer.from(sig);
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

export function setScanPassCookie(res: Response, id: string): void {
  res.cookie(scanPassCookieName(id), createScanPass(id), {
    httpOnly: true,
    secure: isProduction(),
    sameSite: 'lax',
    maxAge: SCAN_PASS_TTL_SEC * 1000,
    path: '/',
  });
}

export function hasValidScanPass(cookies: Record<string, unknown> | undefined, id: string): boolean {
  return verifyScanPass(id, cookies?.[scanPassCookieName(id)]);
}
