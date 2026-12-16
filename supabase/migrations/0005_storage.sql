-- 0005 Storage buckets and policies.
--   qrcodes (public): QR images, logos and bio pictures. png / jpeg / webp only, 5 MB.
--   qrfiles (private): files behind file QRs, 30 MB, served only via 10-minute signed URLs from the API.
-- Users may write only under their own folder: `${auth.uid()}/...`.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('qrcodes', 'qrcodes', true, 5242880, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'qrfiles', 'qrfiles', false, 31457280,
  array[
    'application/pdf',
    'image/png', 'image/jpeg', 'image/webp', 'image/gif',
    'video/mp4', 'audio/mpeg',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/zip', 'application/x-zip-compressed'
  ]
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Remove earlier policies for these buckets' objects created by this migration (re-runnable)
drop policy if exists qr_storage_select_own on storage.objects;
drop policy if exists qr_storage_insert_own on storage.objects;
drop policy if exists qr_storage_update_own on storage.objects;
drop policy if exists qr_storage_delete_own on storage.objects;
drop policy if exists qr_storage_admin_all on storage.objects;

create policy qr_storage_select_own on storage.objects
  for select to authenticated
  using (bucket_id in ('qrcodes', 'qrfiles') and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy qr_storage_insert_own on storage.objects
  for insert to authenticated
  with check (bucket_id in ('qrcodes', 'qrfiles') and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy qr_storage_update_own on storage.objects
  for update to authenticated
  using (bucket_id in ('qrcodes', 'qrfiles') and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id in ('qrcodes', 'qrfiles') and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy qr_storage_delete_own on storage.objects
  for delete to authenticated
  using (bucket_id in ('qrcodes', 'qrfiles') and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy qr_storage_admin_all on storage.objects
  for all to authenticated
  using (bucket_id in ('qrcodes', 'qrfiles') and (select public.is_admin()))
  with check (bucket_id in ('qrcodes', 'qrfiles') and (select public.is_admin()));

-- NOTE: older policies on storage.objects that let any signed-in user write anywhere in
-- 'qrcodes' (for example "authenticated can upload") must be dropped by hand; list them with:
--   select policyname, cmd, qual, with_check from pg_policies where schemaname = 'storage' and tablename = 'objects';
