-- Tests for 0015_self_signup.sql: who gets a trial, who gets nothing, and that the admin path is unchanged.
begin;

create function pg_temp.near(a timestamptz, b timestamptz) returns boolean language sql as $$
  select abs(extract(epoch from (a - b))) < 5 $$;

do $$
declare
  u uuid;
  p public.profiles;
  s public.subscriptions;
begin
  -- Closed (the default): a stranger's account exists but cannot create codes.
  assert (select signup_open from public.billing_config where id) = false, 'sign-up is closed by default';
  u := gen_random_uuid();
  insert into auth.users (id, email, raw_app_meta_data) values (u, 'stranger@test.mn', '{"provider": "email"}');
  select * into p from public.profiles where id = u;
  assert p.role = 'user' and p.expires_at <= now(), 'closed: profile is expired at once';
  assert not exists (select 1 from public.subscriptions where user_id = u), 'closed: no trial';

  -- Admin-made accounts keep the old defaults whatever the switch says.
  u := gen_random_uuid();
  insert into auth.users (id, email, raw_app_meta_data) values (u, 'staff@test.mn', '{"provider": "email", "qr_admin_created": true}');
  select * into p from public.profiles where id = u;
  assert p.qr_limit = 10 and p.expires_at is null, 'admin path unchanged';

  -- Open: email, Google and Facebook sign-ups all get the 14-day Бизнес trial.
  update public.billing_config set signup_open = true, trial_days = 14 where id;
  u := gen_random_uuid();
  insert into auth.users (id, email, raw_app_meta_data) values (u, 'google@test.mn', '{"provider": "google", "providers": ["google"]}');
  select * into s from public.subscriptions where user_id = u;
  assert s.plan_code = 'business' and pg_temp.near(s.trial_ends_at, now() + interval '14 days'), 'open: 14-day Бизнес trial';
  select * into p from public.profiles where id = u;
  assert p.qr_limit = 300 and pg_temp.near(p.expires_at, now() + interval '28 days'), 'open: editing until the Free window after the trial';
  assert exists (select 1 from public.billing_events where user_id = u and type = 'trial'), 'trial is logged';

  -- Trial length comes from the admin setting.
  update public.billing_config set trial_days = 7 where id;
  u := gen_random_uuid();
  insert into auth.users (id, email, raw_app_meta_data) values (u, 'fb@test.mn', '{"provider": "facebook"}');
  select * into s from public.subscriptions where user_id = u;
  assert pg_temp.near(s.trial_ends_at, now() + interval '7 days'), 'trial days from billing_config';

  -- Metadata the user controls cannot make them an admin or skip the trial rules.
  u := gen_random_uuid();
  insert into auth.users (id, email, raw_app_meta_data) values (u, 'sneaky@test.mn', '{"provider": "email", "role": "admin"}');
  select * into p from public.profiles where id = u;
  assert p.role = 'user', 'role never comes from metadata';
end $$;

rollback;
\echo 'signup tests passed'
