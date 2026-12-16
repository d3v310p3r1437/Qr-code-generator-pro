import type { NextFunction, Request, Response } from 'express';
import type { AdminClient, AdminFactory } from './supabase.js';
import { logError, sendError } from './errors.js';

export interface Profile {
  id: string;
  email: string | null;
  role: 'admin' | 'user';
  qr_limit: number;
  allowed_qr_types: string[] | null;
  expires_at: string | null;
}

export interface AuthContext {
  userId: string;
  email: string | null;
  profile: Profile;
  isAdmin: boolean;
}

export const PROFILE_COLUMNS = 'id, email, role, qr_limit, allowed_qr_types, expires_at';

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

/** Bearer token → user (via Supabase) → profile. Generic 401 on any token problem; 403 no_profile without a profile row. */
export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const header = req.get('authorization') || '';
    const m = /^Bearer\s+([A-Za-z0-9._~+/=-]{10,4096})$/.exec(header);
    if (!m) return sendError(res, 'unauthorized');
    const admin = getAdmin(res);
    const { data, error } = await admin.auth.getUser(m[1]);
    const user = data?.user;
    if (error || !user?.id) return sendError(res, 'unauthorized');

    const { data: prof, error: profError } = await admin.from('profiles').select(PROFILE_COLUMNS).eq('id', user.id).maybeSingle();
    if (profError) {
      logError('auth.profile', profError);
      return sendError(res, 'server_error');
    }
    if (!prof) return sendError(res, 'no_profile');
    const profile: Profile = {
      id: prof.id,
      email: prof.email ?? user.email ?? null,
      role: prof.role === 'admin' ? 'admin' : 'user',
      qr_limit: typeof prof.qr_limit === 'number' ? prof.qr_limit : 0,
      allowed_qr_types: normalizeAllowed(prof.allowed_qr_types),
      expires_at: prof.expires_at ?? null,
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
