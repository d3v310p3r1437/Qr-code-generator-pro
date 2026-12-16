-- 0007 Lower database, storage and egress load on the Supabase free plan.
--   * scan_daily: one row per QR, local day and (country, city, device, os, browser) instead of
--     reading every raw scan for statistics. qr_analytics and sync_scan_counts read it.
--   * scan_resolve: the /r redirect loads the row, checks the password flag and records the
--     scan in one round trip (was 2 selects + record_scan).
--   * Raw scan_logs keep no user agent, a 32-hex IP hash, skip repeats of the same visitor
--     within 10 seconds and are deleted after 90 days by purge_scan_logs (daily cron).
--   * Files behind file QRs: 10 MB per file and a per-user total (profiles.file_quota_mb, 50 MB).
-- Idempotent. Run it BEFORE deploying the matching server; the old server keeps working with it.

-- ---------------------------------------------------------------- daily aggregate
create table if not exists public.scan_daily (
  qr_code_id uuid not null references public.qr_codes (id) on delete cascade,
  day date not null,
  country text not null default '',
  city text not null default '',
  device text not null default '',
  os text not null default '',
  browser text not null default '',
  n integer not null default 0,
  primary key (qr_code_id, day, country, city, device, os, browser)
);
alter table public.scan_daily enable row level security;
-- No policies: only the service role (server) and security definer functions touch it.
revoke all on public.scan_daily from anon, authenticated;

-- Backfill once from existing raw logs, by each code's own time zone.
do $$
begin
  if not exists (select 1 from public.scan_daily limit 1) then
    insert into public.scan_daily (qr_code_id, day, country, city, device, os, browser, n)
    select s.qr_code_id,
           (s.scanned_at at time zone coalesce(nullif(q.tz, ''), 'Asia/Ulaanbaatar'))::date,
           coalesce(left(s.country, 8), ''), coalesce(left(s.city, 100), ''), coalesce(left(s.device_type, 30), ''),
           coalesce(left(s.os_name, 50), ''), coalesce(left(s.browser_name, 50), ''), count(*)::integer
      from public.scan_logs s
      join public.qr_codes q on q.id = s.qr_code_id
     group by 1, 2, 3, 4, 5, 6, 7;
  end if;
end $$;

-- BRIN index: a few kilobytes, lets the daily purge find old rows without a full scan.
create index if not exists scan_logs_scanned_brin on public.scan_logs using brin (scanned_at);

-- ---------------------------------------------------------------- recording core
create or replace function public._record_scan_core(
  p_qr_id uuid,
  p_ip_hash text,
  p_ip_anon text,
  p_device text,
  p_os text,
  p_browser text,
  p_country text,
  p_city text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  q record;
  lim integer;
  v_day date;
begin
  select id, scan_count, scan_limit, is_active, expires_at, tz, config->>'scanLimit' as legacy_limit
    into q
    from public.qr_codes
   where id = p_qr_id
   for update;
  if not found then
    return false;
  end if;
  if not coalesce(q.is_active, true) then
    return false;
  end if;
  if q.expires_at is not null and q.expires_at <= now() then
    return false;
  end if;
  lim := q.scan_limit;
  if lim is null and q.legacy_limit ~ '^[0-9]{1,9}$' then
    lim := nullif(q.legacy_limit::integer, 0);
  end if;
  if lim is not null and coalesce(q.scan_count, 0) >= lim then
    return false;
  end if;

  -- The same visitor again within 10 seconds (double taps, scanner apps that open twice): let
  -- them through, but write and count nothing.
  if p_ip_hash is not null and exists (
    select 1 from public.scan_logs
     where qr_code_id = p_qr_id and ip_hash = left(p_ip_hash, 128) and scanned_at > now() - interval '10 seconds'
  ) then
    return true;
  end if;

  update public.qr_codes set scan_count = coalesce(scan_count, 0) + 1 where id = p_qr_id;
  insert into public.scan_logs (qr_code_id, ip_address, ip_hash, user_agent, device_type, os_name, browser_name, country, city)
  values (p_qr_id, left(p_ip_anon, 64), left(p_ip_hash, 128), null, left(p_device, 30), left(p_os, 50),
          left(p_browser, 50), left(p_country, 8), left(p_city, 100));

  begin
    v_day := (now() at time zone coalesce(nullif(q.tz, ''), 'Asia/Ulaanbaatar'))::date;
  exception when others then
    v_day := (now() at time zone 'Asia/Ulaanbaatar')::date;
  end;
  insert into public.scan_daily as d (qr_code_id, day, country, city, device, os, browser, n)
  values (p_qr_id, v_day, coalesce(left(p_country, 8), ''), coalesce(left(p_city, 100), ''), coalesce(left(p_device, 30), ''),
          coalesce(left(p_os, 50), ''), coalesce(left(p_browser, 50), ''), 1)
  on conflict (qr_code_id, day, country, city, device, os, browser) do update set n = d.n + 1;
  return true;
end;
$$;

-- Kept with its old signature for a server that is not yet redeployed; the user agent is ignored.
create or replace function public.record_scan(
  p_qr_id uuid,
  p_ip_hash text,
  p_ip_anon text,
  p_ua text,
  p_device text,
  p_os text,
  p_browser text,
  p_country text,
  p_city text
)
returns boolean
language sql
security definer
set search_path = public
as $$
  select public._record_scan_core(p_qr_id, p_ip_hash, p_ip_anon, p_device, p_os, p_browser, p_country, p_city);
$$;

-- ---------------------------------------------------------------- one call per scan
-- Returns null when the code does not exist, else
--   { row: {...gate columns}, has_password: bool, recorded: null | bool }.
-- recorded is null when nothing was attempted (bot, static type, inactive, expired, locked
-- without unlock); false when the scan limit (or a race on expiry) refused it.
create or replace function public.scan_resolve(
  p_qr_id uuid,
  p_record boolean,
  p_unlocked boolean,
  p_ip_hash text,
  p_ip_anon text,
  p_device text,
  p_os text,
  p_browser text,
  p_country text,
  p_city text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_has_password boolean;
  v_recorded boolean := null;
begin
  select q.id, q.type, q.title, q.target_url, q.bio_data, q.expires_at, q.scan_count, q.scan_limit, q.is_active,
         q.tz, q.routing_rules, q.file_url, q.file_type,
         q.config->>'scanLimit' as legacy_scan_limit, q.config->'routingRules' as legacy_routing,
         coalesce(q.config->>'password', '') <> '' as legacy_has_password
    into r
    from public.qr_codes q
   where q.id = p_qr_id;
  if not found then
    return null;
  end if;

  v_has_password := r.legacy_has_password or exists (select 1 from public.qr_secrets s where s.qr_code_id = p_qr_id);

  if p_record
     and coalesce(r.is_active, true)
     and (r.expires_at is null or r.expires_at > now())
     and r.type not in ('text', 'phone', 'wifi', 'phone_bulk')
     and (not v_has_password or p_unlocked) then
    v_recorded := public._record_scan_core(p_qr_id, p_ip_hash, p_ip_anon, p_device, p_os, p_browser, p_country, p_city);
    if v_recorded then
      r.scan_count := coalesce(r.scan_count, 0) + 1;
    end if;
  end if;

  return jsonb_build_object(
    'row', jsonb_build_object(
      'id', r.id, 'type', r.type, 'title', r.title, 'target_url', r.target_url, 'bio_data', r.bio_data,
      'expires_at', r.expires_at, 'scan_count', r.scan_count, 'scan_limit', r.scan_limit, 'is_active', r.is_active,
      'tz', r.tz, 'routing_rules', r.routing_rules, 'file_url', r.file_url, 'file_type', r.file_type,
      'legacy_password', null, 'legacy_scan_limit', r.legacy_scan_limit, 'legacy_routing', r.legacy_routing
    ),
    'has_password', v_has_password,
    'recorded', v_recorded
  );
end;
$$;

-- ---------------------------------------------------------------- statistics from the aggregate
create or replace function public.qr_analytics(p_qr_id uuid, p_since_day date, p_tz text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with s as (
    select day as d,
           coalesce(nullif(country, ''), 'Unknown') as country,
           coalesce(nullif(city, ''), 'Unknown') as city,
           coalesce(nullif(device, ''), 'Unknown') as device,
           coalesce(nullif(os, ''), 'Unknown') as os,
           coalesce(nullif(browser, ''), 'Unknown') as browser,
           n
      from public.scan_daily
     where qr_code_id = p_qr_id
       and day >= p_since_day
  )
  select jsonb_build_object(
    'today', coalesce((select sum(n) from s where d = (now() at time zone p_tz)::date), 0),
    'by_day', coalesce((select jsonb_agg(jsonb_build_object('date', to_char(d, 'YYYY-MM-DD'), 'count', c) order by d)
                          from (select d, sum(n) as c from s group by d) x), '[]'::jsonb),
    'by_country', coalesce((select jsonb_object_agg(k, c) from (select country as k, sum(n) as c from s group by 1 order by 2 desc limit 50) x), '{}'::jsonb),
    'by_city', coalesce((select jsonb_object_agg(k, c) from (select city as k, sum(n) as c from s group by 1 order by 2 desc limit 50) x), '{}'::jsonb),
    'by_device', coalesce((select jsonb_object_agg(k, c) from (select device as k, sum(n) as c from s group by 1 order by 2 desc limit 20) x), '{}'::jsonb),
    'by_os', coalesce((select jsonb_object_agg(k, c) from (select os as k, sum(n) as c from s group by 1 order by 2 desc limit 20) x), '{}'::jsonb),
    'by_browser', coalesce((select jsonb_object_agg(k, c) from (select browser as k, sum(n) as c from s group by 1 order by 2 desc limit 20) x), '{}'::jsonb)
  );
$$;

-- Raw logs are purged after 90 days, so totals come from the aggregate.
create or replace function public.sync_scan_counts()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_n integer;
begin
  update public.qr_codes q
     set scan_count = c.n
    from (
      select q2.id, coalesce(s.n, 0)::integer as n
        from public.qr_codes q2
        left join (select qr_code_id, sum(n) as n from public.scan_daily group by qr_code_id) s
          on s.qr_code_id = q2.id
    ) c
   where q.id = c.id
     and q.scan_count is distinct from c.n;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- ---------------------------------------------------------------- retention
-- Deletes raw scans older than p_keep_days (at least 7), at most 50,000 per call.
create or replace function public.purge_scan_logs(p_keep_days integer default 90)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_n integer;
begin
  delete from public.scan_logs
   where id in (
     select id from public.scan_logs
      where scanned_at < now() - make_interval(days => greatest(coalesce(p_keep_days, 90), 7))
      limit 50000
   );
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- ---------------------------------------------------------------- file quota
alter table public.profiles add column if not exists file_quota_mb integer not null default 50;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_file_quota_check' and conrelid = 'public.profiles'::regclass) then
    alter table public.profiles add constraint profiles_file_quota_check check (file_quota_mb >= 0) not valid;
  end if;
end $$;

-- Bytes the caller already keeps in the private file bucket.
create or replace function public.my_file_usage_bytes()
returns bigint
language sql
stable
security definer
set search_path = public, storage
as $$
  select coalesce(sum(coalesce((o.metadata->>'size')::bigint, 0)), 0)
    from storage.objects o
   where o.bucket_id = 'qrfiles'
     and (storage.foldername(o.name))[1] = (select auth.uid())::text;
$$;

-- True while the caller is under their file quota (admins always).
create or replace function public.file_quota_ok()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admin()
      or public.my_file_usage_bytes() < coalesce(
           (select file_quota_mb from public.profiles where id = (select auth.uid())), 0
         )::bigint * 1048576;
$$;

drop policy if exists qr_files_quota on storage.objects;
create policy qr_files_quota on storage.objects
  as restrictive
  for insert to authenticated
  with check (bucket_id <> 'qrfiles' or (select public.file_quota_ok()));

-- 10 MB per file (was 30 MB).
update storage.buckets set file_size_limit = 10485760 where id = 'qrfiles';

-- ---------------------------------------------------------------- privileges
revoke all on function public._record_scan_core(uuid, text, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.record_scan(uuid, text, text, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.scan_resolve(uuid, boolean, boolean, text, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.qr_analytics(uuid, date, text) from public, anon, authenticated;
revoke all on function public.sync_scan_counts() from public, anon, authenticated;
revoke all on function public.purge_scan_logs(integer) from public, anon, authenticated;
revoke all on function public.my_file_usage_bytes() from public, anon;
revoke all on function public.file_quota_ok() from public, anon;

grant execute on function public._record_scan_core(uuid, text, text, text, text, text, text, text) to service_role;
grant execute on function public.record_scan(uuid, text, text, text, text, text, text, text, text) to service_role;
grant execute on function public.scan_resolve(uuid, boolean, boolean, text, text, text, text, text, text, text) to service_role;
grant execute on function public.qr_analytics(uuid, date, text) to service_role;
grant execute on function public.sync_scan_counts() to service_role;
grant execute on function public.purge_scan_logs(integer) to service_role;
grant execute on function public.my_file_usage_bytes() to authenticated, service_role;
grant execute on function public.file_quota_ok() to authenticated, service_role;
