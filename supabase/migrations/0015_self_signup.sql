-- 0015: self sign-up (email, Google, Facebook) with a free trial.
--   * billing_config.signup_open (off by default) is the switch an admin flips in Админ → Тохиргоо.
--   * A new auth user that the admin screen did not create (app_metadata.qr_admin_created) gets,
--     while sign-up is open, a 14-day Бизнес trial (start_trial, days from billing_config).
--   * While sign-up is closed, such a user gets a profile that is already expired, so an account
--     made outside the app (for example by enabling sign-ups in Supabase by mistake) cannot create
--     codes until an admin gives it a date.
--   * Accounts the admin screen creates are unchanged: the API sets their limits right after.
--   * Role and limits never come from anything the user sends (user_metadata is ignored;
--     app_metadata can only be written with the service role).
-- Idempotent. Safe to run before or after deploying the server that reads signup_open.

alter table public.billing_config add column if not exists signup_open boolean not null default false;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  by_admin boolean := coalesce(new.raw_app_meta_data ->> 'qr_admin_created', '') = 'true';
  open boolean;
begin
  select signup_open into open from public.billing_config where id;
  if by_admin then
    insert into public.profiles (id, email, role, qr_limit, allowed_qr_types, expires_at)
    values (new.id, new.email, 'user', 10, null, null)
    on conflict (id) do nothing;
  elsif coalesce(open, false) then
    insert into public.profiles (id, email, role, qr_limit, allowed_qr_types, expires_at)
    values (new.id, new.email, 'user', 3, null, now())
    on conflict (id) do nothing;
    perform public.start_trial(new.id);
  else
    insert into public.profiles (id, email, role, qr_limit, allowed_qr_types, expires_at)
    values (new.id, new.email, 'user', 3, null, now())
    on conflict (id) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
