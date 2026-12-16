-- 0006 Run AFTER the new server is deployed. Removes legacy fields from qr_codes.config:
-- password (now in qr_secrets), analytics (scan_logs is the source), scanLimit and
-- routingRules (now columns). Re-copies anything 0002 could have missed meanwhile.
-- Idempotent.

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

update public.qr_codes
set config = config - 'password' - 'analytics' - 'scanLimit' - 'routingRules'
where config ?| array['password', 'analytics', 'scanLimit', 'routingRules'];
