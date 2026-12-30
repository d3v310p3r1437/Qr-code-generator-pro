import { createClient, type SupabaseClient } from '@supabase/supabase-js';
// Must load before createClient below: it reads a reset link from the address first.
import { recovery } from '../lib/recovery';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** False when VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY were not set at build time. */
export const isSupabaseConfigured = Boolean(url && anonKey);

export const SUPABASE_CONFIG_ERROR =
  'VITE_SUPABASE_URL болон VITE_SUPABASE_ANON_KEY орчны хувьсагч тохируулагдаагүй байна.';

function missingClient(): SupabaseClient {
  // Public pages never touch Supabase directly, so a missing config must not
  // crash them on import. Any real use fails with a clear message instead.
  return new Proxy({} as SupabaseClient, {
    get() {
      throw new Error(SUPABASE_CONFIG_ERROR);
    },
  });
}

/**
 * The single browser client. The session is persisted in localStorage and
 * refreshed automatically; every API call sends its access token (lib/api.ts).
 */
/**
 * Which social sign-ins are switched on in Supabase (Authentication → Providers). Read from the
 * public settings endpoint, so a provider that is not set up never shows a button.
 */
export async function enabledAuthProviders(): Promise<{ google: boolean; facebook: boolean }> {
  if (!isSupabaseConfigured) return { google: false, facebook: false };
  try {
    const res = await fetch(`${url!.replace(/\/+$/, '')}/auth/v1/settings`, { headers: { apikey: anonKey! } });
    if (!res.ok) return { google: false, facebook: false };
    const data = (await res.json()) as { external?: Record<string, boolean>; disable_signup?: boolean };
    const ext = data.external ?? {};
    return { google: ext.google === true, facebook: ext.facebook === true };
  } catch {
    return { google: false, facebook: false };
  }
}

export const supabase: SupabaseClient = isSupabaseConfigured
  ? createClient(url!, anonKey!, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    })
  : missingClient();

// Registered right after the client is created, so it hears PASSWORD_RECOVERY
// even when the page that needs it loads later.
if (isSupabaseConfigured) {
  supabase.auth.onAuthStateChange((event) => {
    if (event === 'PASSWORD_RECOVERY') recovery.confirm();
    else if (event === 'SIGNED_OUT') recovery.clear();
  });
}
