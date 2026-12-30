import type { NextFunction, Request, Response } from 'express';
import type { AdminClient, AdminFactory } from './supabase.js';
import { logError, sendError } from './errors.js';
import { asPlan, type PlanCode } from '../../shared/billing/tiers.js';

export interface Profile {
  id: string;
  email: string | null;
  role: 'admin' | 'user';
  qr_limit: number;
  allowed_qr_types: string[] | null;
  expires_at: string | null;
  /** Plan in force (migration 0016); null = no plan limits (admins, accounts outside billing). */
  plan: PlanCode | null;
}

export interface AuthContext {
  userId: string;
  email: string | null;
  profile: Profile;
  isAdmin: boolean;
}

export const PROFILE_COLUMNS = 'id, email, role, qr_limit, allowed_qr_types, expires_at';
/** With migration 0016. */
export const PROFILE_COLUMNS_PLAN = `${PROFILE_COLUMNS}, plan_code, plan_until`;

type ProfileRow = Record<string, unknown> & { id: string };

export function getAuth(res: Response): AuthContext {
  return res.locals.auth as AuthContext;
}

export function getAdmin(res: Response): AdminClient {
  return res.locals.admin as AdminClient;
}

/** Attaches the service-role client to res.locals, or answers server_error. */
export function withAdmin(factory: AdminFactory, onMissing?: (res: Response) => void) {
  return (_req: Request, res: Response, next: NextFunction) => {
    let admin: AdminClient | null = null;
    try {
      admin = factory();
    } catch (e) {
      logError('supabase.init', e);
    }
    if (!admin) {
      console.error('[config] Supabase service client is not configured');
      if (onMissing) onMissing(res);
      else sendError(res, 'server_error');
      return;
    }
    res.locals.admin = admin;
    next();
  };
}

function normalizeAllowed(v: unknown): string[] | null {
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string');
  return null;
}

/** Profile row, with the plan columns when migration 0016 is in (falls back without them). */
async function readProfile(admin: AdminClient, id: string): Promise<{ data: ProfileRow | null; error: { code?: string } | null }> {
  const first = await admin.from('profiles').select(PROFILE_COLUMNS_PLAN).eq('id', id).maybeSingle();
  if (first.error?.code !== '42703') return first as { data: ProfileRow | null; error: { code?: string } | null };
  return (await admin.from('profiles').select(PROFILE_COLUMNS).eq('id', id).maybeSingle()) as { data: ProfileRow | null; error: { code?: string } | null };
}

function isDue(until: unknown, now = Date.now()): boolean {
  if (typeof until !== 'string') return false;
  const t = Date.parse(until);
  return Number.isFinite(t) && t <= now;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The `sub` claim of a JWT, read WITHOUT checking the signature. Only a hint
 * for starting the profile read early; never used to decide access.
 */
export function unverifiedSubject(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[1].length > 4096) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as { sub?: unknown };
    return typeof payload.sub === 'string' && UUID_RE.test(payload.sub) ? payload.sub : null;
  } catch {
    return null;
  }
}

/** Bearer token → user (via Supabase) → profile. Generic 401 on any token problem; 403 no_profile without a profile row. */
export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const header = req.get('authorization') || '';
    const m = /^Bearer\s+([A-Za-z0-9._~+/=-]{10,4096})$/.exec(header);
    if (!m) return sendError(res, 'unauthorized');
    const admin = getAdmin(res);
    const token = m[1];
    // The profile row is read at the same time as the token is checked, keyed
    // by the token's unverified `sub`. It is used only when Supabase confirms
    // that the token belongs to that same user, so nothing is trusted early;
    // it just saves one database round trip on every signed-in request.
    const claimedId = unverifiedSubject(token);
    const loadProfile = (id: string) => readProfile(admin, id);
    // Promise.resolve runs the query builder exactly once (each .then() on a
    // builder would send a new request).
    const early = claimedId ? Promise.resolve(loadProfile(claimedId)) : null;
    // A failed early read must not surface as an unhandled rejection.
    early?.catch(() => undefined);

    const { data, error } = await admin.auth.getUser(token);
    const user = data?.user;
    if (error || !user?.id) return sendError(res, 'unauthorized');

    let { data: prof, error: profError } = await (early && claimedId === user.id ? early : loadProfile(user.id));
    if (profError) {
      logError('auth.profile', profError);
      return sendError(res, 'server_error');
    }
    if (!prof) return sendError(res, 'no_profile');
    // A trial or paid period that has ended: move to the next plan before anything reads it.
    if (isDue(prof.plan_until)) {
      const { error: refreshError } = await admin.rpc('billing_refresh', { p_user: user.id });
      if (refreshError) logError('auth.billing_refresh', refreshError);
      else ({ data: prof, error: profError } = await loadProfile(user.id));
      if (profError || !prof) return sendError(res, 'server_error');
    }
    const profile: Profile = {
      id: prof.id,
      email: (prof.email as string | null | undefined) ?? user.email ?? null,
      role: prof.role === 'admin' ? 'admin' : 'user',
      qr_limit: typeof prof.qr_limit === 'number' ? prof.qr_limit : 0,
      allowed_qr_types: normalizeAllowed(prof.allowed_qr_types),
      expires_at: (prof.expires_at as string | null) ?? null,
      plan: prof.role === 'admin' ? null : asPlan(prof.plan_code),
    };
    res.locals.auth = { userId: user.id, email: user.email ?? null, profile, isAdmin: profile.role === 'admin' } satisfies AuthContext;
    next();
  } catch (e) {
    next(e);
  }
}

export function requireAdminRole(_req: Request, res: Response, next: NextFunction): void {
  if (!getAuth(res)?.isAdmin) return sendError(res, 'forbidden');
  next();
}

export function isAccountExpired(profile: Profile, now = Date.now()): boolean {
  if (profile.role === 'admin' || !profile.expires_at) return false;
  const t = Date.parse(profile.expires_at);
  return Number.isFinite(t) && t <= now;
}

/** Blocks create/update for accounts past profiles.expires_at (admins excepted). */
export function requireActiveAccount(_req: Request, res: Response, next: NextFunction): void {
  if (isAccountExpired(getAuth(res).profile)) return sendError(res, 'account_expired');
  next();
}
