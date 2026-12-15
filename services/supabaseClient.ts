import { createClient, type SupabaseClient } from '@supabase/supabase-js';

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
export const supabase: SupabaseClient = isSupabaseConfigured
  ? createClient(url!, anonKey!, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    })
  : missingClient();
