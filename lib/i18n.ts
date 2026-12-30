import { detectLang, getLang, isLang, LANG_KEY, setLanguage, type Dict, type Lang } from '../shared/i18n';

/**
 * Picking and keeping the interface language.
 *
 * The order: the choice kept in this browser, else the browser's own
 * languages, else Mongolian. A signed-in person's choice is also saved in
 * their account (Supabase user_metadata.lang), so every device opens in it.
 * Changing the language reloads the page, so every text is built anew.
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

/** The language to open in. */
export function initialLang(store: Store | undefined = storage(), nav: { languages?: readonly string[]; language?: string } | undefined = globalThis.navigator): Lang {
  return storedLang(store) ?? detectLang(nav?.languages?.length ? nav.languages : [nav?.language]);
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
