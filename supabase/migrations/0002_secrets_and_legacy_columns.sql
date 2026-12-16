-- 0002 Password hashes move to qr_secrets; legacy config.scanLimit / config.routingRules move to columns.
-- Idempotent. Does NOT strip config yet (0006 does that once the new server is live),
-- so the old server keeps working until the switch.

create table if not exists public.qr_secrets (
  qr_code_id uuid primary key references public.qr_codes (id) on delete cascade,
  password_hash text not null,
  updated_at timestamptz not null default now()
);

-- bcrypt hashes are copied as they are; anything else (an old plaintext value) is hashed with bcrypt.
insert into public.qr_secrets (qr_code_id, password_hash)
select
  q.id,
  case
    when q.config->>'password' ~ '^\$2[aby]\$\d{2}\$' then q.config->>'password'
    else extensions.crypt(q.config->>'password', extensions.gen_salt('bf', 10))
  end
from public.qr_codes q
where coalesce(q.config->>'password', '') <> ''
on conflict (qr_code_id) do nothing;

update public.qr_codes
set scan_limit = (config->>'scanLimit')::integer
where scan_limit is null
  and config->>'scanLimit' ~ '^[0-9]{1,9}$'
  and (config->>'scanLimit')::integer > 0;

update public.qr_codes
set routing_rules = config->'routingRules'->'rules'
where routing_rules is null
  and jsonb_typeof(config->'routingRules'->'rules') = 'array'
  and jsonb_array_length(config->'routingRules'->'rules') > 0;
