import { apiFetch } from './api';
import { prefetch } from './prefetch';
import { matchRoute, pages } from './routes';

/** Key under which the public page data for a code is prefetched. */
export const publicKey = (id: string) => `public:${id.toLowerCase()}`;

/** True when Supabase has a saved session in this browser (no network, no Supabase code). */
export function hasStoredSession(storage: Pick<Storage, 'length' | 'key'> | undefined = globalThis.localStorage): boolean {
  try {
    if (!storage) return false;
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && k.startsWith('sb-') && k.endsWith('-auth-token')) return true;
    }
  } catch {
    /* storage blocked */
  }
  return false;
}

const quiet = (p: Promise<unknown>) => p.catch(() => undefined);

/**
 * Starts, in parallel, everything the first screen will need: its page code
 * and its first API calls. Without this they run one after another
 * (app shell → page code → session → profile → list).
 */
export function startEarlyLoads(pathname: string, storage?: Pick<Storage, 'length' | 'key'>): void {
  const m = matchRoute(pathname);
  switch (m.kind) {
    case 'public':
      quiet(pages[m.page]());
      // The picture page needs its ?t= token, which this address does not carry: it loads itself.
      if (m.page === 'sequence') return;
      prefetch(publicKey(m.id), () => apiFetch(`/api/public/qr-codes/${encodeURIComponent(m.id)}`, { auth: false }));
      return;
    case 'error':
      quiet(pages.qrError());
      return;
    case 'login':
      quiet(pages.session());
      quiet(pages.auth());
      return;
    case 'signed-in':
      for (const p of m.pages) quiet(pages[p]());
      if (!hasStoredSession(storage)) return;
      prefetch('/api/me', () => apiFetch('/api/me'));
      if (m.list) prefetch('/api/qr-codes', () => apiFetch('/api/qr-codes'));
      return;
    default:
      return;
  }
}
