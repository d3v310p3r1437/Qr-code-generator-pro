-- 0014 Billing core: plans, subscriptions, payment claims ("Төлсөн" → admin approves), history.
--   * Payment is a bank transfer. The user picks a plan and months, transfers the amount with their
--     own reference code (QR-XXXXXX) and presses «Төлсөн». An admin checks the bank statement and
--     approves (the access is extended) or rejects. No bank API, no card data.
--   * Plans: Үнэгүй 0₮ (3 dynamic codes, no end), Энгийн 9,900₮/month (30), Бизнес 29,900₮/month (300).
--     12 months cost 10. Static codes (text, phone, wifi, phone_bulk) are not counted any more.
--   * Trial: 14 days of Бизнес (start_trial, used once self sign-up exists).
--   * Extension: max(now, trial end, paid end, bonus end) + N months: paying early loses no days.
--   * Upgrade mid-period: the price difference for the remaining paid days; the end date stays.
--   * When access ends, creating and editing codes stop (account_expired, as before); printed
--     codes keep scanning.
--   * Accounts that exist today keep their end date and code limit (Бизнес, "grandfathered").
--     Their limit becomes the plan's limit once they pay.
--   * The result is written to profiles.expires_at and profiles.qr_limit, which the existing quota
--     check and the API already enforce, so nothing else in the server changes.
--   * All writes go through the functions below (service role only). Browsers may read their own
--     subscription and claims; billing_events and billing_config are API-only.
-- Idempotent. Run it BEFORE deploying the server that has the /api/billing routes; the current
-- server keeps working with it (only the quota count changes: static codes no longer count).

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------- tables
create table if not exists public.plans (
  code text primary key check (code ~ '^[a-z][a-z0-9_]{1,30}$'),
  name text not null check (length(name) between 1 and 60),
  price_mnt integer not null check (price_mnt >= 0),
  dynamic_limit integer not null check (dynamic_limit >= 0),
  rank integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.plans (code, name, price_mnt, dynamic_limit, rank) values
  ('free', 'Үнэгүй', 0, 3, 0),
  ('basic', 'Энгийн', 9900, 30, 1),
  ('business', 'Бизнес', 29900, 300, 2)
on conflict (code) do nothing;

create table if not exists public.billing_config (
  id boolean primary key default true check (id),
  bank_name text check (length(bank_name) <= 100),
  account_number text check (length(account_number) <= 40),
  account_holder text check (length(account_holder) <= 100),
  bank_qr_path text check (length(bank_qr_path) <= 300),
  support_phone text check (length(support_phone) <= 30),
  trial_days integer not null default 14 check (trial_days between 0 and 90),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
insert into public.billing_config (id) values (true) on conflict (id) do nothing;

create table if not exists public.subscriptions (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  plan_code text not null references public.plans(code),
  trial_ends_at timestamptz,
  paid_until timestamptz,
  bonus_until timestamptz,
  -- Accounts made before billing with no end date keep having none.
  unlimited boolean not null default false,
  -- Code limit kept from before billing; cleared when the account pays.
  qr_limit_override integer check (qr_limit_override >= 0),
  -- Monthly price for this account's own plan, when it differs from the list price.
  custom_price_mnt integer check (custom_price_mnt >= 0),
  reference text not null unique check (reference ~ '^QR-[A-HJ-NP-Z2-9]{6}$'),
  suspended boolean not null default false,
  revoked boolean not null default false,
  note text check (length(note) <= 2000),
  last_paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.payment_claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('renew', 'upgrade')),
  plan_code text not null references public.plans(code),
  months integer not null check (months between 0 and 24),
  amount_mnt integer not null check (amount_mnt >= 0),
  reference text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  paid_mnt integer check (paid_mnt >= 0),
  decision_note text check (length(decision_note) <= 1000),
  decided_by uuid,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
-- One open claim per account: a second «Төлсөн» is refused, not duplicated.
create unique index if not exists payment_claims_one_open on public.payment_claims (user_id) where status = 'pending';
create index if not exists payment_claims_status_created on public.payment_claims (status, created_at);

-- Who did what and when. amount_mnt is set only for money actually received (approve).
create table if not exists public.billing_events (
  id bigint generated always as identity primary key,
  user_id uuid references public.profiles(id) on delete set null,
  type text not null check (type in ('start', 'trial', 'claim', 'cancel', 'approve', 'reject', 'bonus', 'suspend', 'resume', 'revoke', 'restore', 'manual')),
  plan_code text,
  months integer,
  amount_mnt integer,
  access_until timestamptz,
  claim_id uuid,
  actor_id uuid,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists billing_events_user_created on public.billing_events (user_id, created_at desc);
create index if not exists billing_events_type_created on public.billing_events (type, created_at);

-- ---------------------------------------------------------------- row level security
alter table public.plans enable row level security;
alter table public.billing_config enable row level security;
alter table public.subscriptions enable row level security;
alter table public.payment_claims enable row level security;
alter table public.billing_events enable row level security;

revoke all on table public.plans, public.billing_config, public.subscriptions, public.payment_claims, public.billing_events from anon, authenticated;
grant select, insert, update, delete on table public.plans, public.billing_config, public.subscriptions, public.payment_claims, public.billing_events to service_role;

drop policy if exists plans_select_active on public.plans;
create policy plans_select_active on public.plans for select to authenticated using (active);
grant select on public.plans to authenticated;

drop policy if exists subscriptions_select_own on public.subscriptions;
create policy subscriptions_select_own on public.subscriptions for select to authenticated using (user_id = (select auth.uid()));
grant select on public.subscriptions to authenticated;

drop policy if exists payment_claims_select_own on public.payment_claims;
create policy payment_claims_select_own on public.payment_claims for select to authenticated using (user_id = (select auth.uid()));
grant select on public.payment_claims to authenticated;

-- ---------------------------------------------------------------- helpers (private)
-- End of access: the latest of trial, paid and bonus. 'infinity' for unlimited, null when none.
create or replace function public._billing_access_until(s public.subscriptions)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select case when s.unlimited then 'infinity'::timestamptz else greatest(s.trial_ends_at, s.paid_until, s.bonus_until) end;
$$;

create or replace function public._billing_new_reference()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  ref text;
  i integer;
begin
  for attempt in 1..20 loop
    ref := 'QR-';
    for i in 1..6 loop
      ref := ref || substr(alphabet, 1 + floor(random() * length(alphabet))::integer, 1);
    end loop;
    if not exists (select 1 from public.subscriptions where reference = ref) then
      return ref;
    end if;
  end loop;
  raise exception 'reference_exhausted' using errcode = 'P0001';
end;
$$;

-- Writes the subscription's result to the columns the quota check and API already read.
create or replace function public._billing_sync_profile(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.subscriptions;
  pl public.plans;
  v_until timestamptz;
begin
  select * into s from public.subscriptions where user_id = p_user;
  if not found then return; end if;
  if exists (select 1 from public.profiles where id = p_user and role = 'admin') then return; end if;
  select * into pl from public.plans where code = s.plan_code;

  if s.unlimited or s.plan_code = 'free' then
    v_until := null;
  else
    v_until := coalesce(public._billing_access_until(s), now());
  end if;
  if s.suspended or s.revoked then
    v_until := least(coalesce(v_until, now()), now());
  end if;

  update public.profiles
     set expires_at = v_until,
         qr_limit = coalesce(s.qr_limit_override, pl.dynamic_limit)
   where id = p_user;
end;
$$;

create or replace function public._billing_require_admin(p_admin uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_admin is null or not exists (select 1 from public.profiles where id = p_admin and role = 'admin') then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;
end;
$$;

-- ---------------------------------------------------------------- subscription for an account
-- Returns the account's subscription, creating it on first use. An account made before billing
-- (or by an admin, until self sign-up exists) keeps its current end date and code limit on Бизнес.
create or replace function public.ensure_subscription(p_user uuid)
returns public.subscriptions
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.subscriptions;
  prof public.profiles;
begin
  select * into s from public.subscriptions where user_id = p_user;
  if found then return s; end if;
  select * into prof from public.profiles where id = p_user for update;
  if not found then
    raise exception 'no_profile' using errcode = 'P0001';
  end if;
  insert into public.subscriptions (user_id, plan_code, paid_until, unlimited, qr_limit_override, reference)
  values (p_user, 'business', prof.expires_at, prof.expires_at is null, prof.qr_limit, public._billing_new_reference())
  on conflict (user_id) do nothing
  returning * into s;
  if s.user_id is null then
    select * into s from public.subscriptions where user_id = p_user;
    return s;
  end if;
  insert into public.billing_events (user_id, type, plan_code, access_until, note)
  values (p_user, 'start', s.plan_code, public._billing_access_until(s), 'kept from before billing');
  return s;
end;
$$;

-- A new self-registered account: trial of Бизнес for billing_config.trial_days. Once per account.
create or replace function public.start_trial(p_user uuid)
returns public.subscriptions
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.subscriptions;
  days integer;
begin
  if not exists (select 1 from public.profiles where id = p_user) then
    raise exception 'no_profile' using errcode = 'P0001';
  end if;
  select trial_days into days from public.billing_config where id;
  insert into public.subscriptions (user_id, plan_code, trial_ends_at, reference)
  values (p_user, 'business', now() + make_interval(days => coalesce(days, 14)), public._billing_new_reference())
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

-- ---------------------------------------------------------------- price
-- Amount to transfer. renew: monthly price × months (12 months cost 10). upgrade: the difference
-- of the monthly prices for the remaining paid days (30-day months), rounded up to 100₮.
create or replace function public.billing_quote(p_user uuid, p_kind text, p_plan text, p_months integer)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s public.subscriptions;
  target public.plans;
  cur public.plans;
  monthly integer;
  cur_monthly integer;
  days integer;
begin
  select * into s from public.subscriptions where user_id = p_user;
  if not found then
    raise exception 'no_subscription' using errcode = 'P0001';
  end if;
  select * into target from public.plans where code = p_plan and active;
  if not found or target.price_mnt <= 0 then
    raise exception 'invalid_plan' using errcode = 'P0001';
  end if;
  select * into cur from public.plans where code = s.plan_code;

  if p_kind = 'renew' then
    if p_months is null or p_months not in (1, 3, 6, 12) then
      raise exception 'invalid_months' using errcode = 'P0001';
    end if;
    monthly := case when p_plan = s.plan_code and s.custom_price_mnt is not null then s.custom_price_mnt else target.price_mnt end;
    return monthly * (case when p_months = 12 then 10 else p_months end);
  elsif p_kind = 'upgrade' then
    if target.rank <= coalesce(cur.rank, 0) or s.unlimited or s.paid_until is null or s.paid_until <= now() then
      raise exception 'not_upgradable' using errcode = 'P0001';
    end if;
    cur_monthly := coalesce(s.custom_price_mnt, cur.price_mnt, 0);
    days := ceil(extract(epoch from (s.paid_until - now())) / 86400.0)::integer;
    if target.price_mnt <= cur_monthly then
      raise exception 'not_upgradable' using errcode = 'P0001';
    end if;
    return (ceil((target.price_mnt - cur_monthly) * days / 30.0 / 100.0) * 100)::integer;
  end if;
  raise exception 'invalid_kind' using errcode = 'P0001';
end;
$$;

-- ---------------------------------------------------------------- user: «Төлсөн»
create or replace function public.create_payment_claim(p_user uuid, p_kind text, p_plan text, p_months integer)
returns public.payment_claims
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.subscriptions;
  c public.payment_claims;
  amount integer;
begin
  s := public.ensure_subscription(p_user);
  if s.suspended or s.revoked then
    raise exception 'account_blocked' using errcode = 'P0001';
  end if;
  amount := public.billing_quote(p_user, p_kind, p_plan, p_months);
  begin
    insert into public.payment_claims (user_id, kind, plan_code, months, amount_mnt, reference)
    values (p_user, p_kind, p_plan, case when p_kind = 'renew' then p_months else 0 end, amount, s.reference)
    returning * into c;
  exception when unique_violation then
    raise exception 'claim_open' using errcode = 'P0001';
  end;
  insert into public.billing_events (user_id, type, plan_code, months, claim_id)
  values (p_user, 'claim', p_plan, c.months, c.id);
  return c;
end;
$$;

create or replace function public.cancel_payment_claim(p_user uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.payment_claims;
begin
  update public.payment_claims set status = 'cancelled', decided_at = now(), decided_by = p_user
   where user_id = p_user and status = 'pending'
  returning * into c;
  if not found then return false; end if;
  insert into public.billing_events (user_id, type, plan_code, claim_id, actor_id)
  values (p_user, 'cancel', c.plan_code, c.id, p_user);
  return true;
end;
$$;

-- ---------------------------------------------------------------- admin
-- Approve: extend (renew) or change plan (upgrade), close the claim and write history, in one
-- transaction. p_paid_mnt is what the bank statement shows; p_months may differ from the claim
-- when the amount did. Returns the subscription.
create or replace function public.approve_payment_claim(p_claim uuid, p_admin uuid, p_paid_mnt integer default null, p_months integer default null, p_note text default null)
returns public.subscriptions
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.payment_claims;
  s public.subscriptions;
  m integer;
  base timestamptz;
begin
  perform public._billing_require_admin(p_admin);
  select * into c from public.payment_claims where id = p_claim for update;
  if not found or c.status <> 'pending' then
    raise exception 'claim_not_open' using errcode = 'P0001';
  end if;
  select * into s from public.subscriptions where user_id = c.user_id for update;
  if not found then
    raise exception 'no_subscription' using errcode = 'P0001';
  end if;
  if p_paid_mnt is not null and p_paid_mnt < 0 then
    raise exception 'invalid_amount' using errcode = 'P0001';
  end if;

  if c.kind = 'renew' then
    m := coalesce(p_months, c.months);
    if m < 1 or m > 24 then
      raise exception 'invalid_months' using errcode = 'P0001';
    end if;
    base := greatest(now(), s.trial_ends_at, s.paid_until, s.bonus_until);
    if s.unlimited then base := now(); end if;
    update public.subscriptions
       set plan_code = c.plan_code,
           paid_until = base + make_interval(months => m),
           unlimited = false,
           qr_limit_override = null,
           last_paid_at = now(),
           updated_at = now()
     where user_id = c.user_id
    returning * into s;
  else
    if s.paid_until is null or s.paid_until <= now() then
      raise exception 'not_upgradable' using errcode = 'P0001';
    end if;
    m := 0;
    update public.subscriptions
       set plan_code = c.plan_code,
           custom_price_mnt = null,
           qr_limit_override = null,
           last_paid_at = now(),
           updated_at = now()
     where user_id = c.user_id
    returning * into s;
  end if;

  update public.payment_claims
     set status = 'approved', paid_mnt = coalesce(p_paid_mnt, c.amount_mnt), months = m,
         decision_note = left(p_note, 1000), decided_by = p_admin, decided_at = now()
   where id = c.id;
  insert into public.billing_events (user_id, type, plan_code, months, amount_mnt, access_until, claim_id, actor_id, note)
  values (c.user_id, 'approve', s.plan_code, m, coalesce(p_paid_mnt, c.amount_mnt), public._billing_access_until(s), c.id, p_admin, left(p_note, 1000));
  perform public._billing_sync_profile(c.user_id);
  return s;
end;
$$;

create or replace function public.reject_payment_claim(p_claim uuid, p_admin uuid, p_note text default null)
returns public.payment_claims
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.payment_claims;
begin
  perform public._billing_require_admin(p_admin);
  update public.payment_claims
     set status = 'rejected', decision_note = left(p_note, 1000), decided_by = p_admin, decided_at = now()
   where id = p_claim and status = 'pending'
  returning * into c;
  if not found then
    raise exception 'claim_not_open' using errcode = 'P0001';
  end if;
  insert into public.billing_events (user_id, type, plan_code, claim_id, actor_id, note)
  values (c.user_id, 'reject', c.plan_code, c.id, p_admin, left(p_note, 1000));
  return c;
end;
$$;

-- Free days: not revenue. Added after whatever access the account already has.
create or replace function public.grant_bonus(p_user uuid, p_admin uuid, p_days integer, p_note text default null)
returns public.subscriptions
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.subscriptions;
begin
  perform public._billing_require_admin(p_admin);
  if p_days is null or p_days < 1 or p_days > 366 then
    raise exception 'invalid_days' using errcode = 'P0001';
  end if;
  perform public.ensure_subscription(p_user);
  select * into s from public.subscriptions where user_id = p_user for update;
  if s.unlimited then
    raise exception 'unlimited_account' using errcode = 'P0001';
  end if;
  update public.subscriptions
     set bonus_until = greatest(now(), s.trial_ends_at, s.paid_until, s.bonus_until) + make_interval(days => p_days),
         plan_code = case when s.plan_code = 'free' then 'business' else s.plan_code end,
         updated_at = now()
   where user_id = p_user
  returning * into s;
  insert into public.billing_events (user_id, type, plan_code, access_until, actor_id, note)
  values (p_user, 'bonus', s.plan_code, public._billing_access_until(s), p_admin, left(coalesce(p_note, p_days || ' хоног'), 1000));
  perform public._billing_sync_profile(p_user);
  return s;
end;
$$;

-- suspend: stopped for now, the end date keeps running. revoke: closed for good (not deleted, so
-- no new trial). resume / restore undo them.
create or replace function public.set_subscription_block(p_user uuid, p_admin uuid, p_action text, p_note text default null)
returns public.subscriptions
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.subscriptions;
begin
  perform public._billing_require_admin(p_admin);
  if p_action not in ('suspend', 'resume', 'revoke', 'restore') then
    raise exception 'invalid_action' using errcode = 'P0001';
  end if;
  perform public.ensure_subscription(p_user);
  update public.subscriptions
     set suspended = case p_action when 'suspend' then true when 'resume' then false else suspended end,
         revoked = case p_action when 'revoke' then true when 'restore' then false else revoked end,
         updated_at = now()
   where user_id = p_user
  returning * into s;
  insert into public.billing_events (user_id, type, plan_code, access_until, actor_id, note)
  values (p_user, p_action, s.plan_code, public._billing_access_until(s), p_admin, left(p_note, 1000));
  perform public._billing_sync_profile(p_user);
  return s;
end;
$$;

-- ---------------------------------------------------------------- quota: dynamic codes only
-- Same checks as 0004, but static codes (the data itself, no server) are free and not counted.
-- The existing admin screen edits profiles.expires_at / qr_limit directly. This keeps the
-- subscription in step, so a later payment extends from the admin's date, not an old one.
-- p_set_expiry false leaves the end date alone; p_expires_at null with p_set_expiry true means no end date.
create or replace function public.admin_set_access(p_user uuid, p_admin uuid, p_set_expiry boolean, p_expires_at timestamptz, p_qr_limit integer default null, p_note text default null)
returns public.subscriptions
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.subscriptions;
begin
  perform public._billing_require_admin(p_admin);
  if p_qr_limit is not null and (p_qr_limit < 0 or p_qr_limit > 1000000) then
    raise exception 'invalid_amount' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.profiles where id = p_user and role = 'admin') then
    select * into s from public.subscriptions where user_id = p_user;
    return s;
  end if;
  perform public.ensure_subscription(p_user);
  select * into s from public.subscriptions where user_id = p_user for update;
  if p_set_expiry then
    s.unlimited := p_expires_at is null;
    s.paid_until := p_expires_at;
    s.trial_ends_at := null;
    s.bonus_until := null;
    if s.plan_code = 'free' and p_expires_at is not null then s.plan_code := 'business'; end if;
  end if;
  if p_qr_limit is not null then s.qr_limit_override := p_qr_limit; end if;
  update public.subscriptions
     set unlimited = s.unlimited, paid_until = s.paid_until, trial_ends_at = s.trial_ends_at,
         bonus_until = s.bonus_until, plan_code = s.plan_code, qr_limit_override = s.qr_limit_override,
         updated_at = now()
   where user_id = p_user
  returning * into s;
  insert into public.billing_events (user_id, type, plan_code, access_until, actor_id, note)
  values (p_user, 'manual', s.plan_code, public._billing_access_until(s), p_admin, nullif(left(coalesce(p_note, ''), 500), ''));
  perform public._billing_sync_profile(p_user);
  return s;
end;
$$;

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
    'public._billing_access_until(public.subscriptions)',
    'public._billing_new_reference()',
    'public._billing_sync_profile(uuid)',
    'public._billing_require_admin(uuid)',
    'public.ensure_subscription(uuid)',
    'public.start_trial(uuid)',
    'public.billing_quote(uuid, text, text, integer)',
    'public.create_payment_claim(uuid, text, text, integer)',
    'public.cancel_payment_claim(uuid)',
    'public.approve_payment_claim(uuid, uuid, integer, integer, text)',
    'public.reject_payment_claim(uuid, uuid, text)',
    'public.grant_bonus(uuid, uuid, integer, text)',
    'public.set_subscription_block(uuid, uuid, text, text)',
    'public.admin_set_access(uuid, uuid, boolean, timestamptz, integer, text)',
    'public._check_qr_quota(uuid, text, integer)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- ---------------------------------------------------------------- existing accounts
-- Every account that is not an admin gets its subscription now, keeping today's end date and limit.
do $$
declare r record;
begin
  for r in select p.id from public.profiles p
            where p.role <> 'admin' and not exists (select 1 from public.subscriptions s where s.user_id = p.id)
  loop
    perform public.ensure_subscription(r.id);
  end loop;
end $$;
