import { useCallback, useEffect, useSyncExternalStore } from 'react';

/**
 * Light / dark mode.
 *
 * The person picks Систем (follow the phone or computer), Цайвар (light) or
 * Бараан (dark). The choice is kept in this browser only (localStorage), so
 * each device can have its own. public/theme-init.js applies the same rules
 * before the first paint, so pages never flash white in dark mode; keep the
 * two in step (lib/theme.test.ts checks this).
 */
export type ThemePref = 'system' | 'light' | 'dark';
export type Theme = 'light' | 'dark';

export const THEME_KEY = 'qr-theme';
export const THEME_PREFS: readonly ThemePref[] = ['system', 'light', 'dark'];

/** Browser bar / status bar colour: the app bar's colour in each mode. */
export const THEME_COLORS: Record<Theme, string> = { light: '#1E2672', dark: '#14172A' };

/** Public pages whose colours the QR owner chose themselves always show as designed. */
export const LIGHT_ONLY_PATH = /^\/p\//i;

const DARK_QUERY = '(prefers-color-scheme: dark)';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function storage(): Store | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

export function isThemePref(v: unknown): v is ThemePref {
  return v === 'system' || v === 'light' || v === 'dark';
}

export function readPref(store: Store | undefined = storage()): ThemePref {
  try {
    const v = store?.getItem(THEME_KEY);
    return isThemePref(v) ? v : 'system';
  } catch {
    return 'system';
  }
}

export function systemPrefersDark(): boolean {
  try {
    return typeof window !== 'undefined' && !!window.matchMedia?.(DARK_QUERY).matches;
  } catch {
    return false;
  }
}

export function resolveTheme(pref: ThemePref, systemDark: boolean, pathname = ''): Theme {
  if (LIGHT_ONLY_PATH.test(pathname)) return 'light';
  if (pref === 'system') return systemDark ? 'dark' : 'light';
  return pref;
}

/** Puts the theme on <html>: data-theme for the CSS, color-scheme for form controls and scrollbars, and the bar colour. */
export function applyTheme(theme: Theme, doc: Document | undefined = typeof document === 'undefined' ? undefined : document): void {
  if (!doc) return;
  const root = doc.documentElement;
  if (root.dataset.theme !== theme) root.dataset.theme = theme;
  root.style.colorScheme = theme;
  const meta = doc.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta && meta.content !== THEME_COLORS[theme]) meta.content = THEME_COLORS[theme];
}

// ---- store shared by every component that shows or changes the theme ----

let pref: ThemePref = readPref();
let forced: Theme | null = null;
const listeners = new Set<() => void>();

function currentPath(): string {
  return typeof location === 'undefined' ? '' : location.pathname;
}

/** The theme the page shows right now. */
export function currentTheme(): Theme {
  return forced ?? resolveTheme(pref, systemPrefersDark(), currentPath());
}

function refresh() {
  applyTheme(currentTheme());
  listeners.forEach((fn) => fn());
}

export function setThemePref(next: ThemePref): void {
  pref = next;
  try {
    if (next === 'system') storage()?.removeItem(THEME_KEY);
    else storage()?.setItem(THEME_KEY, next);
  } catch {
    /* private mode: the choice lasts until the tab closes */
  }
  refresh();
}

/** Shows one theme no matter what the person chose, while a page needs it. Returns the undo. */
export function forceTheme(theme: Theme): () => void {
  forced = theme;
  refresh();
  return () => {
    if (forced === theme) forced = null;
    refresh();
  };
}

let started = false;

/** Applies the theme and keeps it in step with the device setting and other tabs. Safe to call more than once. */
export function startTheme(): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  refresh();
  try {
    window.matchMedia?.(DARK_QUERY).addEventListener?.('change', refresh);
  } catch {
    /* old browsers: the theme updates on the next load */
  }
  window.addEventListener('storage', (e) => {
    if (e.key !== THEME_KEY && e.key !== null) return;
    pref = readPref();
    refresh();
  });
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useTheme(): { pref: ThemePref; theme: Theme; setPref: (p: ThemePref) => void } {
  const p = useSyncExternalStore(subscribe, () => pref, () => 'system' as ThemePref);
  const theme = useSyncExternalStore(subscribe, currentTheme, () => 'light' as Theme);
  const setPref = useCallback((next: ThemePref) => setThemePref(next), []);
  return { pref: p, theme, setPref };
}

/** Background of cards in each mode, for working out readable text on public pages. */
export const SURFACE: Record<Theme, string> = { light: '#FFFFFF', dark: '#181B24' };
/** Page background in each mode. */
export const PAPER: Record<Theme, string> = { light: '#F4F5F7', dark: '#0F1117' };

/** Shows `theme` for as long as the calling page is on screen. */
export function useForcedTheme(theme: Theme): void {
  useEffect(() => forceTheme(theme), [theme]);
}
