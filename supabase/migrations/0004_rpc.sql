-- 0004 Server-side functions. All are SECURITY DEFINER with a fixed search_path and
-- can be executed only by service_role (the API); browsers cannot call them.

-- ---------------------------------------------------------------- insert helper (private)
create or replace function public._insert_qr_row(p_user_id uuid, p_row jsonb)
returns public.qr_codes
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.qr_codes;
begin
  insert into public.qr_codes (
    id, user_id, title, description, type, target_url, config, bio_data, expires_at,
    scan_limit, is_active, tz, routing_rules, qr_image_url, file_url, file_type, scan_count
  ) values (
    coalesce((p_row->>'id')::uuid, gen_random_uuid()),
    p_user_id,
    coalesce(p_row->>'title', ''),
    p_row->>'description',
    p_row->>'type',
    p_row->>'target_url',
    coalesce(nullif(p_row->'config', 'null'::jsonb), '{}'::jsonb),
    nullif(p_row->'bio_data', 'null'::jsonb),
    (p_row->>'expires_at')::timestamptz,
    (p_row->>'scan_limit')::integer,
    true,
    coalesce(p_row->>'tz', 'Asia/Ulaanbaatar'),
    nullif(p_row->'routing_rules', 'null'::jsonb),
    p_row->>'qr_image_url',
    p_row->>'file_url',
    p_row->>'file_type',
    0
  )
  returning * into r;
  return r;
end;
$$;

-- ---------------------------------------------------------------- quota check (private)
-- Locks the profile row, so concurrent creates for one user are serialised.
create or replace function public._check_qr_quota(p_user_id uuid, p_quota_type text, p_new integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  prof public.profiles;
  allowed jsonb;
  cnt integer;
begin
  select * into prof from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'no_profile' using errcode = 'P0001';
  end if;
  if prof.role = 'admin' then
    return;
  end if;
  if prof.expires_at is not null and prof.expires_at <= now() then
    raise exception 'account_expired' using errcode = 'P0001';
  end if;
  allowed := to_jsonb(prof.allowed_qr_types);
  if jsonb_typeof(allowed) = 'array' and jsonb_array_length(allowed) > 0 and not (allowed ? p_quota_type) then
    raise exception 'type_not_allowed' using errcode = 'P0001';
  end if;
  select count(*) into cnt from public.qr_codes where user_id = p_user_id;
  if cnt + p_new > coalesce(prof.qr_limit, 0) then
    raise exception 'quota_exceeded' using errcode = 'P0001';
  end if;
end;
$$;

-- ---------------------------------------------------------------- create one
create or replace function public.create_qr_code(
  p_user_id uuid,
  p_quota_type text,
  p_row jsonb,
  p_password_hash text default null
)
returns public.qr_codes
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.qr_codes;
begin
  perform public._check_qr_quota(p_user_id, p_quota_type, 1);
  r := public._insert_qr_row(p_user_id, p_row);
  if p_password_hash is not null and p_password_hash <> '' then
    insert into public.qr_secrets (qr_code_id, password_hash) values (r.id, p_password_hash);
  end if;
  return r;
end;
$$;

-- ---------------------------------------------------------------- create many (quota for the whole batch)
create or replace function public.create_qr_codes_bulk(
  p_user_id uuid,
  p_quota_type text,
  p_rows jsonb
)
returns setof public.qr_codes
language plpgsql
security definer
set search_path = public
as $$
declare
  item jsonb;
  r public.qr_codes;
begin
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    return;
  end if;
  if jsonb_array_length(p_rows) > 500 then
    raise exception 'too_many_rows' using errcode = 'P0001';
  end if;
  perform public._check_qr_quota(p_user_id, p_quota_type, jsonb_array_length(p_rows));
  for item in select value from jsonb_array_elements(p_rows) loop
    r := public._insert_qr_row(p_user_id, item);
    return next r;
  end loop;
  return;
end;
$$;

-- ---------------------------------------------------------------- record a scan
-- Re-checks active / expiry / limit under a row lock, then counts and logs atomically.
-- Returns false when the scan is not allowed (nothing is written then).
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
language plpgsql
security definer
set search_path = public
as $$
declare
  q record;
  lim integer;
begin
  select id, scan_count, scan_limit, is_active, expires_at, config->>'scanLimit' as legacy_limit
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

  update public.qr_codes set scan_count = coalesce(scan_count, 0) + 1 where id = p_qr_id;
  insert into public.scan_logs (qr_code_id, ip_address, ip_hash, user_agent, device_type, os_name, browser_name, country, city)
  values (p_qr_id, left(p_ip_anon, 64), left(p_ip_hash, 128), left(p_ua, 512), left(p_device, 30), left(p_os, 50),
          left(p_browser, 50), left(p_country, 8), left(p_city, 100));
  return true;
end;
$$;

-- ---------------------------------------------------------------- sync counts (one statement)
create or replace function public.sync_scan_counts()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
begin
  update public.qr_codes q
     set scan_count = c.n
    from (
      select q2.id, coalesce(s.n, 0)::integer as n
        from public.qr_codes q2
        left join (select qr_code_id, count(*) as n from public.scan_logs group by qr_code_id) s
          on s.qr_code_id = q2.id
    ) c
   where q.id = c.id
     and q.scan_count is distinct from c.n;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- ---------------------------------------------------------------- analytics aggregate
-- Counts per local day (in p_tz) since p_since_day, plus breakdowns. No IPs.
create or replace function public.qr_analytics(p_qr_id uuid, p_since_day date, p_tz text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with s as (
    select (scanned_at at time zone p_tz)::date as d,
           coalesce(nullif(country, ''), 'Unknown') as country,
           coalesce(nullif(city, ''), 'Unknown') as city,
           coalesce(nullif(device_type, ''), 'Unknown') as device,
           coalesce(nullif(os_name, ''), 'Unknown') as os,
           coalesce(nullif(browser_name, ''), 'Unknown') as browser
      from public.scan_logs
     where qr_code_id = p_qr_id
       and scanned_at >= (p_since_day::timestamp at time zone p_tz)
  )
  select jsonb_build_object(
    'today', (select count(*) from s where d = (now() at time zone p_tz)::date),
    'by_day', coalesce((select jsonb_agg(jsonb_build_object('date', to_char(d, 'YYYY-MM-DD'), 'count', n) order by d)
                          from (select d, count(*) as n from s group by d) x), '[]'::jsonb),
    'by_country', coalesce((select jsonb_object_agg(k, n) from (select country as k, count(*) as n from s group by 1 order by 2 desc limit 50) x), '{}'::jsonb),
    'by_city', coalesce((select jsonb_object_agg(k, n) from (select city as k, count(*) as n from s group by 1 order by 2 desc limit 50) x), '{}'::jsonb),
    'by_device', coalesce((select jsonb_object_agg(k, n) from (select device as k, count(*) as n from s group by 1 order by 2 desc limit 20) x), '{}'::jsonb),
    'by_os', coalesce((select jsonb_object_agg(k, n) from (select os as k, count(*) as n from s group by 1 order by 2 desc limit 20) x), '{}'::jsonb),
    'by_browser', coalesce((select jsonb_object_agg(k, n) from (select browser as k, count(*) as n from s group by 1 order by 2 desc limit 20) x), '{}'::jsonb)
  );
$$;

-- ---------------------------------------------------------------- privileges: service_role only
revoke all on function public._insert_qr_row(uuid, jsonb) from public, anon, authenticated;
revoke all on function public._check_qr_quota(uuid, text, integer) from public, anon, authenticated;
revoke all on function public.create_qr_code(uuid, text, jsonb, text) from public, anon, authenticated;
revoke all on function public.create_qr_codes_bulk(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.record_scan(uuid, text, text, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.sync_scan_counts() from public, anon, authenticated;
revoke all on function public.qr_analytics(uuid, date, text) from public, anon, authenticated;

grant execute on function public._insert_qr_row(uuid, jsonb) to service_role;
grant execute on function public._check_qr_quota(uuid, text, integer) to service_role;
grant execute on function public.create_qr_code(uuid, text, jsonb, text) to service_role;
grant execute on function public.create_qr_codes_bulk(uuid, text, jsonb) to service_role;
grant execute on function public.record_scan(uuid, text, text, text, text, text, text, text, text) to service_role;
grant execute on function public.sync_scan_counts() to service_role;
grant execute on function public.qr_analytics(uuid, date, text) to service_role;

-- The old client-callable counter (if it exists) let anyone inflate counts.
do $$
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.proname = 'increment_scan_count') then
    execute (
      select string_agg(format('revoke all on function %s from public, anon, authenticated', p.oid::regprocedure), '; ')
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname = 'increment_scan_count'
    );
  end if;
end $$;
