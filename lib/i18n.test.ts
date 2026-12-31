import { afterEach, describe, expect, it, vi } from 'vitest';
import { getLang, LANG_KEY, setLanguage } from '../shared/i18n';
import { initialLang, storedLang, syncAccountLanguage } from './i18n';

function memoryStore(init: Record<string, string> = {}) {
  const data = { ...init };
  return {
    getItem: (k: string) => data[k] ?? null,
    setItem: (k: string, v: string) => { data[k] = v; },
    data,
  };
}

afterEach(() => {
  setLanguage('mn', null);
  vi.unstubAllGlobals();
});

describe('initialLang', () => {
  it('opens in the choice kept in this browser', () => {
    expect(initialLang(memoryStore({ [LANG_KEY]: 'ru' }), '/dashboard')).toBe('ru');
  });

  it('is Mongolian when nothing was chosen, whatever the browser says', () => {
    expect(initialLang(memoryStore(), '/login')).toBe('mn');
    expect(initialLang(memoryStore({ [LANG_KEY]: 'xx' }), '/')).toBe('mn');
  });

  it('shows the pages reached by scanning in Mongolian', () => {
    const store = memoryStore({ [LANG_KEY]: 'en' });
    for (const path of ['/p/abc', '/c/abc', '/m/abc', '/e/abc', '/f/abc', '/g/abc', '/a/abc', '/view/abc', '/secure/abc', '/qr-error']) {
      expect(initialLang(store, path)).toBe('mn');
    }
    expect(initialLang(store, '/create')).toBe('en');
  });

  it('ignores a broken storage', () => {
    const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => undefined };
    expect(storedLang(broken)).toBeNull();
  });
});

describe('syncAccountLanguage', () => {
  it('reloads into the language saved in the account', () => {
    const store = memoryStore();
    const reload = vi.fn();
    vi.stubGlobal('localStorage', store);
    vi.stubGlobal('location', { reload });
    syncAccountLanguage({ user_metadata: { lang: 'ko' } });
    expect(store.data[LANG_KEY]).toBe('ko');
    expect(reload).toHaveBeenCalledOnce();
  });

  it('does nothing when the account already matches', () => {
    const reload = vi.fn();
    vi.stubGlobal('localStorage', memoryStore());
    vi.stubGlobal('location', { reload });
    expect(getLang()).toBe('mn');
    syncAccountLanguage({ user_metadata: { lang: 'mn' } });
    expect(reload).not.toHaveBeenCalled();
  });
});
