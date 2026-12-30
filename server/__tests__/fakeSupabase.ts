/**
 * In-memory stand-in for the parts of supabase-js the server uses
 * (PostgREST query builder subset, rpc, auth admin, storage). No network.
 * RPCs mirror supabase/migrations/0004_rpc.sql.
 */
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { pickVariant, seqImages } from '../../shared/qr/imageSequence.js';
import { STATIC_TYPES } from '../../shared/qr/payloads.js';

type Row = Record<string, any>;
type Err = { code: string; message: string; status?: number } | null;
export type Result = { data: any; error: Err; count?: number | null };

const PK: Record<string, string> = { profiles: 'id', qr_codes: 'id', qr_secrets: 'qr_code_id', scan_logs: 'id' };

let clock = Date.parse('2026-01-01T00:00:00Z');
function nextTimestamp(): string {
  clock += 1000;
  return new Date(clock).toISOString();
}

function parseSelect(cols: string | undefined): ((row: Row) => Row) | null {
  if (!cols || cols.trim() === '*') return null;
  const parts = cols.split(',').map((s) => s.trim()).filter(Boolean);
  const getters = parts.map((part) => {
    let alias: string | null = null;
    let expr = part;
    const colon = part.indexOf(':');
    if (colon > 0) {
      alias = part.slice(0, colon).trim();
      expr = part.slice(colon + 1).trim();
    }
    const m = /^(\w+)(?:(->>?)(\w+))?$/.exec(expr);
    if (!m) throw new Error(`fake: unsupported select "${part}"`);
    const [, col, arrow, key] = m;
    const name = alias ?? (key ?? col);
    return (row: Row): [string, unknown] => {
      let v = row[col];
      if (arrow) {
        v = v && typeof v === 'object' ? v[key] : undefined;
        if (v === undefined) v = null;
        if (arrow === '->>' && v !== null) v = typeof v === 'object' ? JSON.stringify(v) : String(v);
      }
      return [name, v === undefined ? null : v];
    };
  });
  return (row) => Object.fromEntries(getters.map((g) => g(row)));
}

const clone = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

class Query implements PromiseLike<Result> {
  private op: 'select' | 'insert' | 'update' | 'delete' | 'upsert' = 'select';
  private payload: any;
  private filters: ((r: Row) => boolean)[] = [];
  private projector: ((row: Row) => Row) | null = null;
  private returning = false;
  private countMode = false;
  private headOnly = false;
  private orderBy: { col: string; asc: boolean }[] = [];
  private lim: number | null = null;
  private from_: number | null = null;
  private to_: number | null = null;
  private mode: 'many' | 'single' | 'maybe' = 'many';
  /** One-to-one embeds such as `qr_secrets(qr_code_id)`: child table joined on its FK to this row's id. */
  private embeds: { table: string; cols: string }[] = [];
  private embedError: Err = null;

  constructor(private db: FakeSupabase, private table: string) {}

  select(cols?: string, opts?: { count?: string; head?: boolean }) {
    if (this.op === 'select') {
      const embedRe = /,?\s*(\w+)\(([^)]*)\)/g;
      this.embeds = [...(cols ?? '').matchAll(embedRe)].map((m) => ({ table: m[1], cols: m[2] }));
      if (this.embeds.length && this.db.failEmbeds) {
        this.embedError = { code: 'PGRST200', message: 'Could not find a relationship' };
      }
      cols = cols?.replace(embedRe, '');
      this.projector = parseSelect(cols);
      this.countMode = !!opts?.count;
      this.headOnly = !!opts?.head;
    } else {
      this.returning = true;
      this.projector = parseSelect(cols);
    }
    return this;
  }
  insert(values: Row | Row[]) {
    this.op = 'insert';
    this.payload = values;
    return this;
  }
  upsert(values: Row | Row[], _opts?: unknown) {
    this.op = 'upsert';
    this.payload = values;
    return this;
  }
  update(values: Row) {
    this.op = 'update';
    this.payload = values;
    return this;
  }
  delete() {
    this.op = 'delete';
    return this;
  }
  eq(col: string, v: unknown) {
    this.filters.push((r) => r[col] === v);
    return this;
  }
  neq(col: string, v: unknown) {
    this.filters.push((r) => r[col] !== v);
    return this;
  }
  in(col: string, vs: unknown[]) {
    this.filters.push((r) => vs.includes(r[col]));
    return this;
  }
  gte(col: string, v: any) {
    this.filters.push((r) => r[col] >= v);
    return this;
  }
  lte(col: string, v: any) {
    this.filters.push((r) => r[col] <= v);
    return this;
  }
  gt(col: string, v: any) {
    this.filters.push((r) => r[col] > v);
    return this;
  }
  lt(col: string, v: any) {
    this.filters.push((r) => r[col] < v);
    return this;
  }
  order(col: string, opts?: { ascending?: boolean }) {
    this.orderBy.push({ col, asc: opts?.ascending !== false });
    return this;
  }
  limit(n: number) {
    this.lim = n;
    return this;
  }
  range(a: number, b: number) {
    this.from_ = a;
    this.to_ = b;
    return this;
  }
  single() {
    this.mode = 'single';
    return this;
  }
  maybeSingle() {
    this.mode = 'maybe';
    return this;
  }

  then<A = Result, B = never>(ok?: ((v: Result) => A | PromiseLike<A>) | null, bad?: ((e: any) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
    let result: Result;
    try {
      result = this.run();
    } catch (e) {
      return Promise.reject(e).then(ok, bad);
    }
    return Promise.resolve(result).then(ok, bad);
  }

  private matches(): Row[] {
    return this.db.rows(this.table).filter((r) => this.filters.every((f) => f(r)));
  }

  private finish(rows: Row[], count?: number): Result {
    let out = rows;
    for (const o of [...this.orderBy].reverse()) {
      out = [...out].sort((a, b) => (a[o.col] === b[o.col] ? 0 : (a[o.col] > b[o.col] ? 1 : -1) * (o.asc ? 1 : -1)));
    }
    if (this.from_ !== null) out = out.slice(this.from_, (this.to_ ?? out.length) + 1);
    if (this.lim !== null) out = out.slice(0, this.lim);
    if (this.embedError) return { data: null, error: this.embedError };
    const proj = this.projector;
    const data = out.map((r) => {
      const o = clone(proj ? proj(r) : r);
      for (const e of this.embeds) {
        const fk = PK[e.table] ?? 'id';
        const child = this.db.rows(e.table).find((c) => c[fk] === r.id);
        o[e.table] = child ? (parseSelect(e.cols) ?? ((x: Row) => x))(child) : null;
      }
      return o;
    });
    if (this.headOnly) return { data: null, error: null, count: count ?? rows.length };
    if (this.mode === 'single') {
      if (data.length !== 1) return { data: null, error: { code: 'PGRST116', message: 'not single' } };
      return { data: data[0], error: null };
    }
    if (this.mode === 'maybe') {
      if (data.length > 1) return { data: null, error: { code: 'PGRST116', message: 'multiple' } };
      return { data: data[0] ?? null, error: null };
    }
    return { data, error: null, ...(this.countMode ? { count: count ?? rows.length } : {}) };
  }

  private run(): Result {
    const t = this.db.failTables.get(this.table);
    if (t) return { data: null, error: t };
    switch (this.op) {
      case 'select': {
        const rows = this.matches();
        return this.finish(rows, rows.length);
      }
      case 'insert':
      case 'upsert': {
        const list = (Array.isArray(this.payload) ? this.payload : [this.payload]).map(clone);
        const out: Row[] = [];
        for (const v of list) {
          const res = this.db.insertRow(this.table, v, this.op === 'upsert');
          if (res.error) return { data: null, error: res.error };
          out.push(res.row!);
        }
        return this.returning ? this.finish(out) : { data: null, error: null };
      }
      case 'update': {
        const rows = this.matches();
        for (const r of rows) Object.assign(r, clone(this.payload));
        return this.returning ? this.finish(rows) : { data: null, error: null };
      }
      case 'delete': {
        const rows = this.matches();
        for (const r of rows) this.db.deleteRow(this.table, r);
        return this.returning ? this.finish(rows) : { data: null, error: null };
      }
    }
  }
}

function rpcError(message: string, code = 'P0001'): { data: null; error: Err } {
  return { data: null, error: { code, message } };
}

function zoneDay(date: Date, tz: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

export interface FakeUser {
  id: string;
  email: string;
}

export class FakeSupabase {
  tables: Record<string, Row[]> = { profiles: [], qr_codes: [], qr_secrets: [], scan_logs: [], scan_daily: [] };
  tokens = new Map<string, FakeUser>();
  authUsers = new Map<string, FakeUser>();
  storageObjects = new Map<string, Set<string>>([
    ['qrcodes', new Set()],
    ['qrfiles', new Set()],
  ]);
  missingRpcs = new Set<string>();
  /** Per-test answers for RPCs the fake does not model (the billing functions are tested in SQL). */
  rpcStubs = new Map<string, (args: any) => Result>();
  /** A database before migration 0012: scan_resolve without p_device_id only. */
  before0012 = false;
  /** Simulates a PostgREST schema cache without the qr_secrets relationship. */
  failEmbeds = false;
  failTables = new Map<string, Err>();
  rpcCalls: { name: string; args: any }[] = [];
  lastCreateUser: { email: string; app_metadata?: Record<string, unknown> } | null = null;
  private logSeq = 0;

  rows(table: string): Row[] {
    if (!this.tables[table]) this.tables[table] = [];
    return this.tables[table];
  }

  insertRow(table: string, v: Row, upsert: boolean): { row?: Row; error?: Err } {
    const pk = PK[table] ?? 'id';
    const rows = this.rows(table);
    if (table === 'scan_logs' && v.id === undefined) v.id = ++this.logSeq;
    if (table === 'qr_codes') {
      v = { scan_count: 0, is_active: true, tz: 'Asia/Ulaanbaatar', config: {}, created_at: nextTimestamp(), ...v };
      if (!v.id) v.id = crypto.randomUUID();
    }
    if (table === 'profiles') v = { role: 'user', qr_limit: 10, allowed_qr_types: null, expires_at: null, created_at: nextTimestamp(), ...v };
    if (table === 'scan_logs') v = { scanned_at: new Date().toISOString(), ...v };
    if (table === 'feedback_responses') v = { id: crypto.randomUUID(), created_at: new Date().toISOString(), comment: null, contact: null, ...v };
    const existing = rows.find((r) => r[pk] === v[pk]);
    if (existing) {
      if (!upsert) return { error: { code: '23505', message: 'duplicate key' } };
      Object.assign(existing, v);
      return { row: existing };
    }
    rows.push(v);
    return { row: v };
  }

  deleteRow(table: string, row: Row): void {
    const rows = this.rows(table);
    const i = rows.indexOf(row);
    if (i >= 0) rows.splice(i, 1);
    if (table === 'qr_codes') {
      for (const t of ['scan_logs', 'qr_secrets', 'feedback_responses']) {
        for (const r of this.rows(t).filter((x) => x.qr_code_id === row.id)) this.deleteRow(t, r);
      }
    }
    if (table === 'profiles') {
      for (const r of this.rows('qr_codes').filter((x) => x.user_id === row.id)) this.deleteRow('qr_codes', r);
    }
  }

  /** Every table a test request read or wrote, in order. */
  fromCalls: string[] = [];

  from(table: string) {
    this.fromCalls.push(table);
    return new Query(this, table);
  }

  // ------------------------------------------------------------------ helpers for tests
  addUser(opts: Partial<Row> & { email: string; role?: 'user' | 'admin' }): { user: FakeUser; token: string } {
    const user = { id: crypto.randomUUID(), email: opts.email };
    this.authUsers.set(user.id, user);
    const token = `tok_${crypto.randomBytes(12).toString('hex')}`;
    this.tokens.set(token, user);
    const { email: _e, ...rest } = opts;
    this.insertRow('profiles', { id: user.id, email: user.email, ...rest }, false);
    return { user, token };
  }

  addQr(row: Row): Row {
    return this.insertRow('qr_codes', clone(row), false).row!;
  }

  // ------------------------------------------------------------------ rpc
  private checkQuota(userId: string, type: string, n: number): string | null {
    const prof = this.rows('profiles').find((p) => p.id === userId);
    if (!prof) return 'no_profile';
    if (prof.role === 'admin') return null;
    if (prof.expires_at && Date.parse(prof.expires_at) <= Date.now()) return 'account_expired';
    const allowed = prof.allowed_qr_types;
    if (Array.isArray(allowed) && allowed.length && !allowed.includes(type)) return 'type_not_allowed';
    // Same as _check_qr_quota since 0014: static codes are free and not counted.
    if ((STATIC_TYPES as readonly string[]).includes(type)) return null;
    const cnt = this.rows('qr_codes').filter((q) => q.user_id === userId && !(STATIC_TYPES as readonly string[]).includes(q.type)).length;
    if (cnt + n > (prof.qr_limit ?? 0)) return 'quota_exceeded';
    return null;
  }

  private insertQr(userId: string, row: Row): { row?: Row; error?: Err } {
    return this.insertRow(
      'qr_codes',
      {
        id: row.id ?? crypto.randomUUID(),
        user_id: userId,
        title: row.title ?? '',
        description: row.description ?? null,
        type: row.type,
        target_url: row.target_url ?? null,
        config: row.config ?? {},
        bio_data: row.bio_data ?? null,
        expires_at: row.expires_at ?? null,
        scan_limit: row.scan_limit ?? null,
        is_active: true,
        tz: row.tz ?? 'Asia/Ulaanbaatar',
        routing_rules: row.routing_rules ?? null,
        qr_image_url: row.qr_image_url ?? null,
        file_url: row.file_url ?? null,
        file_type: row.file_type ?? null,
        folder: row.folder || null,
        tags: Array.isArray(row.tags) ? row.tags : [],
        once_per_device: row.once_per_device === true,
        scan_count: 0,
      },
      false,
    );
  }

  /**
   * Mirrors _record_scan_v in 0012: one scan per device, limit, 10-second repeat skip, picture
   * choice, raw log, daily aggregate.
   */
  recordScanV(args: any): { ok: boolean; counted: boolean; variant: string | null; repeat: boolean } {
    const no = { ok: false, counted: false, variant: null, repeat: false };
    const q = this.rows('qr_codes').find((r) => r.id === args.p_qr_id);
    if (!q || q.is_active === false) return no;
    if (q.expires_at && Date.parse(q.expires_at) <= Date.now()) return no;
    const once = q.once_per_device === true && typeof args.p_device_id === 'string' && args.p_device_id !== '';
    if (once) {
      const seen = this.rows('qr_device_scans').find((d) => d.qr_code_id === q.id && d.device_hash === args.p_device_id);
      if (seen) {
        if (Date.now() - Date.parse(seen.first_at) < 10_000) return { ok: true, counted: false, variant: seen.variant_id ?? null, repeat: false };
        return { ...no, repeat: true };
      }
    }
    let lim = q.scan_limit;
    const legacy = q.config?.scanLimit;
    if (lim == null && /^[0-9]{1,9}$/.test(String(legacy ?? ''))) lim = Number(legacy) || null;
    if (lim != null && (q.scan_count ?? 0) >= lim) return no;
    if (args.p_ip_hash && !once) {
      const prev = this.rows('scan_logs')
        .filter((s) => s.qr_code_id === q.id && s.ip_hash === args.p_ip_hash && Date.now() - Date.parse(s.scanned_at) < 10_000)
        .sort((a, b) => Date.parse(b.scanned_at) - Date.parse(a.scanned_at))[0];
      if (prev) return { ok: true, counted: false, variant: prev.variant_id ?? null, repeat: false };
    }
    let pick: string | null = null;
    if (q.type === 'image_sequence') {
      const images = seqImages(q.bio_data);
      if (!images.length) return no;
      const counts: Record<string, number> = { ...(q.variant_state?.counts ?? {}) };
      pick = pickVariant(images, counts, {
        repeat: q.bio_data?.repeat === true,
        order: q.bio_data?.order === 'sequence' ? 'sequence' : 'shuffle',
        last: q.variant_state?.last ?? null,
        random: this.random,
      });
      if (!pick) return no;
      const next: Record<string, number> = {};
      for (const img of images) next[img.id] = (counts[img.id] ?? 0) + (img.id === pick ? 1 : 0);
      q.variant_state = { counts: next, last: pick };
    }
    q.scan_count = (q.scan_count ?? 0) + 1;
    this.insertRow(
      'scan_logs',
      {
        qr_code_id: q.id, ip_address: args.p_ip_anon, ip_hash: args.p_ip_hash, user_agent: null,
        device_type: args.p_device, os_name: args.p_os, browser_name: args.p_browser, country: args.p_country, city: args.p_city,
        variant_id: pick,
      },
      false,
    );
    if (once) {
      this.rows('qr_device_scans').push({
        qr_code_id: q.id, device_hash: args.p_device_id, first_at: new Date().toISOString(), variant_id: pick,
      });
    }
    this.addScanDaily({
      qr_code_id: q.id, day: zoneDay(new Date(), q.tz || 'Asia/Ulaanbaatar'), country: args.p_country ?? '', city: args.p_city ?? '',
      device: args.p_device ?? '', os: args.p_os ?? '', browser: args.p_browser ?? '', n: 1,
    });
    return { ok: true, counted: true, variant: pick, repeat: false };
  }

  /** Random source for picture choice; tests may replace it. */
  random: () => number = Math.random;

  recordScanCore(args: any): boolean {
    return this.recordScanV(args).ok;
  }

  addScanDaily(r: { qr_code_id: string; day: string; country?: string; city?: string; device?: string; os?: string; browser?: string; n: number }): void {
    const full = { country: '', city: '', device: '', os: '', browser: '', ...r };
    const same = this.rows('scan_daily').find(
      (d) => d.qr_code_id === full.qr_code_id && d.day === full.day && d.country === full.country && d.city === full.city &&
        d.device === full.device && d.os === full.os && d.browser === full.browser,
    );
    if (same) same.n += full.n;
    else this.rows('scan_daily').push(full);
  }

  async rpc(name: string, args: any = {}): Promise<Result> {
    this.rpcCalls.push({ name, args: clone(args) });
    if (this.missingRpcs.has(name)) return rpcError(`Could not find the function public.${name}`, 'PGRST202');
    const stub = this.rpcStubs.get(name);
    if (stub) return stub(clone(args));
    switch (name) {
      case 'create_qr_code': {
        const q = this.checkQuota(args.p_user_id, args.p_quota_type, 1);
        if (q) return rpcError(q);
        const res = this.insertQr(args.p_user_id, args.p_row);
        if (res.error) return { data: null, error: res.error };
        if (args.p_password_hash) this.insertRow('qr_secrets', { qr_code_id: res.row!.id, password_hash: args.p_password_hash }, false);
        return { data: clone(res.row), error: null };
      }
      case 'create_qr_codes_bulk': {
        const q = this.checkQuota(args.p_user_id, args.p_quota_type, args.p_rows.length);
        if (q) return rpcError(q);
        const out: Row[] = [];
        for (const r of args.p_rows) {
          const res = this.insertQr(args.p_user_id, r);
          if (res.error) return { data: null, error: res.error };
          out.push(clone(res.row!));
        }
        return { data: out, error: null };
      }
      case 'record_scan':
        return { data: this.recordScanCore(args), error: null };
      case 'scan_resolve': {
        if (this.before0012 && 'p_device_id' in args) {
          return rpcError('Could not find the function public.scan_resolve(..., p_device_id) in the schema cache', 'PGRST202');
        }
        const q = this.rows('qr_codes').find((r) => r.id === args.p_qr_id);
        if (!q) return { data: null, error: null };
        const legacyPw = typeof q.config?.password === 'string' && q.config.password !== '';
        const hasPassword = legacyPw || this.rows('qr_secrets').some((s) => s.qr_code_id === q.id);
        let recorded: boolean | null = null;
        let variant: string | null = null;
        let repeat = false;
        const before = q.scan_count ?? 0;
        let counted = false;
        const live = q.is_active !== false && !(q.expires_at && Date.parse(q.expires_at) <= Date.now());
        if (args.p_record && live && !['text', 'phone', 'wifi', 'phone_bulk'].includes(q.type) && (!hasPassword || args.p_unlocked)) {
          const r = this.recordScanV(args);
          recorded = r.ok;
          variant = r.variant;
          counted = r.counted;
          repeat = r.repeat;
        }
        const row = {
          id: q.id, type: q.type, title: q.title ?? null, target_url: q.target_url ?? null, bio_data: clone(q.bio_data ?? null),
          expires_at: q.expires_at ?? null, scan_count: before + (counted ? 1 : 0), scan_limit: q.scan_limit ?? null, is_active: q.is_active ?? true,
          tz: q.tz ?? null, routing_rules: clone(q.routing_rules ?? null), file_url: q.file_url ?? null, file_type: q.file_type ?? null,
          legacy_password: null, legacy_scan_limit: q.config?.scanLimit ?? null, legacy_routing: clone(q.config?.routingRules ?? null),
        };
        return { data: { row, has_password: hasPassword, recorded, variant, repeat }, error: null };
      }
      case 'sync_scan_counts': {
        let n = 0;
        for (const q of this.rows('qr_codes')) {
          const c = this.rows('scan_daily').filter((s) => s.qr_code_id === q.id).reduce((t, s) => t + s.n, 0);
          if (q.scan_count !== c) {
            q.scan_count = c;
            n++;
          }
        }
        return { data: n, error: null };
      }
      case 'purge_scan_logs': {
        const keep = Math.max(Number(args.p_keep_days ?? 90) || 90, 7);
        const cutoff = Date.now() - keep * 86_400_000;
        const before = this.rows('scan_logs').length;
        this.tables.scan_logs = this.rows('scan_logs').filter((s) => Date.parse(s.scanned_at) >= cutoff);
        return { data: before - this.tables.scan_logs.length, error: null };
      }
      case 'qr_analytics': {
        const tz = args.p_tz;
        const rows = this.rows('scan_daily').filter((s) => s.qr_code_id === args.p_qr_id && s.day >= args.p_since_day);
        const group = (key: (s: Row) => string) => {
          const o: Record<string, number> = {};
          for (const s of rows) {
            const k = key(s) || 'Unknown';
            o[k] = (o[k] ?? 0) + s.n;
          }
          return o;
        };
        const byDay = group((s) => s.day);
        const today = zoneDay(new Date(), tz);
        return {
          data: {
            today: rows.filter((s) => s.day === today).reduce((t, s) => t + s.n, 0),
            by_day: Object.entries(byDay).sort().map(([date, count]) => ({ date, count })),
            by_country: group((s) => s.country),
            by_city: group((s) => s.city),
            by_device: group((s) => s.device),
            by_os: group((s) => s.os),
            by_browser: group((s) => s.browser),
          },
          error: null,
        };
      }
      case 'qr_password_hash': {
        // 0013: pgcrypto makes $2a$ hashes at cost 10.
        if (!args.p_password) return rpcError('empty_password');
        return { data: bcrypt.hashSync(args.p_password, 10).replace(/^\$2b\$/, '$2a$'), error: null };
      }
      case 'qr_password_check': {
        const h = String(args.p_hash ?? '');
        if (!/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(h)) return { data: false, error: null };
        return { data: bcrypt.compareSync(String(args.p_password ?? ''), h), error: null };
      }
      default:
        return rpcError(`Could not find the function public.${name}`, 'PGRST202');
    }
  }

  // ------------------------------------------------------------------ auth
  auth = {
    getUser: async (token: string) => {
      const user = this.tokens.get(token);
      if (!user || !this.authUsers.has(user.id)) return { data: { user: null }, error: { code: 'bad_jwt', message: 'invalid JWT', status: 401 } };
      return { data: { user: { id: user.id, email: user.email } }, error: null };
    },
    admin: {
      createUser: async (opts: { email: string; password: string; app_metadata?: Record<string, unknown> }) => {
        this.lastCreateUser = opts;
        if ([...this.authUsers.values()].some((u) => u.email === opts.email)) {
          return { data: { user: null }, error: { code: 'email_exists', message: 'exists', status: 422 } };
        }
        const user = { id: crypto.randomUUID(), email: opts.email };
        this.authUsers.set(user.id, user);
        return { data: { user }, error: null };
      },
      deleteUser: async (id: string) => {
        if (!this.authUsers.delete(id)) return { data: null, error: { code: 'user_not_found', message: 'not found', status: 404 } };
        return { data: {}, error: null };
      },
      getUserById: async (id: string) => {
        const u = this.authUsers.get(id);
        return u ? { data: { user: u }, error: null } : { data: { user: null }, error: { code: 'user_not_found', message: 'nf', status: 404 } };
      },
    },
  };

  // ------------------------------------------------------------------ storage
  storage = {
    from: (bucket: string) => {
      const objects = this.storageObjects.get(bucket) ?? new Set<string>();
      this.storageObjects.set(bucket, objects);
      return {
        list: async (prefix: string, opts: { limit?: number; offset?: number } = {}) => {
          const base = prefix ? `${prefix.replace(/\/+$/, '')}/` : '';
          const names = new Map<string, boolean>();
          for (const p of objects) {
            if (!p.startsWith(base)) continue;
            const rest = p.slice(base.length);
            const [head, ...more] = rest.split('/');
            names.set(head, more.length > 0 || names.get(head) === true);
          }
          const items = [...names.entries()].sort().map(([name, isFolder]) => ({ name, id: isFolder ? null : `obj_${name}` }));
          const offset = opts.offset ?? 0;
          return { data: items.slice(offset, offset + (opts.limit ?? 100)), error: null };
        },
        remove: async (paths: string[]) => {
          const removed = paths.filter((p) => objects.delete(p));
          return { data: removed.map((name) => ({ name })), error: null };
        },
        createSignedUrl: async (path: string, ttl: number) => {
          if (!objects.has(path)) return { data: null, error: { code: 'not_found', message: 'Object not found' } };
          return { data: { signedUrl: `https://test.supabase.co/storage/v1/object/sign/${bucket}/${path}?token=t&ttl=${ttl}` }, error: null };
        },
      };
    },
  };
}
