-- 0003 Row level security. The API uses the service role (bypasses RLS);
-- these policies limit what a browser can do with the anon key + a user JWT
-- (realtime included: subscribers only receive rows their policies allow).

-- ---------------------------------------------------------------- helpers
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated, service_role;

-- New auth users get a profile with safe defaults. Role and limits never come from user metadata.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, role, qr_limit, allowed_qr_types, expires_at)
  values (new.id, new.email, 'user', 10, null, null)
  on conflict (id) do nothing;
  return new;
end;
$$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------- enable RLS
alter table public.profiles enable row level security;
alter table public.qr_codes enable row level security;
alter table public.scan_logs enable row level security;
alter table public.qr_secrets enable row level security;

-- Drop every existing policy on these tables so old permissive ones cannot linger.
do $$
declare pol record;
begin
  for pol in
    select policyname, tablename from pg_policies
    where schemaname = 'public' and tablename in ('profiles', 'qr_codes', 'scan_logs', 'qr_secrets')
  loop
    execute format('drop policy if exists %I on public.%I', pol.policyname, pol.tablename);
  end loop;
end $$;

-- ---------------------------------------------------------------- profiles
-- Read own row (admins read all). No client insert/update/delete: the trigger and the API write profiles.
create policy profiles_select_own on public.profiles
  for select to authenticated
  using (id = auth.uid() or (select public.is_admin()));

revoke insert, update, delete, truncate on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;

-- ---------------------------------------------------------------- qr_codes
-- Owner read/update/delete; admins everything. Creation goes through the API only
-- (create_qr_code RPC enforces quota and allowed types), so clients get no INSERT.
create policy qr_codes_select_own on public.qr_codes
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy qr_codes_update_own on public.qr_codes
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy qr_codes_delete_own on public.qr_codes
  for delete to authenticated
  using (user_id = (select auth.uid()));

create policy qr_codes_admin_all on public.qr_codes
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- Column-level grants: a client can never move a row to another user, change its
-- type or set its scan count. (Column revokes alone do nothing while a table-level
-- grant exists, so the table grant is removed first.)
revoke insert, update, delete, truncate on public.qr_codes from anon, authenticated;
revoke select on public.qr_codes from anon;
grant select, delete on public.qr_codes to authenticated;
grant update (title, description, target_url, config, bio_data, expires_at, qr_image_url, file_url, file_type,
              scan_limit, is_active, tz, routing_rules)
  on public.qr_codes to authenticated;

-- ---------------------------------------------------------------- service-role only
revoke all on public.qr_secrets from anon, authenticated;
revoke all on public.scan_logs from anon, authenticated;
grant all on public.qr_secrets to service_role;
grant all on public.scan_logs to service_role;
grant all on public.qr_codes to service_role;
grant all on public.profiles to service_role;
