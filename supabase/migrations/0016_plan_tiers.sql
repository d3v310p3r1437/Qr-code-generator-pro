-- 0016 Plan tiers: what each plan may use, and Free after a trial.
--   * Each plan unlocks QR types and features (shared/billing/tiers.ts holds the lists; the API
--     enforces them). This migration only decides WHICH plan an account is on at any moment.
--   * A self-registered account: 14-day Бизнес trial, then Үнэгүй. On Үнэгүй it can create and
--     edit for billing_config.free_days (14) after the trial; then editing stops. Printed codes
--     always keep scanning. A paid plan that ends also falls back to Үнэгүй, with editing stopped
--     once that Free window is over.
--   * Accounts from before this change (no Free window, subscriptions.free_until null) behave as
--     in 0014: when their access ends they keep their plan and only editing stops.
--   * profiles.plan_code is the plan in force now; profiles.plan_until is when it changes next
--     (the end of a trial or paid period). Past that moment the API and the quota check refresh
--     the profile (billing_refresh), and the daily maintenance job refreshes everyone.
-- Idempotent. Run it BEFORE deploying the server that reads profiles.plan_code (the server falls
-- back to the old columns if it is missing, but then no plan limits apply).

alter table public.billing_config add column if not exists free_days integer not null default 14
  check (free_days between 0 and 365);
alter table public.subscriptions add column if not exists free_until timestamptz;
alter table public.profiles add column if not exists plan_code text;
alter table public.profiles add column if not exists plan_until timestamptz;

-- ---------------------------------------------------------------- the plan in force
-- plan_code: the plan whose limits apply now. edit_until: when creating and editing stop (null =
-- never). plan_until: when plan_code changes next (null = not on its own).
create or replace function public._billing_effective(s public.subscriptions)
returns table (plan_code text, edit_until timestamptz, plan_until timestamptz)
language plpgsql
stable
set search_path = ''
as $$
declare
  v_access timestamptz;
begin
  if s.unlimited then
    return query select s.plan_code, null::timestamptz, null::timestamptz;
    return;
  end if;
  v_access := greatest(s.trial_ends_at, s.paid_until, s.bonus_until);
  if s.plan_code <> 'free' and v_access is not null and v_access > now() then
    -- On a trial or paid period: that plan, editing until the later of it and the Free window.
    return query select s.plan_code, greatest(v_access, s.free_until), v_access;
    return;
  end if;
  if s.free_until is null then
    -- From before plan tiers: keeps its plan, editing stops (0014 behaviour).
    return query select s.plan_code, coalesce(v_access, now()), null::timestamptz;
    return;
  end if;
  return query select 'free'::text, s.free_until, null::timestamptz;
end;
$$;

create or replace function public._billing_sync_profile(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.subscriptions;
  e record;
  pl public.plans;
  v_until timestamptz;
begin
  select * into s from public.subscriptions where user_id = p_user;
  if not found then return; end if;
  if exists (select 1 from public.profiles where id = p_user and role = 'admin') then return; end if;
  select * into e from public._billing_effective(s);
  select * into pl from public.plans where code = e.plan_code;
  v_until := e.edit_until;
  if s.suspended or s.revoked then
    v_until := least(coalesce(v_until, now()), now());
  end if;

  update public.profiles
     set expires_at = v_until,
         -- The kept-from-before limit applies only while the account is on its own plan.
         qr_limit = case when e.plan_code = s.plan_code then coalesce(s.qr_limit_override, pl.dynamic_limit) else pl.dynamic_limit end,
         plan_code = e.plan_code,
         plan_until = e.plan_until
   where id = p_user;
end;
$$;

-- Re-reads the plan once its period has ended. Cheap when nothing is due.
create or replace function public.billing_refresh(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.profiles where id = p_user and plan_until is not null and plan_until <= now()) then
    perform public._billing_sync_profile(p_user);
  end if;
end;
$$;

-- For the daily maintenance job: every account whose period has ended.
create or replace function public.billing_refresh_due()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  n integer := 0;
begin
  for r in select id from public.profiles where plan_until is not null and plan_until <= now() limit 5000 loop
    perform public._billing_sync_profile(r.id);
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- ---------------------------------------------------------------- trial, then Free
create or replace function public.start_trial(p_user uuid)
returns public.subscriptions
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.subscriptions;
  cfg public.billing_config;
  v_trial_end timestamptz;
begin
  if not exists (select 1 from public.profiles where id = p_user) then
    raise exception 'no_profile' using errcode = 'P0001';
  end if;
  select * into cfg from public.billing_config where id;
  v_trial_end := now() + make_interval(days => coalesce(cfg.trial_days, 14));
  insert into public.subscriptions (user_id, plan_code, trial_ends_at, free_until, reference)
  values (p_user, 'business', v_trial_end, v_trial_end + make_interval(days => coalesce(cfg.free_days, 14)), public._billing_new_reference())
  on conflict (user_id) do nothing
  returning * into s;
  if s.user_id is null then
    select * into s from public.subscriptions where user_id = p_user;
    return s;
  end if;
  insert into public.billing_events (user_id, type, plan_code, access_until)
  values (p_user, 'trial', s.plan_code, s.trial_ends_at);
  perform public._billing_sync_profile(p_user);
  return s;
end;
$$;

-- ---------------------------------------------------------------- quota: refresh first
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
  perform public.billing_refresh(p_user_id);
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
  if p_quota_type in ('phone', 'text', 'wifi', 'phone_bulk') then
    return;
  end if;
  select count(*) into cnt from public.qr_codes
   where user_id = p_user_id and type not in ('phone', 'text', 'wifi', 'phone_bulk');
  if cnt + p_new > coalesce(prof.qr_limit, 0) then
    raise exception 'quota_exceeded' using errcode = 'P0001';
  end if;
end;
$$;

-- ---------------------------------------------------------------- privileges: service role only
do $$
declare f text;
begin
  foreach f in array array[
    'public._billing_effective(public.subscriptions)',
    'public._billing_sync_profile(uuid)',
    'public.billing_refresh(uuid)',
    'public.billing_refresh_due()',
    'public.start_trial(uuid)',
    'public._check_qr_quota(uuid, text, integer)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- ---------------------------------------------------------------- existing accounts
-- Accounts that started with a trial (self sign-up) get their Free window after it.
update public.subscriptions s
   set free_until = s.trial_ends_at + make_interval(days => coalesce((select free_days from public.billing_config where id), 14))
 where s.trial_ends_at is not null and s.free_until is null;

-- Fill plan_code / plan_until for everyone. Accounts from before keep their plan (Бизнес) and dates.
do $$
declare r record;
begin
  for r in select user_id from public.subscriptions loop
    perform public._billing_sync_profile(r.user_id);
  end loop;
end $$;
