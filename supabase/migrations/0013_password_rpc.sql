-- 0013 Password check for protected QR codes runs in the database (pgcrypto).
--   * Why: on Cloudflare Workers' free plan a request may use only 10 ms of CPU, and one bcrypt
--     check (cost 10) takes about 70 ms in JavaScript. In Postgres it costs the API no CPU.
--   * Existing hashes keep working: they are bcrypt ($2b$ from the old server). pgcrypto reads
--     the $2a$ prefix, which is the same algorithm for passwords under 256 bytes, so the check
--     swaps the prefix. New hashes are $2a$, cost 10, and the old server can read them too.
--   * Both functions are for the API (service role) only.
-- Idempotent. The server falls back to bcrypt in JavaScript while these functions are missing,
-- so it is safe to run this before or after deploying, but run it before moving to Cloudflare.

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create or replace function public.qr_password_hash(p_password text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_password is null or length(p_password) = 0 then
    raise exception 'empty_password' using errcode = 'P0001';
  end if;
  return extensions.crypt(p_password, extensions.gen_salt('bf', 10));
end;
$$;

create or replace function public.qr_password_check(p_password text, p_hash text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  h text;
begin
  if p_password is null or p_hash is null or p_hash !~ '^\$2[aby]\$[0-9]{2}\$[./A-Za-z0-9]{53}$' then
    return false;
  end if;
  h := '$2a$' || substr(p_hash, 5);
  return extensions.crypt(p_password, h) = h;
end;
$$;

revoke all on function public.qr_password_hash(text) from public, anon, authenticated;
revoke all on function public.qr_password_check(text, text) from public, anon, authenticated;
grant execute on function public.qr_password_hash(text) to service_role;
grant execute on function public.qr_password_check(text, text) to service_role;
