import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from '../services/supabaseClient';
import { apiFetch, ApiError } from './api';
import { takePrefetched } from './prefetch';
import type { Me } from './apiTypes';
import { syncAccountLanguage } from './i18n';

// ---------------------------------------------------------------------------
// Session (Supabase auth). Only the signed-in part of the app mounts this, so
// public QR pages never wait for it.
// ---------------------------------------------------------------------------

interface SessionState {
  session: Session | null;
  loading: boolean;
  signOut: () => Promise<void>;
}

const SessionContext = createContext<SessionState | null>(null);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(isSupabaseConfigured);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let active = true;
    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          // A broken refresh token leaves a stale session behind; clear it.
          supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
          setSession(null);
        } else {
          setSession(data.session);
        }
      })
      .catch(() => active && setSession(null))
      .finally(() => active && setLoading(false));

    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      if (!active) return;
      setSession(next);
      setLoading(false);
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  // Open in the language saved in the account (or save this browser's choice to it).
  const userId = session?.user.id;
  useEffect(() => {
    if (userId && session) syncAccountLanguage(session.user);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const signOut = useCallback(async () => {
    try {
      await supabase.auth.signOut();
    } catch {
      await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
    }
    setSession(null);
  }, []);

  const value = useMemo(() => ({ session, loading, signOut }), [session, loading, signOut]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionState {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside <SessionProvider>');
  return ctx;
}

// ---------------------------------------------------------------------------
// Me (GET /api/me): role, quota and allowed types of the signed-in person.
// ---------------------------------------------------------------------------

export interface MeState {
  me: Me | null;
  loading: boolean;
  error: ApiError | null;
  refresh: () => Promise<void>;
}

const MeContext = createContext<MeState | null>(null);

export function MeProvider({ userId, children }: { userId: string; children: React.ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);
  const seq = useRef(0);

  const load = useCallback(async (quiet: boolean) => {
    const n = ++seq.current;
    if (!quiet) setLoading(true);
    try {
      // The first load may already be on its way (started in index.tsx).
      const data = await ((!quiet && takePrefetched<Me>('/api/me')) || apiFetch<Me>('/api/me'));
      if (n !== seq.current) return;
      setMe(data);
      setError(null);
    } catch (err) {
      if (n !== seq.current) return;
      const apiErr = err instanceof ApiError ? err : new ApiError('server_error', 0, '');
      // A failed background refresh keeps the last good profile, except when
      // the account itself is no longer usable.
      if (!quiet || ['unauthorized', 'no_profile', 'account_expired'].includes(apiErr.code)) {
        setError(apiErr);
        if (!quiet) setMe(null);
      }
    } finally {
      if (n === seq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    setMe(null);
    load(false);
  }, [userId, load]);

  const refresh = useCallback(() => load(me !== null), [load, me]);

  const value = useMemo(() => ({ me, loading, error, refresh }), [me, loading, error, refresh]);
  return <MeContext.Provider value={value}>{children}</MeContext.Provider>;
}

export function useMe(): MeState {
  const ctx = useContext(MeContext);
  if (!ctx) throw new Error('useMe must be used inside <MeProvider>');
  return ctx;
}

/** For pages rendered behind RequireAuth, where `me` has already loaded. */
export function useRequiredMe(): Me {
  const { me } = useMe();
  if (!me) throw new Error('useRequiredMe used before the profile loaded');
  return me;
}
