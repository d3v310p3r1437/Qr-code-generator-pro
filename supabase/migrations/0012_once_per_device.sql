-- 0012 "One scan per device" («Нэг төхөөрөмж нэг удаа»).
--   * qr_codes.once_per_device: the owner's switch (off by default).
--   * The scan link gives every browser a random id in a cookie; the server sends only a salted
--     hash of it. qr_device_scans keeps one row per (code, device) that was counted.
--   * With the switch on, a device that was already counted is refused with "repeat": the scan
--     page says "Та энэ кодыг өмнө уншуулсан байна". The refusal is not counted and does not use
--     up the limit. Another person on the same wifi is a different device and is not refused.
--   * Weak spot: a private window, another browser or cleared cookies is a new device.
--   * The 0011 functions keep their signatures (called with no device, so the switch is ignored)
--     and run the new code; scan_resolve and _record_scan_v get a version with p_device_id.
-- Idempotent. Run it BEFORE deploying the matching server; the old server keeps working with it.

alter table public.qr_codes add column if not exists once_per_device boolean not null default false;

create table if not exists public.qr_device_scans (
  qr_code_id uuid not null references public.qr_codes(id) on delete cascade,
  device_hash text not null,
  first_at timestamptz not null default now(),
  variant_id text,
  primary key (qr_code_id, device_hash)
);
alter table public.qr_device_scans enable row level security;
revoke all on table public.qr_device_scans from anon, authenticated;
grant select, insert, update, delete on table public.qr_device_scans to service_role;

-- ---------------------------------------------------------------- insert helper: store the switch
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
    scan_limit, is_active, tz, routing_rules, qr_image_url, file_url, file_type, scan_count,
    folder, tags, once_per_device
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
    0,
    nullif(p_row->>'folder', ''),
    coalesce(
      (select array_agg(t) from jsonb_array_elements_text(
        case when jsonb_typeof(p_row->'tags') = 'array' then p_row->'tags' else '[]'::jsonb end) as t),
      '{}'::text[]
    ),
    coalesce((p_row->>'once_per_device')::boolean, false)
  )
  returning * into r;
  return r;
end;
$$;

-- ---------------------------------------------------------------- recording with a device
-- Returns {"ok": bool, "counted": bool, "variant": text|null, "repeat": bool}.
--   repeat = true: this device was already counted on a one-scan-per-device code.
create or replace function public._record_scan_v(
  p_qr_id uuid,
  p_ip_hash text,
  p_ip_anon text,
  p_device text,
  p_os text,
  p_browser text,
  p_country text,
  p_city text,
  p_device_id text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  q record;
  lim integer;
  v_day date;
  v_prev text;
  v_images jsonb;
  v_counts jsonb;
  v_min integer;
  v_pick text := null;
  v_last text;
  v_dev record;
  v_once boolean;
begin
  select id, type, bio_data, variant_state, scan_count, scan_limit, is_active, expires_at, tz, once_per_device,
         config->>'scanLimit' as legacy_limit
    into q
    from public.qr_codes
   where id = p_qr_id
   for update;
  if not found then
    return jsonb_build_object('ok', false, 'counted', false, 'variant', null, 'repeat', false);
  end if;
  if not coalesce(q.is_active, true) then
    return jsonb_build_object('ok', false, 'counted', false, 'variant', null, 'repeat', false);
  end if;
  if q.expires_at is not null and q.expires_at <= now() then
    return jsonb_build_object('ok', false, 'counted', false, 'variant', null, 'repeat', false);
  end if;
  v_once := coalesce(q.once_per_device, false) and nullif(p_device_id, '') is not null;

  -- One scan per device: a device that was already counted is refused with "repeat" (not counted,
  -- nothing written), even after the limit was reached. A second open within 10 seconds (double
  -- taps, scanner apps that open twice) still goes through with the same picture.
  if v_once then
    select d.first_at, d.variant_id into v_dev
      from public.qr_device_scans d
     where d.qr_code_id = p_qr_id and d.device_hash = left(p_device_id, 128);
    if found then
      if v_dev.first_at > now() - interval '10 seconds' then
        return jsonb_build_object('ok', true, 'counted', false, 'variant', v_dev.variant_id, 'repeat', false);
      end if;
      return jsonb_build_object('ok', false, 'counted', false, 'variant', null, 'repeat', true);
    end if;
  end if;

  lim := q.scan_limit;
  if lim is null and q.legacy_limit ~ '^[0-9]{1,9}$' then
    lim := nullif(q.legacy_limit::integer, 0);
  end if;
  if lim is not null and coalesce(q.scan_count, 0) >= lim then
    return jsonb_build_object('ok', false, 'counted', false, 'variant', null, 'repeat', false);
  end if;

  -- The same visitor again within 10 seconds (double taps, scanner apps that open twice): let
  -- them through with the picture they already got, but write and count nothing.
  -- With one scan per device the device itself is checked above, so other people on the same
  -- network within 10 seconds are counted.
  if p_ip_hash is not null and not v_once then
    select s.variant_id into v_prev
      from public.scan_logs s
     where s.qr_code_id = p_qr_id and s.ip_hash = left(p_ip_hash, 128) and s.scanned_at > now() - interval '10 seconds'
     order by s.scanned_at desc
     limit 1;
    if found then
      return jsonb_build_object('ok', true, 'counted', false, 'variant', v_prev, 'repeat', false);
    end if;
  end if;

  if q.type = 'image_sequence' then
    v_images := case when jsonb_typeof(q.bio_data->'images') = 'array' then q.bio_data->'images' else '[]'::jsonb end;
    if jsonb_array_length(v_images) = 0 then
      return jsonb_build_object('ok', false, 'counted', false, 'variant', null, 'repeat', false);
    end if;
    v_counts := case when jsonb_typeof(q.variant_state->'counts') = 'object' then q.variant_state->'counts' else '{}'::jsonb end;
    v_last := q.variant_state->>'last';

    select min(case when (v_counts->>(img->>'id')) ~ '^[0-9]{1,9}$' then (v_counts->>(img->>'id'))::integer else 0 end)
      into v_min
      from jsonb_array_elements(v_images) as t(img);
    if coalesce((q.bio_data->>'repeat')::boolean, false) = false and v_min >= 1 then
      -- Every picture was shown once and repeats are off.
      return jsonb_build_object('ok', false, 'counted', false, 'variant', null, 'repeat', false);
    end if;

    if q.bio_data->>'order' = 'sequence' then
      select img->>'id' into v_pick
        from jsonb_array_elements(v_images) with ordinality as t(img, i)
       where (case when (v_counts->>(img->>'id')) ~ '^[0-9]{1,9}$' then (v_counts->>(img->>'id'))::integer else 0 end) = v_min
       order by i
       limit 1;
    else
      select img->>'id' into v_pick
        from jsonb_array_elements(v_images) as t(img)
       where (case when (v_counts->>(img->>'id')) ~ '^[0-9]{1,9}$' then (v_counts->>(img->>'id'))::integer else 0 end) = v_min
       order by ((img->>'id') is not distinct from v_last), random()
       limit 1;
    end if;

    -- New counts: only pictures still in the list, the chosen one plus one.
    select coalesce(jsonb_object_agg(
             img->>'id',
             (case when (v_counts->>(img->>'id')) ~ '^[0-9]{1,9}$' then (v_counts->>(img->>'id'))::integer else 0 end)
               + case when img->>'id' = v_pick then 1 else 0 end), '{}'::jsonb)
      into v_counts
      from jsonb_array_elements(v_images) as t(img);

    update public.qr_codes
       set scan_count = coalesce(scan_count, 0) + 1,
           variant_state = jsonb_build_object('counts', v_counts, 'last', v_pick)
     where id = p_qr_id;
  else
    update public.qr_codes set scan_count = coalesce(scan_count, 0) + 1 where id = p_qr_id;
  end if;

  insert into public.scan_logs (qr_code_id, ip_address, ip_hash, user_agent, device_type, os_name, browser_name, country, city, variant_id)
  values (p_qr_id, left(p_ip_anon, 64), left(p_ip_hash, 128), null, left(p_device, 30), left(p_os, 50),
          left(p_browser, 50), left(p_country, 8), left(p_city, 100), v_pick);

  if v_once then
    insert into public.qr_device_scans (qr_code_id, device_hash, variant_id)
    values (p_qr_id, left(p_device_id, 128), v_pick)
    on conflict (qr_code_id, device_hash) do nothing;
  end if;

  begin
    v_day := (now() at time zone coalesce(nullif(q.tz, ''), 'Asia/Ulaanbaatar'))::date;
  exception when others then
    v_day := (now() at time zone 'Asia/Ulaanbaatar')::date;
  end;
  insert into public.scan_daily as d (qr_code_id, day, country, city, device, os, browser, n)
  values (p_qr_id, v_day, coalesce(left(p_country, 8), ''), coalesce(left(p_city, 100), ''), coalesce(left(p_device, 30), ''),
          coalesce(left(p_os, 50), ''), coalesce(left(p_browser, 50), ''), 1)
  on conflict (qr_code_id, day, country, city, device, os, browser) do update set n = d.n + 1;
  return jsonb_build_object('ok', true, 'counted', true, 'variant', v_pick, 'repeat', false);
end;
$$;

-- The 0011 signature: no device, so the switch is ignored (old server).
create or replace function public._record_scan_v(
  p_qr_id uuid,
  p_ip_hash text,
  p_ip_anon text,
  p_device text,
  p_os text,
  p_browser text,
  p_country text,
  p_city text
)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select public._record_scan_v(p_qr_id, p_ip_hash, p_ip_anon, p_device, p_os, p_browser, p_country, p_city, null::text);
$$;

-- ---------------------------------------------------------------- one call per scan
-- As in 0011, plus p_device_id and "repeat".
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
  p_city text,
  p_device_id text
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
  v_variant text := null;
  v_repeat boolean := false;
  v_res jsonb;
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
    v_res := public._record_scan_v(p_qr_id, p_ip_hash, p_ip_anon, p_device, p_os, p_browser, p_country, p_city, p_device_id);
    v_recorded := coalesce((v_res->>'ok')::boolean, false);
    v_variant := v_res->>'variant';
    v_repeat := coalesce((v_res->>'repeat')::boolean, false);
    if coalesce((v_res->>'counted')::boolean, false) then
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
    'recorded', v_recorded,
    'variant', v_variant,
    'repeat', v_repeat
  );
end;
$$;

-- The 0011 signature (old server): no device.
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
language sql
security definer
set search_path = public
as $$
  select public.scan_resolve(p_qr_id, p_record, p_unlocked, p_ip_hash, p_ip_anon, p_device, p_os, p_browser, p_country, p_city, null::text);
$$;

revoke all on function public._insert_qr_row(uuid, jsonb) from public, anon, authenticated;
revoke all on function public._record_scan_v(uuid, text, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public._record_scan_v(uuid, text, text, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.scan_resolve(uuid, boolean, boolean, text, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.scan_resolve(uuid, boolean, boolean, text, text, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public._insert_qr_row(uuid, jsonb) to service_role;
grant execute on function public._record_scan_v(uuid, text, text, text, text, text, text, text) to service_role;
grant execute on function public._record_scan_v(uuid, text, text, text, text, text, text, text, text) to service_role;
grant execute on function public.scan_resolve(uuid, boolean, boolean, text, text, text, text, text, text, text) to service_role;
grant execute on function public.scan_resolve(uuid, boolean, boolean, text, text, text, text, text, text, text, text) to service_role;
