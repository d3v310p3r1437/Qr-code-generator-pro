-- 0008 Folders and tags for QR codes.
--   * qr_codes.folder: one optional folder name per code (60 characters at most).
--   * qr_codes.tags: up to 10 short tags (30 characters each), lower-cased by the server.
--   * _insert_qr_row stores both on create and bulk create.
-- Idempotent. Run it BEFORE deploying the matching server: the new server reads both columns,
-- and the old server keeps working with them.

alter table public.qr_codes add column if not exists folder text;
alter table public.qr_codes add column if not exists tags text[] not null default '{}';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'qr_codes_folder_len') then
    alter table public.qr_codes add constraint qr_codes_folder_len check (folder is null or char_length(folder) between 1 and 60);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'qr_codes_tags_max') then
    alter table public.qr_codes add constraint qr_codes_tags_max check (cardinality(tags) <= 10);
  end if;
end $$;

create index if not exists qr_codes_user_folder_idx on public.qr_codes (user_id, folder);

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
    folder, tags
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
    )
  )
  returning * into r;
  return r;
end;
$$;
revoke all on function public._insert_qr_row(uuid, jsonb) from public, anon, authenticated;
grant execute on function public._insert_qr_row(uuid, jsonb) to service_role;
