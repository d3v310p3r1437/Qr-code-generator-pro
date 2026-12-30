import { afterEach, describe, expect, it, vi } from 'vitest';
import { hasStoredSession, publicKey } from './boot';
import { clearPrefetched, prefetch, takePrefetched } from './prefetch';
import { matchRoute } from './routes';

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';

function storage(keys: string[]) {
  return { length: keys.length, key: (i: number) => keys[i] ?? null };
}

describe('matchRoute', () => {
  it('finds public scan pages and their code id', () => {
    expect(matchRoute(`/m/${ID}`)).toEqual({ kind: 'public', page: 'menu', id: ID });
    expect(matchRoute(`/p/${ID.toUpperCase()}/`)).toEqual({ kind: 'public', page: 'bio', id: ID });
    expect(matchRoute(`/secure/${ID}`)).toMatchObject({ page: 'secure' });
    expect(matchRoute('/m/not-a-uuid')).toEqual({ kind: 'other' });
  });

  it('knows which signed-in pages need the QR list', () => {
    expect(matchRoute('/dashboard')).toMatchObject({ kind: 'signed-in', list: true });
    expect(matchRoute('/')).toMatchObject({ kind: 'signed-in', list: true });
    expect(matchRoute(`/qr/${ID}`)).toMatchObject({ kind: 'signed-in', list: false, pages: ['session', 'requireAuth', 'detail'] });
    expect(matchRoute(`/qr/${ID}/edit`)).toMatchObject({ pages: ['session', 'requireAuth', 'create'] });
    expect(matchRoute('/login')).toEqual({ kind: 'login' });
    expect(matchRoute('/reset-password')).toEqual({ kind: 'login' });
    expect(matchRoute('/qr-error')).toEqual({ kind: 'error' });
  });
});

describe('hasStoredSession', () => {
  it('looks only for a saved Supabase session key', () => {
    expect(hasStoredSession(storage(['sb-abcd-auth-token']))).toBe(true);
    expect(hasStoredSession(storage(['theme', 'sb-abcd-code-verifier']))).toBe(false);
    expect(hasStoredSession(undefined)).toBe(false);
  });
});

describe('prefetch', () => {
  afterEach(() => {
    clearPrefetched();
    vi.useRealTimers();
  });

  it('hands a prefetched answer out exactly once', async () => {
    const run = vi.fn(async () => 42);
    prefetch('k', run);
    prefetch('k', run);
    expect(run).toHaveBeenCalledTimes(1);
    await expect(takePrefetched<number>('k')).resolves.toBe(42);
    expect(takePrefetched('k')).toBeNull();
  });

  it('drops an old answer so a later visit asks the server again', () => {
    vi.useFakeTimers();
    prefetch('old', async () => 1);
    vi.advanceTimersByTime(16_000);
    expect(takePrefetched('old')).toBeNull();
  });

  it('passes errors to whoever takes the request, without an unhandled rejection', async () => {
    prefetch('bad', () => Promise.reject(new Error('boom')));
    await expect(takePrefetched('bad')).rejects.toThrow('boom');
  });

  it('keys public pages by lower-case id', () => {
    expect(publicKey(ID.toUpperCase())).toBe(`public:${ID}`);
  });
});
