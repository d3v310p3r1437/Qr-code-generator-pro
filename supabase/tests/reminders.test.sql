-- Tests for 0017_billing_reminders.sql: who gets a reminder, once per end date and kind.
begin;

do $$
declare
  a uuid := gen_random_uuid();   -- paid, ends in 6 days -> 7d
  b uuid := gen_random_uuid();   -- trial, ends in 20 hours -> 1d
  c uuid := gen_random_uuid();   -- ends in 10 days -> nothing yet
  d uuid := gen_random_uuid();   -- suspended -> nothing
  e uuid := gen_random_uuid();   -- admin -> nothing
  n integer;
  r record;
begin
  update public.billing_config set signup_open = true, trial_days = 14, free_days = 14 where id;
  insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values
    (a, 'a@test.mn', '{"provider":"email"}', '{"lang":"en"}'),
    (b, 'b@test.mn', '{"provider":"email"}', '{}'),
    (c, 'c@test.mn', '{"provider":"email"}', '{}'),
    (d, 'd@test.mn', '{"provider":"email"}', '{}'),
    (e, 'e@test.mn', '{"provider":"email"}', '{}');

  update public.subscriptions set plan_code = 'basic', trial_ends_at = now() - interval '30 days', paid_until = now() + interval '6 days' where user_id = a;
  update public.subscriptions set trial_ends_at = now() + interval '20 hours' where user_id = b;
  update public.subscriptions set paid_until = now() + interval '10 days', trial_ends_at = now() - interval '1 day' where user_id = c;
  update public.subscriptions set paid_until = now() + interval '3 days', suspended = true where user_id = d;
  update public.profiles set role = 'admin' where id = e;
  perform public._billing_sync_profile(x) from unnest(array[a, b, c, d]) as x;
  update public.profiles set expires_at = now() + interval '2 days', plan_until = now() + interval '2 days' where id = e;

  select count(*) into n from public.billing_reminders_claim(30);
  assert n = 2, format('two reminders due, got %s', n);
  select * into r from public.billing_reminders where user_id = a;
  assert r.kind = '7d', 'paid account 6 days out gets the 7-day reminder';
  select * into r from public.billing_reminders where user_id = b;
  assert r.kind = '1d', 'trial ending within a day gets the 1-day reminder';

  for r in select * from public.billing_reminders_claim(30) loop
    raise exception 'nothing should be due twice, got %', r.user_id;
  end loop;

  -- A reminder that could not be sent is released and comes back next time.
  perform public.billing_reminder_release(a, (select deadline from public.billing_reminders where user_id = a), '7d');
  select * into r from public.billing_reminders_claim(30);
  assert r.user_id = a and r.lang = 'en' and r.email = 'a@test.mn' and r.plan_code = 'basic' and not r.on_trial, 'released reminder is claimed again with email and language';

  -- The trial reminder reports itself as a trial, in Mongolian by default.
  delete from public.billing_reminders where user_id = b;
  select * into r from public.billing_reminders_claim(30);
  assert r.user_id = b and r.on_trial and r.lang = 'mn' and r.kind = '1d', 'trial reminder';

  -- Paying gives a new end date, so reminders start again for it.
  update public.subscriptions set paid_until = now() + interval '5 days' where user_id = a;
  perform public._billing_sync_profile(a);
  select count(*) into n from public.billing_reminders_claim(30);
  assert n = 1, 'new end date: a new reminder';
end $$;

rollback;
\echo 'reminder tests passed'
