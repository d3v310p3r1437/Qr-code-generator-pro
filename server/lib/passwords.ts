import bcrypt from 'bcryptjs';
import type { AdminClient } from './supabase.js';

/**
 * Passwords of protected QR codes. Hashing and checking run in Postgres
 * (migration 0013, pgcrypto), so a check costs the API no CPU: on Cloudflare
 * Workers' free plan a request may use only 10 ms, and bcrypt in JavaScript
 * takes about 70 ms. Until 0013 is run the database answers PGRST202 and the
 * same bcrypt hash is made or checked in JavaScript instead.
 */

const BCRYPT_ROUNDS = 10;
const BCRYPT_HASH_RE = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;

function isMissingFunction(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === 'PGRST202';
}

export function isBcryptHash(hash: unknown): hash is string {
  return typeof hash === 'string' && BCRYPT_HASH_RE.test(hash);
}

export async function hashPassword(admin: AdminClient, password: string): Promise<string> {
  const { data, error } = await admin.rpc('qr_password_hash', { p_password: password });
  if (!error && isBcryptHash(data)) return data;
  if (error && !isMissingFunction(error)) throw error;
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

/** False for a wrong password or a stored value that is not a bcrypt hash; throws on database errors. */
export async function checkPassword(admin: AdminClient, password: string, hash: string): Promise<boolean> {
  if (!isBcryptHash(hash)) return false;
  const { data, error } = await admin.rpc('qr_password_check', { p_password: password, p_hash: hash });
  if (!error) return data === true;
  if (!isMissingFunction(error)) throw error;
  return bcrypt.compare(password, hash);
}
