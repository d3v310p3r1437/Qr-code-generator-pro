import crypto from 'node:crypto';
import type { Response } from 'express';
import { isProduction, unlockSecret } from './env.js';

export const UNLOCK_TTL_SEC = 3600;

export function unlockCookieName(id: string): string {
  return `qru_${id}`;
}

function sign(id: string, exp: number): string {
  return crypto.createHmac('sha256', unlockSecret()).update(`${id}.${exp}`).digest('base64url');
}

/** Cookie value `${exp}.${sig}`, where sig = HMAC-SHA256(secret, `${id}.${exp}`). */
export function createUnlockToken(id: string, now = Date.now(), ttlSec = UNLOCK_TTL_SEC): string {
  const exp = Math.floor(now / 1000) + ttlSec;
  return `${exp}.${sign(id, exp)}`;
}

export function verifyUnlockToken(id: string, token: unknown, now = Date.now()): boolean {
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

export function setUnlockCookie(res: Response, id: string): void {
  res.cookie(unlockCookieName(id), createUnlockToken(id), {
    httpOnly: true,
    secure: isProduction(),
    sameSite: 'lax',
    maxAge: UNLOCK_TTL_SEC * 1000,
    path: '/',
  });
}

export function hasValidUnlock(cookies: Record<string, unknown> | undefined, id: string): boolean {
  return verifyUnlockToken(id, cookies?.[unlockCookieName(id)]);
}
