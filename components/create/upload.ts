/**
 * Storage uploads with the person's own Supabase session. RLS lets a user
 * write only under `${uid}/`, so every path here starts with the owner's id.
 */
import { supabase } from '../../services/supabaseClient';
import { IMAGE_MIME_BY_EXT } from './constants';
import { detectMime, fileExt } from './helpers';

export class UploadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UploadError';
  }
}

function messageFor(status: number | undefined, privateFile = false): string {
  if (status === 413) return privateFile ? 'Файл 10 MB-аас ихгүй байна.' : 'Файл хэт том байна.';
  if (status === 403 && privateFile) return 'Файл хадгалах эрх тань дүүрсэн байна. Хэрэггүй файлтай QR-аа устгах эсвэл админд хандана уу.';
  if (status === 401) return 'Нэвтрэх хугацаа дууссан байна. Дахин нэвтэрнэ үү.';
  if (status === 403) return 'Энэ байршилд файл хуулах эрх алга.';
  if (status === 415 || status === 422) return 'Энэ төрлийн файлыг хүлээн авахгүй.';
  return 'Файл хуулахад алдаа гарлаа. Дахин оролдоно уу.';
}

/** One year: every public file has a unique name and is never overwritten. */
const IMMUTABLE_CACHE_SEC = '31536000';

/** Uploads a new file to the public `qrcodes` bucket and returns the public https URL. */
export async function uploadPublic(path: string, body: Blob, contentType: string): Promise<string> {
  const { error } = await supabase.storage.from('qrcodes').upload(path, body, { contentType, upsert: false, cacheControl: IMMUTABLE_CACHE_SEC });
  if (error) {
    const status = Number((error as { statusCode?: string | number }).statusCode) || undefined;
    throw new UploadError(messageFor(status));
  }
  const { data } = supabase.storage.from('qrcodes').getPublicUrl(path);
  return data.publicUrl as string;
}

/** Logo or profile picture: png/jpeg/webp under the size limit, stored under a random name. */
export async function uploadUserImage(uid: string, folder: 'logos' | 'bio', file: File, maxBytes: number): Promise<string> {
  const mime = detectMime(file.name, file.type, IMAGE_MIME_BY_EXT);
  if (!mime) throw new UploadError('Зөвхөн PNG, JPG эсвэл WEBP зураг оруулна уу.');
  if (file.size > maxBytes) throw new UploadError(`Зураг ${Math.round(maxBytes / 1024 / 1024)} MB-аас ихгүй байна.`);
  const ext = fileExt(file.name) === 'jpeg' ? 'jpg' : fileExt(file.name);
  return uploadPublic(`${uid}/${folder}/${crypto.randomUUID()}.${ext}`, file, mime);
}

function storageBase(): { url: string; key: string } {
  const env = import.meta.env as Record<string, string | undefined>;
  const url = env.VITE_SUPABASE_URL;
  const key = env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) throw new UploadError('Файл хадгалах тохиргоо дутуу байна. Админд хандана уу.');
  return { url: url.replace(/\/+$/, ''), key };
}

/**
 * Uploads to the private `qrfiles` bucket with progress. supabase-js has no
 * progress callback, so this talks to the Storage REST endpoint directly,
 * with the same session token.
 */
export async function uploadPrivateFile(
  path: string,
  file: File,
  mime: string,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  const { url, key } = storageBase();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new UploadError(messageFor(401));
  const encoded = path.split('/').map(encodeURIComponent).join('/');
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${url}/storage/v1/object/qrfiles/${encoded}`);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('apikey', key);
    xhr.setRequestHeader('x-upsert', 'true');
    xhr.setRequestHeader('Content-Type', mime);
    xhr.setRequestHeader('cache-control', 'max-age=3600');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(1);
        resolve();
      } else reject(new UploadError(messageFor(xhr.status, true)));
    };
    xhr.onerror = () => reject(new UploadError('Сүлжээний алдаа гарлаа. Интернэтээ шалгаад дахин оролдоно уу.'));
    xhr.onabort = () => reject(new DOMException('Aborted', 'AbortError'));
    if (signal) {
      if (signal.aborted) {
        xhr.abort();
        return;
      }
      signal.addEventListener('abort', () => xhr.abort(), { once: true });
    }
    xhr.send(file);
  });
}
