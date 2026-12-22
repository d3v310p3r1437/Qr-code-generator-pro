import type { AdminClient } from './supabase.js';
import { chunk } from './supabase.js';
import { supabaseUrl } from './env.js';
import { normalizeHttpUrl } from '../../shared/qr/payloads.js';
import { logError } from './errors.js';
import { seqImages } from '../../shared/qr/imageSequence.js';

export const IMAGE_BUCKET = 'qrcodes';
export const FILE_BUCKET = 'qrfiles';
export const SIGNED_URL_TTL_SEC = 600;

/** MIME types allowed for files behind a file QR (private bucket). */
export const FILE_MIME_ALLOWLIST = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'video/mp4',
  'audio/mpeg',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/zip',
  'application/x-zip-compressed',
] as const;

const PUBLIC_PREFIX = `/storage/v1/object/public/${IMAGE_BUCKET}/`;

function hasTraversal(path: string): boolean {
  return path.split('/').some((seg) => seg === '..' || seg === '.' || seg === '') || /[\\\u0000-\u001f]/.test(path);
}

/**
 * The object path inside the public image bucket for one of our public URLs,
 * or null when the URL is not one of ours.
 */
export function publicImagePath(url: string | null | undefined): string | null {
  if (typeof url !== 'string' || !url) return null;
  const base = supabaseUrl();
  if (!base) return null;
  let u: URL;
  let b: URL;
  try {
    u = new URL(url);
    b = new URL(base);
  } catch {
    return null;
  }
  if (u.origin !== b.origin) return null;
  if (!u.pathname.startsWith(PUBLIC_PREFIX)) return null;
  let path: string;
  try {
    path = decodeURIComponent(u.pathname.slice(PUBLIC_PREFIX.length));
  } catch {
    return null;
  }
  if (!path || hasTraversal(path)) return null;
  return path;
}

/** True when `url` is a public image URL in our bucket under `${uid}/`, with no fragment and at most a `?v=` version. */
export function isOwnImageUrl(url: string, uid: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  // A `?v=<digits>` cache-busting version is the only query allowed.
  if (u.hash || (u.search && !/^\?v=\d{1,16}$/.test(u.search))) return false;
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && supabaseUrl()?.startsWith('http:'))) return false;
  const path = publicImagePath(url);
  return !!path && path.startsWith(`${uid}/`) && path.length > uid.length + 1;
}

/** True for a private-bucket path of the form `${uid}/${id}/${name}`. */
export function isOwnFilePath(path: string, uid: string, id: string): boolean {
  if (typeof path !== 'string' || path.length > 400) return false;
  if (hasTraversal(path)) return false;
  const prefix = `${uid}/${id}/`;
  if (!path.startsWith(prefix)) return false;
  const name = path.slice(prefix.length);
  return name.length > 0 && name.length <= 200 && !name.includes('/');
}

/** A storage path (not a URL) in the private bucket. */
export function isStoragePath(value: string): boolean {
  return !/^[a-z][a-z0-9+.-]*:/i.test(value);
}

/** The address the public endpoint hands out for a file QR: a 10-minute signed URL or a legacy public URL. */
export async function publicFileUrl(admin: AdminClient, fileUrl: string | null | undefined): Promise<string | null> {
  if (!fileUrl) return null;
  if (isStoragePath(fileUrl)) {
    if (hasTraversal(fileUrl)) return null;
    const { data, error } = await admin.storage.from(FILE_BUCKET).createSignedUrl(fileUrl, SIGNED_URL_TTL_SEC);
    if (error || !data?.signedUrl) {
      if (error) logError('storage.sign', error);
      return null;
    }
    return data.signedUrl;
  }
  return normalizeHttpUrl(fileUrl);
}

async function listRecursive(admin: AdminClient, bucket: string, prefix: string, out: string[], depth = 0): Promise<void> {
  if (depth > 6 || out.length > 20_000) return;
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await admin.storage.from(bucket).list(prefix, { limit: 1000, offset });
    if (error) {
      logError('storage.list', error);
      return;
    }
    const items = data ?? [];
    for (const item of items) {
      const full = `${prefix}/${item.name}`;
      // Folders come back with a null id.
      if (item.id === null || item.id === undefined) await listRecursive(admin, bucket, full, out, depth + 1);
      else out.push(full);
    }
    if (items.length < 1000) return;
  }
}

async function removePaths(admin: AdminClient, bucket: string, paths: string[]): Promise<void> {
  const unique = [...new Set(paths)].filter(Boolean);
  for (const part of chunk(unique, 100)) {
    const { error } = await admin.storage.from(bucket).remove(part);
    if (error) logError('storage.remove', error);
  }
}

interface StorageRow {
  id: string;
  user_id: string;
  qr_image_url?: string | null;
  file_url?: string | null;
}

/**
 * Removes the storage objects that belong to these QR rows: the QR image
 * (under the owner's folder, or a legacy root `${id}.png`), the private file
 * folder `${uid}/${id}/`, and a legacy public file under the owner's folder.
 * Paths that cannot be tied to the owner are left alone.
 */
export async function removeQrStorage(admin: AdminClient, rows: StorageRow[]): Promise<void> {
  const images: string[] = [];
  const files: string[] = [];
  for (const row of rows) {
    for (const url of [row.qr_image_url, row.file_url]) {
      const p = publicImagePath(url ?? null);
      if (p && (p.startsWith(`${row.user_id}/`) || p === `${row.id}.png`)) images.push(p);
    }
    if (row.file_url && isStoragePath(row.file_url) && isOwnFilePath(row.file_url, row.user_id, row.id)) files.push(row.file_url);
    await listRecursive(admin, FILE_BUCKET, `${row.user_id}/${row.id}`, files);
  }
  await removePaths(admin, IMAGE_BUCKET, images);
  await removePaths(admin, FILE_BUCKET, files);
}

/** Removes everything under `${uid}/` in both buckets. */
export async function removeUserFolders(admin: AdminClient, uid: string): Promise<void> {
  for (const bucket of [IMAGE_BUCKET, FILE_BUCKET]) {
    const paths: string[] = [];
    await listRecursive(admin, bucket, uid, paths);
    await removePaths(admin, bucket, paths);
  }
}

/**
 * After a QR picture is replaced, removes the previous file when it is a QR picture of this
 * code in the owner's folder (`${uid}/${id}.png` or `${uid}/${id}-<version>.png`) and differs
 * from the new one. Logos and other files are never touched.
 */
export async function removeReplacedImage(
  admin: AdminClient,
  ownerId: string,
  qrId: string,
  oldUrl: string | null | undefined,
  newUrl: string | null | undefined,
): Promise<void> {
  const oldPath = publicImagePath(oldUrl ?? null);
  if (!oldPath) return;
  if (oldPath === publicImagePath(newUrl ?? null)) return;
  if (!oldPath.startsWith(`${ownerId}/`)) return;
  const name = oldPath.slice(ownerId.length + 1);
  const isQrPicture = name === `${qrId}.png` || (name.startsWith(`${qrId}-`) && /^-\d{1,16}\.png$/.test(name.slice(qrId.length)));
  if (!isQrPicture) return;
  await removePaths(admin, IMAGE_BUCKET, [oldPath]);
}

/**
 * After an image sequence is edited, removes the private files of pictures that are no
 * longer in it. Only paths under `${uid}/${id}/` are touched.
 */
export async function removeDroppedImages(admin: AdminClient, ownerId: string, qrId: string, before: unknown, after: unknown): Promise<void> {
  const keep = new Set(seqImages(after).map((i) => i.path));
  const dropped = seqImages(before)
    .map((i) => i.path)
    .filter((path) => !keep.has(path) && isStoragePath(path) && isOwnFilePath(path, ownerId, qrId));
  await removePaths(admin, FILE_BUCKET, dropped);
}
