-- 0010 Lets optional qr_codes columns be empty.
-- Databases that started from the first version of the app can have
-- `target_url not null`. Only url and static codes have a target_url; file,
-- bio, mini web, vCard, event, app, menu and feedback codes keep it empty, so
-- saving them failed with "null value in column target_url ... violates
-- not-null constraint" (23502). The same is done for every other column that
-- the app may leave empty. Dropping NOT NULL changes no data and is a no-op
-- where the column is already nullable. Idempotent.

alter table public.qr_codes alter column target_url drop not null;
alter table public.qr_codes alter column description drop not null;
alter table public.qr_codes alter column bio_data drop not null;
alter table public.qr_codes alter column expires_at drop not null;
alter table public.qr_codes alter column qr_image_url drop not null;
alter table public.qr_codes alter column file_url drop not null;
alter table public.qr_codes alter column file_type drop not null;
alter table public.qr_codes alter column scan_limit drop not null;
alter table public.qr_codes alter column routing_rules drop not null;
alter table public.qr_codes alter column folder drop not null;
