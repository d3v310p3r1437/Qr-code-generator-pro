-- Tests for 0014_billing.sql. Runs in one transaction and rolls back, so it leaves nothing behind.
-- Run with supabase/tests/run.sh (applies 00_supabase_stubs.sql and every migration first).
begin;

create function pg_temp.mk_user(p_email text, p_role text default 'user') returns uuid language plpgsql as $$
declare u uuid := gen_random_uuid();
begin
  insert into auth.users (id, email, raw_app_meta_data) values (u, p_email, '{"qr_admin_created": true}');
  update public.profiles set role = p_role where id = u;
  return u;
end $$;

-- Runs p_sql and checks that it raises an error whose message contains p_expected.
create function pg_temp.expect_error(p_sql text, p_expected text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'expected error "%" from: %', p_expected, p_sql;
exception when others then
  if position(p_expected in sqlerrm) = 0 then
    raise exception 'expected error "%", got "%" from: %', p_expected, sqlerrm, p_sql;
  end if;
end $$;

create function pg_temp.near(a timestamptz, b timestamptz) returns boolean language sql as $$
  select abs(extract(epoch from (a - b))) < 5 $$;

create temp table ids (name text primary key, id uuid);

do $$
declare
  admin uuid := pg_temp.mk_user('admin@test.mn', 'admin');
  old_dated uuid := pg_temp.mk_user('old-dated@test.mn');
  old_open uuid := pg_temp.mk_user('old-open@test.mn');
  trial uuid := pg_temp.mk_user('trial@test.mn');
  basic uuid := pg_temp.mk_user('basic@test.mn');
  late uuid := pg_temp.mk_user('late@test.mn');
begin
  insert into ids values ('admin', admin), ('old_dated', old_dated), ('old_open', old_open), ('trial', trial), ('basic', basic), ('late', late);
  update public.profiles set qr_limit = 7, expires_at = now() + interval '20 days' where id = old_dated;
  update public.profiles set qr_limit = 25, expires_at = null where id = old_open;
end $$;

-- ---------------------------------------------------------------- accounts from before billing
do $$
declare
  u uuid := (select id from ids where name = 'old_dated');
  s public.subscriptions;
  p public.profiles;
begin
  s := public.ensure_subscription(u);
  assert s.plan_code = 'business', 'grandfathered plan';
  assert s.reference ~ '^QR-[A-HJ-NP-Z2-9]{6}$', 'reference format ' || s.reference;
  assert s.qr_limit_override = 7 and not s.unlimited, 'keeps limit, has an end';
  assert pg_temp.near(s.paid_until, now() + interval '20 days'), 'keeps end date';
  select * into p from public.profiles where id = u;
  assert p.qr_limit = 7 and pg_temp.near(p.expires_at, now() + interval '20 days'), 'profile unchanged';
  assert (public.ensure_subscription(u)).reference = s.reference, 'second call returns the same row';
  assert (select count(*) from public.billing_events where user_id = u and type = 'start') = 1, 'one start event';

  u := (select id from ids where name = 'old_open');
  s := public.ensure_subscription(u);
  assert s.unlimited and s.paid_until is null and s.qr_limit_override = 25, 'no end date stays unlimited';
  select * into p from public.profiles where id = u;
  assert p.expires_at is null and p.qr_limit = 25, 'unlimited profile unchanged';
end $$;

-- ---------------------------------------------------------------- trial
do $$
declare
  u uuid := (select id from ids where name = 'trial');
  s public.subscriptions;
  p public.profiles;
begin
  s := public.start_trial(u);
  assert s.plan_code = 'business' and pg_temp.near(s.trial_ends_at, now() + interval '14 days'), 'trial 14 days of business';
  select * into p from public.profiles where id = u;
  -- Since 0016 editing runs on through the Free window after the trial.
  assert p.qr_limit = 300 and pg_temp.near(p.expires_at, s.free_until) and pg_temp.near(s.free_until, s.trial_ends_at + interval '14 days'), 'profile follows the trial';
  assert (public.start_trial(u)).trial_ends_at = s.trial_ends_at, 'trial only once';
  assert (select count(*) from public.billing_events where user_id = u and type = 'trial') = 1, 'one trial event';
end $$;

-- ---------------------------------------------------------------- prices
do $$
declare u uuid := (select id from ids where name = 'trial');
begin
  assert public.billing_quote(u, 'renew', 'basic', 1) = 9900, 'basic 1 month';
  assert public.billing_quote(u, 'renew', 'basic', 3) = 29700, 'basic 3 months';
  assert public.billing_quote(u, 'renew', 'business', 12) = 299000, '12 months cost 10';
  perform pg_temp.expect_error(format('select public.billing_quote(%L, ''renew'', ''basic'', 2)', u), 'invalid_months');
  perform pg_temp.expect_error(format('select public.billing_quote(%L, ''renew'', ''free'', 1)', u), 'invalid_plan');
  perform pg_temp.expect_error(format('select public.billing_quote(%L, ''renew'', ''gold'', 1)', u), 'invalid_plan');
  perform pg_temp.expect_error(format('select public.billing_quote(%L, ''refund'', ''basic'', 1)', u), 'invalid_kind');
  -- A trial has no paid days to upgrade.
  perform pg_temp.expect_error(format('select public.billing_quote(%L, ''upgrade'', ''business'', null)', u), 'not_upgradable');
  update public.subscriptions set custom_price_mnt = 5000 where user_id = u;
  assert public.billing_quote(u, 'renew', 'business', 3) = 15000, 'custom price for own plan';
  assert public.billing_quote(u, 'renew', 'basic', 1) = 9900, 'custom price not used for another plan';
  update public.subscriptions set custom_price_mnt = null where user_id = u;
end $$;

-- ---------------------------------------------------------------- claim, cancel, approve (renew during a trial)
do $$
declare
  u uuid := (select id from ids where name = 'trial');
  admin uuid := (select id from ids where name = 'admin');
  trial_end timestamptz := (select trial_ends_at from public.subscriptions where user_id = u);
  c public.payment_claims;
  s public.subscriptions;
  p public.profiles;
begin
  c := public.create_payment_claim(u, 'renew', 'basic', 3);
  assert c.amount_mnt = 29700 and c.status = 'pending' and c.months = 3, 'claim amount from the server';
  assert c.reference = (select reference from public.subscriptions where user_id = u), 'claim carries the reference';
  perform pg_temp.expect_error(format('select public.create_payment_claim(%L, ''renew'', ''basic'', 1)', u), 'claim_open');
  assert public.cancel_payment_claim(u), 'cancel open claim';
  assert not public.cancel_payment_claim(u), 'nothing left to cancel';

  c := public.create_payment_claim(u, 'renew', 'basic', 1);
  perform pg_temp.expect_error(format('select public.approve_payment_claim(%L, %L)', c.id, u), 'forbidden');
  s := public.approve_payment_claim(c.id, admin, 9900, null, 'хуулга шалгав');
  assert s.plan_code = 'basic', 'plan from the claim';
  assert s.paid_until = trial_end + interval '1 month', 'paid month starts after the trial';
  select * into p from public.profiles where id = u;
  assert p.qr_limit = 30 and p.expires_at = s.paid_until, 'profile follows the payment';
  select * into c from public.payment_claims where id = c.id;
  assert c.status = 'approved' and c.paid_mnt = 9900 and c.decided_by = admin, 'claim closed';
  assert (select amount_mnt from public.billing_events where claim_id = c.id and type = 'approve') = 9900, 'revenue event';
  perform pg_temp.expect_error(format('select public.approve_payment_claim(%L, %L)', c.id, admin), 'claim_not_open');
end $$;

-- ---------------------------------------------------------------- early and late renewal
do $$
declare
  admin uuid := (select id from ids where name = 'admin');
  u uuid := (select id from ids where name = 'late');
  c public.payment_claims;
  s public.subscriptions;
begin
  -- Paid end and bonus both in the future: the new month starts after the later one.
  perform public.ensure_subscription(u);
  update public.subscriptions set unlimited = false, qr_limit_override = null, paid_until = now() + interval '5 days', bonus_until = now() + interval '9 days' where user_id = u;
  c := public.create_payment_claim(u, 'renew', 'business', 1);
  s := public.approve_payment_claim(c.id, admin);
  assert pg_temp.near(s.paid_until, now() + interval '9 days' + interval '1 month'), 'early payment keeps every day';
  assert (select paid_mnt from public.payment_claims where id = c.id) = 29900, 'paid amount defaults to the claim';

  -- Expired long ago: the month starts today.
  update public.subscriptions set paid_until = now() - interval '40 days', bonus_until = null where user_id = u;
  c := public.create_payment_claim(u, 'renew', 'business', 1);
  s := public.approve_payment_claim(c.id, admin, 29900, 2, 'хоёр сарын мөнгө орсон');
  assert pg_temp.near(s.paid_until, now() + interval '2 months'), 'admin may change months; starts today';
  assert (select months from public.payment_claims where id = c.id) = 2, 'claim records the months approved';
end $$;

-- ---------------------------------------------------------------- upgrade
do $$
declare
  admin uuid := (select id from ids where name = 'admin');
  u uuid := (select id from ids where name = 'basic');
  c public.payment_claims;
  s public.subscriptions;
  until_before timestamptz;
begin
  perform public.ensure_subscription(u);
  update public.subscriptions set plan_code = 'basic', unlimited = false, qr_limit_override = null, paid_until = now() + interval '15 days' where user_id = u;
  assert public.billing_quote(u, 'upgrade', 'business', null) = 10000, '(29,900 - 9,900) × 15/30';
  perform pg_temp.expect_error(format('select public.billing_quote(%L, ''upgrade'', ''basic'', null)', u), 'not_upgradable');
  until_before := (select paid_until from public.subscriptions where user_id = u);
  c := public.create_payment_claim(u, 'upgrade', 'business', 6);
  assert c.months = 0 and c.amount_mnt = 10000, 'upgrade claim has no months';
  s := public.approve_payment_claim(c.id, admin);
  assert s.plan_code = 'business' and s.paid_until = until_before, 'plan changes, end date stays';
  assert (select qr_limit from public.profiles where id = u) = 300, 'new limit';
end $$;

-- ---------------------------------------------------------------- reject
do $$
declare
  admin uuid := (select id from ids where name = 'admin');
  u uuid := (select id from ids where name = 'old_dated');
  before public.subscriptions;
  c public.payment_claims;
begin
  select * into before from public.subscriptions where user_id = u;
  c := public.create_payment_claim(u, 'renew', 'business', 1);
  c := public.reject_payment_claim(c.id, admin, 'гүйлгээ олдсонгүй');
  assert c.status = 'rejected' and c.decision_note = 'гүйлгээ олдсонгүй', 'rejected with a reason';
  assert (select paid_until from public.subscriptions where user_id = u) = before.paid_until, 'nothing extended';
  assert (select count(*) from public.billing_events where claim_id = c.id and type = 'reject') = 1, 'reject event';
  -- A new claim is possible after a rejection.
  c := public.create_payment_claim(u, 'renew', 'business', 1);
  -- Paying clears the limit kept from before billing.
  perform public.approve_payment_claim(c.id, admin);
  assert (select qr_limit_override from public.subscriptions where user_id = u) is null, 'override cleared';
  assert (select qr_limit from public.profiles where id = u) = 300, 'plan limit after paying';
end $$;

-- ---------------------------------------------------------------- bonus, suspend, revoke
do $$
declare
  admin uuid := (select id from ids where name = 'admin');
  u uuid := (select id from ids where name = 'late');
  s public.subscriptions;
  p public.profiles;
begin
  update public.subscriptions set paid_until = now() - interval '3 days', bonus_until = null where user_id = u;
  s := public.grant_bonus(u, admin, 7, null);
  assert pg_temp.near(s.bonus_until, now() + interval '7 days'), 'bonus from today when expired';
  assert pg_temp.near((select expires_at from public.profiles where id = u), now() + interval '7 days'), 'profile follows the bonus';
  assert (select amount_mnt from public.billing_events where user_id = u and type = 'bonus') is null, 'bonus is not revenue';
  perform pg_temp.expect_error(format('select public.grant_bonus(%L, %L, 0)', u, admin), 'invalid_days');
  perform pg_temp.expect_error(format('select public.grant_bonus(%L, %L, 3)', u, u), 'forbidden');

  s := public.set_subscription_block(u, admin, 'suspend', 'шалгаж байна');
  select * into p from public.profiles where id = u;
  assert p.expires_at <= now(), 'suspended: creating and editing stop';
  perform pg_temp.expect_error(format('select public.create_payment_claim(%L, ''renew'', ''basic'', 1)', u), 'account_blocked');
  s := public.set_subscription_block(u, admin, 'resume', null);
  assert pg_temp.near((select expires_at from public.profiles where id = u), now() + interval '7 days'), 'resume restores the end date';
  s := public.set_subscription_block(u, admin, 'revoke', null);
  assert s.revoked, 'revoked';
  perform pg_temp.expect_error(format('select public.create_payment_claim(%L, ''renew'', ''basic'', 1)', u), 'account_blocked');
  perform pg_temp.expect_error(format('select public.set_subscription_block(%L, %L, ''delete'')', u, admin), 'invalid_action');
  perform public.set_subscription_block(u, admin, 'restore', null);

  -- The unlimited account from before billing cannot get a bonus on top of "no end".
  perform pg_temp.expect_error(format('select public.grant_bonus(%L, %L, 7)', (select id from ids where name = 'old_open'), admin), 'unlimited_account');
end $$;

-- ---------------------------------------------------------------- quota counts dynamic codes only
do $$
declare u uuid := (select id from ids where name = 'old_open');
begin
  update public.profiles set qr_limit = 1 where id = u;
  insert into public.qr_codes (user_id, title, type) values (u, 'wifi', 'wifi'), (u, 'text', 'text'), (u, 'link', 'url');
  perform pg_temp.expect_error(format('select public._check_qr_quota(%L, ''url'', 1)', u), 'quota_exceeded');
  perform public._check_qr_quota(u, 'text', 5);
  delete from public.qr_codes where user_id = u and type = 'url';
  perform public._check_qr_quota(u, 'url', 1);
  update public.profiles set expires_at = now() - interval '1 day' where id = u;
  perform pg_temp.expect_error(format('select public._check_qr_quota(%L, ''text'', 1)', u), 'account_expired');
end $$;

-- ---------------------------------------------------------------- the existing admin screen keeps billing in step
do $$
declare
  a uuid := (select id from ids where name = 'admin');
  u uuid := (select id from ids where name = 'late');
  s public.subscriptions;
  p public.profiles;
  c public.payment_claims;
begin
  -- Admin moves the end date to +100 days and the limit to 77.
  s := public.admin_set_access(u, a, true, now() + interval '100 days', 77, 'phone call');
  assert not s.unlimited and s.trial_ends_at is null and s.bonus_until is null, 'manual date replaces trial and bonus';
  select * into p from public.profiles where id = u;
  assert pg_temp.near(p.expires_at, now() + interval '100 days') and p.qr_limit = 77, 'profile follows the admin';
  assert exists (select 1 from public.billing_events where user_id = u and type = 'manual' and actor_id = a and amount_mnt is null), 'manual change is logged without money';
  -- A renewal now extends from the admin's date.
  c := public.create_payment_claim(u, 'renew', 'basic', 1);
  s := public.approve_payment_claim(c.id, a);
  assert pg_temp.near(s.paid_until, now() + interval '100 days' + interval '1 month'), 'renewal extends from the admin date';
  -- Limit only: the end date stays.
  s := public.admin_set_access(u, a, false, null, 12);
  select * into p from public.profiles where id = u;
  assert pg_temp.near(p.expires_at, now() + interval '100 days' + interval '1 month') and p.qr_limit = 12, 'limit only keeps the date';
  -- No end date.
  s := public.admin_set_access(u, a, true, null);
  assert s.unlimited, 'no end date makes it unlimited';
  select * into p from public.profiles where id = u;
  assert p.expires_at is null, 'profile has no end date';
  -- Only an admin may do it.
  perform pg_temp.expect_error(format('select public.admin_set_access(%L, %L, true, null)', u, u), 'forbidden');
end $$;

-- ---------------------------------------------------------------- what a browser may do
-- Same helper in public (rolled back with the rest), because the browser role cannot use pg_temp.
create function public.__test_expect_error(p_sql text, p_expected text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'expected error "%" from: %', p_expected, p_sql;
exception when others then
  if position(p_expected in sqlerrm) = 0 then
    raise exception 'expected error "%", got "%" from: %', p_expected, sqlerrm, p_sql;
  end if;
end $$;
do $$
declare u uuid := (select id from ids where name = 'basic');
begin
  perform set_config('request.jwt.claim.sub', u::text, true);
end $$;
set local role authenticated;
do $$
declare n integer;
begin
  select count(*) into n from public.subscriptions;
  assert n = 1, 'sees only its own subscription, saw ' || n;
  select count(*) into n from public.payment_claims;
  assert n = 1, 'sees only its own claims, saw ' || n;
  select count(*) into n from public.plans;
  assert n = 3, 'sees the active plans';
end $$;
do $$ begin
  perform public.__test_expect_error('select count(*) from public.billing_events', 'permission denied');
  perform public.__test_expect_error('select count(*) from public.billing_config', 'permission denied');
  perform public.__test_expect_error('update public.subscriptions set paid_until = now() + interval ''10 years''', 'permission denied');
  perform public.__test_expect_error('insert into public.payment_claims (user_id, kind, plan_code, months, amount_mnt, reference) values (auth.uid(), ''renew'', ''basic'', 1, 1, ''QR-AAAAAA'')', 'permission denied');
  perform public.__test_expect_error(format('select public.approve_payment_claim(%L, auth.uid())', gen_random_uuid()), 'permission denied');
  perform public.__test_expect_error('select public.grant_bonus(auth.uid(), auth.uid(), 30)', 'permission denied');
end $$;
reset role;

rollback;
\echo 'billing tests passed'
