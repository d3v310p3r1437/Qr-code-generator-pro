import type { AdminClient } from './supabase.js';
import { effectiveScanLimit } from './qr.js';

/** Only what the public side needs; JSON paths keep legacy config fields small. */
export const GATE_COLUMNS: string =
  'id, type, title, target_url, bio_data, expires_at, scan_count, scan_limit, is_active, tz, routing_rules, file_url, file_type, ' +
  'legacy_password:config->>password, legacy_scan_limit:config->>scanLimit, legacy_routing:config->routingRules';

export interface GateRow {
  id: string;
  type: string;
  title: string | null;
  target_url: string | null;
  bio_data: unknown;
  expires_at: string | null;
  scan_count: number | null;
  scan_limit: number | null;
  is_active: boolean | null;
  tz: string | null;
  routing_rules: unknown;
  file_url: string | null;
  file_type: string | null;
  legacy_password: string | null;
  legacy_scan_limit: unknown;
  legacy_routing: unknown;
}

export interface GateRecord {
  row: GateRow;
  passwordHash: string | null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(id: string): boolean {
  return UUID_RE.test(id);
}

/** Loads a QR row and its password hash (secret table first, legacy config second). Null when missing. */
export async function loadGateRecord(admin: AdminClient, id: string): Promise<GateRecord | null> {
  if (!isUuid(id)) return null;
  const [rowRes, secretRes] = await Promise.all([
    admin.from('qr_codes').select(GATE_COLUMNS).eq('id', id).maybeSingle(),
    admin.from('qr_secrets').select('password_hash').eq('qr_code_id', id).maybeSingle(),
  ]);
  if (rowRes.error) throw rowRes.error;
  if (secretRes.error) throw secretRes.error;
  const row = rowRes.data as GateRow | null;
  if (!row) return null;
  const hash = (secretRes.data as { password_hash?: string } | null)?.password_hash || row.legacy_password || null;
  return { row, passwordHash: hash };
}

export type GateFailure = 'not_found' | 'expired' | 'limit';

/** Availability checks shared by /r and the public API (password handled separately). */
export function gateFailure(rec: GateRecord | null, now = Date.now()): GateFailure | null {
  if (!rec || rec.row.is_active === false) return 'not_found';
  const exp = rec.row.expires_at ? Date.parse(rec.row.expires_at) : NaN;
  if (Number.isFinite(exp) && exp <= now) return 'expired';
  const limit = effectiveScanLimit(rec.row);
  if (limit !== null && (rec.row.scan_count ?? 0) >= limit) return 'limit';
  return null;
}
