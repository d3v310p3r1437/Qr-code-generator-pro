-- 0017 Email reminders before a plan's access ends (7 days and 1 day before).
--   * billing_reminders remembers which reminder went out for which end date, so a reminder is
--     sent once per end date; paying (a new end date) starts the reminders again.
--   * billing_reminders_claim() picks the accounts due a reminder, records them and returns them
--     with their email and language. The daily maintenance job sends the mails and calls
--     billing_reminder_release() for any that could not be sent, so the next run tries again.
--   * Only trial and paid periods are reminded (not Үнэгүй, not admins, not suspended, revoked or
--     open-ended accounts).
-- Idempotent. The server skips reminders until this has run.

create table if not exists public.billing_reminders (
  user_id uuid not null references public.profiles(id) on delete cascade,
  deadline timestamptz not null,
  kind text not null check (kind in ('7d', '1d')),
  sent_at timestamptz not null default now(),
  primary key (user_id, deadline, kind)
);
alter table public.billing_reminders enable row level security;
revoke all on public.billing_reminders from anon, authenticated;

create or replace function public.billing_reminders_claim(p_limit integer default 30)
returns table (user_id uuid, deadline timestamptz, kind text, plan_code text, on_trial boolean, email text, lang text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  with cand as (
    select p.id as uid,
           coalesce(p.plan_until, p.expires_at) as dl,
           coalesce(p.plan_code, s.plan_code) as pc,
           (s.trial_ends_at is not null and s.trial_ends_at = coalesce(p.plan_until, p.expires_at)
             and coalesce(s.paid_until, '-infinity') < s.trial_ends_at) as tr,
           u.email::text as em,
           coalesce(u.raw_user_meta_data ->> 'lang', 'mn') as lg
      from public.profiles p
      join public.subscriptions s on s.user_id = p.id
      join auth.users u on u.id = p.id
     where coalesce(p.role, 'user') <> 'admin'
       and not s.suspended and not s.revoked and not s.unlimited
       and coalesce(p.plan_code, s.plan_code) <> 'free'
       and u.email is not null
       and coalesce(p.plan_until, p.expires_at) > now()
       and coalesce(p.plan_until, p.expires_at) <= now() + interval '7 days'
  ), due as (
    select c.*, case when c.dl <= now() + interval '36 hours' then '1d' else '7d' end as kd
      from cand c
     where not exists (
       select 1 from public.billing_reminders r
        where r.user_id = c.uid and r.deadline = c.dl
          and r.kind = case when c.dl <= now() + interval '36 hours' then '1d' else '7d' end
     )
     order by c.dl
     limit greatest(1, least(coalesce(p_limit, 30), 100))
  ), ins as (
    insert into public.billing_reminders as r (user_id, deadline, kind)
    select d.uid, d.dl, d.kd from due d
    on conflict do nothing
    returning r.user_id, r.deadline, r.kind
  )
  select ins.user_id, ins.deadline, ins.kind, d.pc, d.tr, d.em, d.lg
    from ins join due d on d.uid = ins.user_id and d.dl = ins.deadline;
end;
$$;

create or replace function public.billing_reminder_release(p_user uuid, p_deadline timestamptz, p_kind text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.billing_reminders where user_id = p_user and deadline = p_deadline and kind = p_kind;
$$;

revoke all on function public.billing_reminders_claim(integer) from public, anon, authenticated;
revoke all on function public.billing_reminder_release(uuid, timestamptz, text) from public, anon, authenticated;
grant execute on function public.billing_reminders_claim(integer) to service_role;
grant execute on function public.billing_reminder_release(uuid, timestamptz, text) to service_role;
