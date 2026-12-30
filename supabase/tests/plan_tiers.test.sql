-- Tests for 0016_plan_tiers.sql: trial → Free → editing stops, paid periods, and accounts from before.
begin;

create function pg_temp.near(a timestamptz, b timestamptz) returns boolean language sql as $$
  select abs(extract(epoch from (a - b))) < 5 $$;

do $$
declare
  u uuid;
  legacy uuid;
  adm uuid;
  p public.profiles;
  s public.subscriptions;
  c public.payment_claims;
  n integer;
begin
  update public.billing_config set signup_open = true, trial_days = 14, free_days = 14 where id;

  -- A new account: 14 days of Бизнес, editing allowed until the Free window after it ends.
  u := gen_random_uuid();
  insert into auth.users (id, email, raw_app_meta_data) values (u, 'new@test.mn', '{"provider": "email"}');
  select * into s from public.subscriptions where user_id = u;
  assert pg_temp.near(s.free_until, now() + interval '28 days'), 'Free window starts when the trial ends';
  select * into p from public.profiles where id = u;
  assert p.plan_code = 'business' and p.qr_limit = 300, 'trial: Бизнес';
  assert pg_temp.near(p.plan_until, now() + interval '14 days'), 'trial: plan changes when the trial ends';
  assert pg_temp.near(p.expires_at, now() + interval '28 days'), 'trial: editing until the Free window ends';

  -- The trial ends: the next refresh moves the account to Үнэгүй, still able to edit.
  update public.subscriptions set trial_ends_at = now() - interval '1 day', free_until = now() + interval '13 days' where user_id = u;
  update public.profiles set plan_until = now() - interval '1 day' where id = u;
  perform public.billing_refresh(u);
  select * into p from public.profiles where id = u;
  assert p.plan_code = 'free' and p.qr_limit = 3, 'after the trial: Үнэгүй, 3 codes';
  assert p.plan_until is null and pg_temp.near(p.expires_at, now() + interval '13 days'), 'Free: editing for the rest of the window';

  -- A refresh with nothing due changes nothing.
  update public.profiles set qr_limit = 99 where id = u;
  perform public.billing_refresh(u);
  assert (select qr_limit from public.profiles where id = u) = 99, 'refresh is a no-op when nothing is due';
  perform public._billing_sync_profile(u);

  -- The Free window ends: editing stops, the plan stays Үнэгүй.
  update public.subscriptions set free_until = now() - interval '1 hour' where user_id = u;
  perform public._billing_sync_profile(u);
  select * into p from public.profiles where id = u;
  assert p.plan_code = 'free' and p.expires_at <= now(), 'Free window over: editing stops';

  -- Paying brings the paid plan back with its own limit and end date.
  adm := gen_random_uuid();
  insert into auth.users (id, email, raw_app_meta_data) values (adm, 'boss@test.mn', '{"qr_admin_created": true}');
  update public.profiles set role = 'admin' where id = adm;
  c := public.create_payment_claim(u, 'renew', 'basic', 1);
  s := public.approve_payment_claim(c.id, adm);
  select * into p from public.profiles where id = u;
  assert p.plan_code = 'basic' and p.qr_limit = 30, 'paid: Энгийн';
  assert pg_temp.near(p.expires_at, s.paid_until) and pg_temp.near(p.plan_until, s.paid_until), 'paid: until the paid date';

  -- The paid period ends after the Free window was used: Үнэгүй, editing stopped.
  update public.subscriptions set paid_until = now() - interval '1 minute' where user_id = u;
  update public.profiles set plan_until = now() - interval '1 minute' where id = u;
  n := public.billing_refresh_due();
  assert n >= 1, 'the daily job refreshes due accounts';
  select * into p from public.profiles where id = u;
  assert p.plan_code = 'free' and p.qr_limit = 3 and p.expires_at <= now(), 'paid period over: Үнэгүй, editing stopped';

  -- The quota check refreshes first, so an ended period is seen at once.
  update public.subscriptions set paid_until = now() + interval '1 month', free_until = now() - interval '1 day' where user_id = u;
  perform public._billing_sync_profile(u);
  -- Time passes: the paid date (and so plan_until) is now behind us.
  update public.subscriptions set paid_until = now() - interval '1 second' where user_id = u;
  update public.profiles set plan_until = now() - interval '1 second' where id = u;
  begin
    perform public._check_qr_quota(u, 'url', 1);
    assert false, 'quota check should refuse after the period ended';
  exception when others then
    assert sqlerrm like '%account_expired%', 'refused as account_expired, got ' || sqlerrm;
  end;

  -- An account from before plan tiers keeps Бизнес and its limit when its date passes.
  legacy := gen_random_uuid();
  insert into auth.users (id, email, raw_app_meta_data) values (legacy, 'old@test.mn', '{"qr_admin_created": true}');
  update public.profiles set expires_at = now() + interval '3 days', qr_limit = 25 where id = legacy;
  perform public.ensure_subscription(legacy);
  perform public._billing_sync_profile(legacy);
  select * into p from public.profiles where id = legacy;
  assert p.plan_code = 'business' and p.qr_limit = 25, 'legacy: Бизнес with its own limit';
  update public.subscriptions set paid_until = now() - interval '1 day' where user_id = legacy;
  perform public._billing_sync_profile(legacy);
  select * into p from public.profiles where id = legacy;
  assert p.plan_code = 'business' and p.qr_limit = 25 and p.expires_at <= now(), 'legacy: keeps its plan, editing stops';

  -- No trial (trial_days 0): straight to Үнэгүй with the Free window.
  update public.billing_config set trial_days = 0 where id;
  u := gen_random_uuid();
  insert into auth.users (id, email, raw_app_meta_data) values (u, 'notrial@test.mn', '{"provider": "email"}');
  select * into p from public.profiles where id = u;
  assert p.plan_code = 'free' and p.qr_limit = 3 and pg_temp.near(p.expires_at, now() + interval '14 days'), 'no trial: Үнэгүй for 14 days';
end $$;

rollback;
\echo 'plan tier tests passed'
