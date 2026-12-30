import { t, tr, translated } from '../shared/i18n';

/** Error codes the API returns (see server). */
export type ApiErrorCode =
  | 'unauthorized' | 'forbidden' | 'no_profile' | 'account_expired' | 'not_found' | 'validation'
  | 'payload_too_large' | 'quota_exceeded' | 'type_not_allowed' | 'conflict' | 'rate_limited'
  | 'password_required' | 'wrong_password' | 'expired' | 'limit_reached' | 'ai_unavailable'
  | 'claim_open' | 'claim_not_open' | 'account_blocked' | 'not_upgradable' | 'billing_unavailable'
  | 'plan_locked' | 'network' | 'server_error';

export class ApiError extends Error {
  constructor(
    public code: ApiErrorCode,
    public status: number,
    message: string,
    public fields?: Record<string, string>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

const MESSAGES: Record<ApiErrorCode, string> = translated({
  unauthorized: 'Нэвтрэх хугацаа дууссан байна. Дахин нэвтэрнэ үү.',
  forbidden: 'Энэ үйлдлийг хийх эрх танд алга.',
  no_profile: 'Таны бүртгэл бүрэн үүсээгүй байна. Админд хандана уу.',
  account_expired: 'Таны эрхийн хугацаа дууссан байна. «Миний багц» хэсгээс сунгана уу.',
  not_found: 'Олдсонгүй.',
  validation: 'Оруулсан мэдээллээ шалгана уу.',
  payload_too_large: 'Илгээж буй мэдээлэл хэт том байна.',
  quota_exceeded: 'QR кодын хязгаартаа хүрсэн байна.',
  type_not_allowed: 'Энэ төрлийн QR үүсгэх эрх танд алга.',
  conflict: 'Ийм QR аль хэдийн байна. Хуудсаа дахин ачаална уу.',
  rate_limited: 'Хэт олон оролдлого хийлээ. Түр хүлээгээд дахин оролдоно уу.',
  password_required: 'Нууц үг шаардлагатай.',
  wrong_password: 'Нууц үг буруу байна.',
  expired: 'Хугацаа нь дууссан байна.',
  limit_reached: 'Уншилтын хязгаарт хүрсэн байна.',
  ai_unavailable: 'AI санал одоогоор ажиллахгүй байна.',
  claim_open: 'Танд шалгагдаж буй төлбөрийн хүсэлт байна.',
  claim_not_open: 'Энэ хүсэлт аль хэдийн шийдэгдсэн байна.',
  account_blocked: 'Таны бүртгэл түр хаагдсан байна. Админд хандана уу.',
  not_upgradable: 'Энэ багц руу одоо ахиулах боломжгүй.',
  billing_unavailable: 'Төлбөрийн хэсэг одоохондоо идэвхжээгүй байна.',
  plan_locked: 'Энэ боломж таны багцад ороогүй байна. «Миний багц» хэсгээс багцаа ахиулна уу.',
  network: 'Сүлжээний алдаа гарлаа. Интернэтээ шалгаад дахин оролдоно уу.',
  server_error: 'Системд алдаа гарлаа. Дахин оролдоно уу.',
});

/** A Mongolian message for any error, safe to show to the person. */
export function mapError(err: unknown): string {
  if (err instanceof ApiError) return err.message || MESSAGES[err.code] || MESSAGES.server_error;
  return MESSAGES.server_error;
}

function translateFields(fields: unknown): Record<string, string> | undefined {
  if (!fields || typeof fields !== 'object') return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(fields as Record<string, unknown>)) out[k] = tr(String(v ?? ''));
  return out;
}

async function authHeader(): Promise<Record<string, string>> {
  // Imported on demand: public pages call the API without a token and must
  // not download the Supabase client (~46 KB gzipped).
  const { supabase } = await import('../services/supabaseClient');
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export interface ApiOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  /** Send the Supabase access token (default true). */
  auth?: boolean;
}

/** fetch wrapper: JSON in/out, auth header, typed ApiError with a Mongolian message. */
export async function apiFetch<T = unknown>(path: string, opts: ApiOptions = {}): Promise<T> {
  const { body, auth = true, headers, ...rest } = opts;
  const h: Record<string, string> = { Accept: 'application/json', ...(headers as Record<string, string> | undefined) };
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (auth) Object.assign(h, await authHeader());
  let res: Response;
  try {
    res = await fetch(path, { ...rest, headers: h, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'same-origin' });
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    throw new ApiError('network', 0, MESSAGES.network);
  }
  if (res.status === 204) return undefined as T;
  let data: any = null;
  const text = await res.text();
  if (text) {
    try { data = JSON.parse(text); } catch { data = null; }
  }
  if (!res.ok) {
    const code =
      (data?.error as ApiErrorCode) ||
      (res.status === 401 ? 'unauthorized' : res.status === 404 ? 'not_found' : res.status === 413 ? 'payload_too_large' : res.status === 429 ? 'rate_limited' : 'server_error');
    // The server writes in Mongolian; show it in the person's language.
    let message: string = (data?.message ? tr(data.message) : '') || MESSAGES[code] || MESSAGES.server_error;
    // A short reference the server also logged, so the cause can be found later.
    if (code === 'server_error' && typeof data?.ref === 'string' && /^[0-9a-f]{8}$/.test(data.ref)) message = t('{message} (Алдааны код: {ref})', { message, ref: data.ref });
    else if (code === 'server_error' && !data) message = `${message} (HTTP ${res.status})`;
    throw new ApiError(code, res.status, message, translateFields(data?.fields));
  }
  return data as T;
}
