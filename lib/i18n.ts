import { DEFAULT_LANG, getLang, isLang, LANG_KEY, setLanguage, type Dict, type Lang } from '../shared/i18n';

/**
 * Picking and keeping the interface language.
 *
 * Mongolian by default. A person who picks another language keeps it in this
 * browser and, when signed in, in their account (Supabase
 * user_metadata.lang), so every device opens in it. The pages that people
 * reach by scanning a code are always Mongolian. Changing the language
 * reloads the page, so every text is built anew.
 */
type Store = Pick<Storage, 'getItem' | 'setItem'>;

function storage(): Store | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

export function storedLang(store: Store | undefined = storage()): Lang | null {
  try {
    const v = store?.getItem(LANG_KEY);
    return isLang(v) ? v : null;
  } catch {
    return null;
  }
}

function storeLang(lang: Lang, store: Store | undefined = storage()): boolean {
  try {
    store?.setItem(LANG_KEY, lang);
    return store?.getItem(LANG_KEY) === lang;
  } catch {
    return false;
  }
}

/** Pages opened by scanning a code (and their error page): always Mongolian. */
export const SCAN_PAGE_PATH = /^\/(p|view|c|e|m|f|g|a|secure)\/|^\/qr-error(\/|$|\?)/i;

/** The language to open in: Mongolian on scan pages, else the person's choice, else Mongolian. */
export function initialLang(store: Store | undefined = storage(), path: string = globalThis.location?.pathname ?? '/'): Lang {
  if (SCAN_PAGE_PATH.test(path)) return DEFAULT_LANG;
  return storedLang(store) ?? DEFAULT_LANG;
}

/** The dictionary of a language (code split: Mongolian needs none). */
export async function loadDict(lang: Lang): Promise<Dict | null> {
  switch (lang) {
    case 'en': return (await import('../shared/i18n/locales/en')).default;
    case 'ru': return (await import('../shared/i18n/locales/ru')).default;
    case 'ko': return (await import('../shared/i18n/locales/ko')).default;
    default: return null;
  }
}

/** Sets the language before the first render. Falls back to Mongolian if a dictionary cannot load. */
export async function initI18n(): Promise<void> {
  const lang = initialLang();
  try {
    setLanguage(lang, await loadDict(lang));
  } catch {
    setLanguage('mn', null);
  }
  if (typeof document !== 'undefined') document.documentElement.lang = getLang();
}

interface AuthUser {
  user_metadata?: Record<string, unknown> | null;
}

async function saveToAccount(lang: Lang): Promise<void> {
  try {
    const { supabase, isSupabaseConfigured } = await import('../services/supabaseClient');
    if (!isSupabaseConfigured) return;
    const { data } = await supabase.auth.getSession();
    if (!data.session) return;
    await supabase.auth.updateUser({ data: { lang } });
  } catch {
    // The choice still holds in this browser.
  }
}

/** Switches the language: kept in this browser and the account, then the page reloads. */
export async function changeLanguage(lang: Lang): Promise<void> {
  if (!isLang(lang)) return;
  storeLang(lang);
  await saveToAccount(lang);
  globalThis.location?.reload();
}

/**
 * After sign-in: open in the language saved in the account. If the account
 * has none yet, it takes the language picked in this browser.
 */
export function syncAccountLanguage(user: AuthUser | null | undefined): void {
  if (!user) return;
  const saved = user.user_metadata?.lang;
  if (isLang(saved)) {
    if (saved !== getLang() && storeLang(saved)) globalThis.location?.reload();
    return;
  }
  const chosen = storedLang();
  if (chosen) void saveToAccount(chosen);
}
