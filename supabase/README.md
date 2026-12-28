# Database migrations

Run these in the Supabase SQL editor (or with `supabase db push` / `psql`), in this order.
Every file is idempotent: running it twice changes nothing the second time.
Try them on a staging project or a copy first.

| Order | File | What it does |
| --- | --- | --- |
| 1 | `migrations/0001_baseline.sql` | Creates `profiles`, `qr_codes`, `scan_logs` if missing and adds the new columns: `qr_codes.scan_limit`, `is_active`, `tz`, `routing_rules`; `scan_logs.ip_hash` (and makes `ip_address` text). Adds indexes on `qr_codes(user_id, created_at)` and `scan_logs(qr_code_id, scanned_at)`. |
| 2 | `migrations/0002_secrets_and_legacy_columns.sql` | Creates `qr_secrets` and copies every `config.password` hash into it. Copies `config.scanLimit` → `scan_limit` and `config.routingRules.rules` → `routing_rules`. Does not remove anything yet. |
| 3 | `migrations/0003_rls.sql` | Enables RLS on all four tables and replaces their policies: users read their own profile (admins all) and cannot change role/limits/expiry; users can only read their own QR rows (admins all); every insert, update and delete goes through the API, which validates content, enforces quota and cleans up storage; `qr_secrets` and `scan_logs` are service-role only. Adds `is_admin()` and the `handle_new_user` trigger that creates a profile with safe defaults for each new auth user. |
| 4 | `migrations/0004_rpc.sql` | Adds `create_qr_code`, `create_qr_codes_bulk` (quota + allowed types checked under a profile row lock), `record_scan` (atomic re-check, count and log), `sync_scan_counts` (one UPDATE) and `qr_analytics`. Execute is granted to `service_role` only. Revokes client access to the old `increment_scan_count`, if present. |
| 5 | `migrations/0005_storage.sql` | Makes bucket `qrcodes` public with png/jpeg/webp only (5 MB) and creates private bucket `qrfiles` (30 MB, pdf/images/mp4/mp3/docx/xlsx/pptx/zip). Users may write only under `<their uid>/`; admins everything. Drop any older broad `storage.objects` policies by hand (see the note at the end of the file). |
| — | deploy the new server | Set the env vars from `.env.example` (in production `QR_UNLOCK_SECRET` is required) and deploy. |
| 6 | `migrations/0006_strip_legacy_config.sql` | **After** the new server is live: re-copies anything new, then removes `password`, `analytics`, `scanLimit` and `routingRules` from `qr_codes.config`. Until this runs, the server still reads those legacy fields as a fallback. |
| 7 | `migrations/0007_scan_load.sql` | Before deploying the load-reduction server (the old server keeps working with it): daily `scan_daily` aggregate (backfilled from `scan_logs`), one-call `scan_resolve`, `purge_scan_logs`, per-user file quota (`profiles.file_quota_mb`, default 50 MB) and a 10 MB per-file limit. Set `CRON_SECRET` (16+ chars) in Vercel so the daily cleanup runs. |
| 8 | `migrations/0008_folders_tags.sql` | Adds `qr_codes.folder` and `qr_codes.tags` (folders, tags). |
| 9 | `migrations/0009_feedback.sql` | Adds `feedback_responses` for the feedback QR type (service role only). |
| 10 | `migrations/0010_nullable_columns.sql` | Lets optional `qr_codes` columns be empty (`target_url`, `bio_data`, `file_url`, ...). Needed where the database started from the first app version with `target_url not null`: without it, file, bio, vCard, event, app, menu and feedback codes cannot be saved. |
| 11 | `migrations/0011_image_sequence.sql` | Image sequence type («Ээлжит зураг»): `qr_codes.variant_state`, `scan_logs.variant_id`, and a scan function that picks one picture per counted scan under the row lock. `scan_resolve` returns the picture and no longer counts a 10-second repeat in the count it returns. |
| 12 | `migrations/0012_once_per_device.sql` | One scan per device («Нэг төхөөрөмж нэг удаа»): `qr_codes.once_per_device` (off by default) and `qr_device_scans` (one row per counted code and browser, service role only). With the switch on, a browser that was already counted is sent to `/qr-error?reason=repeat` and is not counted again. The browser is known by a random id in the `qr_did` cookie (path `/r`); only a salted hash is stored. A private window, another browser or cleared cookies count as a new device. Run it before deploying the matching server; the old server keeps working with it. |
| 13 | `migrations/0013_password_rpc.sql` | Passwords of protected codes are hashed and checked in Postgres (pgcrypto, bcrypt cost 10): `qr_password_hash`, `qr_password_check`, service role only. Old `$2b$` hashes keep working. Needed before moving to Cloudflare Workers (10 ms CPU per request); the server falls back to bcrypt in JavaScript while the functions are missing, so the order does not matter on Vercel. |

Realtime: the `supabase_realtime` publication is not changed. With RLS on, subscribers only
receive rows their policies allow (owners their own QR rows, admins everything).

Steps 1–5 must all be in place before the new server takes traffic: it selects the new
columns and calls the RPCs, and answers `server_error` (it never skips the quota) when they are missing.
