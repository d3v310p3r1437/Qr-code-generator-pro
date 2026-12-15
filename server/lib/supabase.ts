import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { serviceRoleKey, supabaseUrl } from './env.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AdminClient = SupabaseClient<any, any, any>;
export type AdminFactory = () => AdminClient | null;

let cached: AdminClient | null = null;
let cachedKey = '';

/** Service-role client, created on first use. Returns null when not configured. */
export const defaultAdminFactory: AdminFactory = () => {
  const url = supabaseUrl();
  const key = serviceRoleKey();
  if (!url || !key) return null;
  const k = `${url}|${key.length}`;
  if (cached && cachedKey === k) return cached;
  cached = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  cachedKey = k;
  return cached;
};

/** Pages through a PostgREST select (max_rows is usually 1000). */
export async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>,
  pageSize = 1000,
  maxRows = 100_000,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < maxRows; from += pageSize) {
    const { data, error } = await page(from, from + pageSize - 1);
    if (error) throw error;
    const rows = (Array.isArray(data) ? data : []) as T[];
    out.push(...rows);
    if (rows.length < pageSize) break;
  }
  return out;
}

/** Splits an array into chunks, for `.in()` filters that must stay short. */
export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
