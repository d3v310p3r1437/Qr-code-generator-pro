import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiFetch, ApiError, mapError } from '../../lib/api';
import { publicKey } from '../../lib/boot';
import { takePrefetched } from '../../lib/prefetch';
import type { PublicQr, QrType } from '../../lib/apiTypes';
import { isUuid } from '../../components/qrMeta';

/** Which public page shows a type. */
export function publicPathFor(type: QrType, id: string): string | null {
  switch (type) {
    case 'bio':
    case 'mini_web_contact':
      return `/p/${id}`;
    case 'file':
      return `/view/${id}`;
    case 'vcard':
    case 'vcard_bulk':
      return `/c/${id}`;
    case 'event':
      return `/e/${id}`;
    case 'app':
      return `/a/${id}`;
    case 'menu':
      return `/m/${id}`;
    case 'feedback':
      return `/f/${id}`;
    case 'image_sequence':
      return `/g/${id}`;
    default:
      return null;
  }
}

export function errorPath(reason: 'not_found' | 'expired' | 'limit' | 'static' | 'error' | 'repeat') {
  return `/qr-error?reason=${reason}`;
}

/**
 * Loads GET /api/public/qr-codes/:id without credentials and applies the same
 * gate as the scan redirect. Does not count a scan (only /r/:id does).
 */
export function usePublicQr(id: string | undefined, accepts: QrType[], token?: string | null) {
  const navigate = useNavigate();
  const [qr, setQr] = useState<PublicQr | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (signal?: AbortSignal) => {
    if (!isUuid(id)) {
      navigate(errorPath('not_found'), { replace: true });
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const query = token ? `?t=${encodeURIComponent(token)}` : '';
      const data = await ((token ? null : takePrefetched<PublicQr>(publicKey(id))) ??
        apiFetch<PublicQr>(`/api/public/qr-codes/${encodeURIComponent(id)}${query}`, { auth: false, signal }));
      if (!accepts.includes(data.type)) {
        const path = publicPathFor(data.type, id);
        navigate(path ?? errorPath('static'), { replace: true });
        return;
      }
      setQr(data);
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      if (err instanceof ApiError) {
        if (err.code === 'password_required' || (err.status === 401 && err.code !== 'unauthorized')) {
          navigate(`/secure/${id}`, { replace: true });
          return;
        }
        if (err.status === 404 || err.code === 'not_found') return navigate(errorPath('not_found'), { replace: true });
        if (err.code === 'expired') return navigate(errorPath('expired'), { replace: true });
        if (err.code === 'limit_reached') return navigate(errorPath('limit'), { replace: true });
        if (err.status === 410) return navigate(errorPath('expired'), { replace: true });
      }
      setError(mapError(err));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, token, navigate]);

  useEffect(() => {
    const ac = new AbortController();
    load(ac.signal);
    return () => ac.abort();
  }, [load]);

  return { qr, error, loading, retry: () => load() };
}
