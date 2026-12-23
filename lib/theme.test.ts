import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { contrastRatio } from '../shared/qr/payloads';
import { applyTheme, readPref, resolveTheme, THEME_COLORS, THEME_KEY, type Theme, type ThemePref } from './theme';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function memStore(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

function fakeDoc() {
  const meta = { content: '#000000', setAttribute(_k: string, v: string) { this.content = v; } };
  const root = {
    dataset: {} as Record<string, string>,
    style: { colorScheme: '' },
    setAttribute(k: string, v: string) { if (k === 'data-theme') this.dataset.theme = v; },
  };
  return { documentElement: root, querySelector: () => meta, meta };
}

describe('resolveTheme', () => {
  it('follows the device for Систем', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });
  it('keeps a fixed choice whatever the device says', () => {
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme('light', true)).toBe('light');
  });
  it('shows owner-styled bio pages as designed', () => {
    expect(resolveTheme('dark', true, '/p/0d2c2b8e-1111-4111-8111-111111111111')).toBe('light');
    expect(resolveTheme('dark', true, '/m/0d2c2b8e-1111-4111-8111-111111111111')).toBe('dark');
  });
});

describe('readPref', () => {
  it('defaults to Систем and ignores junk', () => {
    expect(readPref(memStore())).toBe('system');
    expect(readPref(memStore({ [THEME_KEY]: 'purple' }))).toBe('system');
    expect(readPref(memStore({ [THEME_KEY]: 'dark' }))).toBe('dark');
  });
  it('survives blocked storage', () => {
    const blocked = { getItem: () => { throw new Error('denied'); }, setItem: () => {}, removeItem: () => {} };
    expect(readPref(blocked)).toBe('system');
  });
});

describe('applyTheme', () => {
  it('sets data-theme, color-scheme and the bar colour', () => {
    const doc = fakeDoc();
    applyTheme('dark', doc as unknown as Document);
    expect(doc.documentElement.dataset.theme).toBe('dark');
    expect(doc.documentElement.style.colorScheme).toBe('dark');
    expect(doc.meta.content).toBe(THEME_COLORS.dark);
  });
});

describe('public/theme-init.js (runs before first paint)', () => {
  const src = read('public/theme-init.js');

  function run(stored: string | null, systemDark: boolean, pathname = '/dashboard') {
    const doc = fakeDoc();
    runInNewContext(src, {
      localStorage: { getItem: (k: string) => (k === THEME_KEY ? stored : null) },
      window: { matchMedia: (q: string) => ({ matches: q === '(prefers-color-scheme: dark)' && systemDark }) },
      location: { pathname },
      document: doc,
    });
    return doc;
  }

  const cases: [string | null, boolean, string][] = [
    [null, false, '/dashboard'], [null, true, '/dashboard'], ['light', true, '/create'], ['dark', false, '/settings'],
    ['system', true, '/login'], ['junk', true, '/login'], ['dark', true, '/p/abc'], ['dark', true, '/m/abc'],
  ];

  it.each(cases)('stored %s, device dark %s, %s: same result as lib/theme.ts', (stored, dark, path) => {
    const doc = run(stored, dark, path);
    const pref: ThemePref = stored === 'light' || stored === 'dark' ? stored : 'system';
    const want: Theme = resolveTheme(pref, dark, path);
    expect(doc.documentElement.dataset.theme).toBe(want);
    expect(doc.documentElement.style.colorScheme).toBe(want);
    expect(doc.meta.content).toBe(THEME_COLORS[want]);
  });

  it('falls back to light when storage is blocked', () => {
    const doc = fakeDoc();
    runInNewContext(src, {
      get localStorage() { throw new Error('denied'); },
      window: { matchMedia: () => ({ matches: true }) },
      location: { pathname: '/' },
      document: doc,
    });
    expect(doc.documentElement.dataset.theme).toBe('light');
  });

  it('is loaded by index.html as a blocking script before the app', () => {
    const html = read('index.html');
    const init = html.indexOf('<script src="/theme-init.js"></script>');
    expect(init).toBeGreaterThan(-1);
    expect(init).toBeLessThan(html.indexOf('type="module"'));
  });
});

describe('dark colour tokens', () => {
  const css = read('index.css');
  const block = (re: RegExp) => {
    const m = re.exec(css);
    if (!m) throw new Error(`block not found: ${re}`);
    return Object.fromEntries([...m[1].matchAll(/--([\w-]+):\s*([^;]+);/g)].map((x) => [x[1], x[2].trim()]));
  };
  const light = block(/@theme \{([\s\S]*?)\n\}/);
  const dark = block(/:root\[data-theme="dark"\] \{([\s\S]*?)\n\}/);

  it('only overrides tokens that exist in light mode', () => {
    for (const k of Object.keys(dark)) expect(light, k).toHaveProperty(k);
  });

  it.each([
    ['color-ink', 'color-paper'], ['color-ink', 'color-surface'], ['color-ink-2', 'color-surface'], ['color-muted', 'color-surface'],
    ['color-primary', 'color-surface'], ['color-on-primary', 'color-primary'], ['color-primary-hover', 'color-primary-tint'],
    ['color-success', 'color-success-soft'], ['color-warning', 'color-warning-soft'], ['color-danger', 'color-danger-soft'],
    ['color-accent-ink', 'color-accent-soft'], ['color-warning-ink', 'color-warning-soft'], ['color-ink-inverse', 'color-ink'],
  ])('%s on %s reads at 4.5:1 in both modes', (fg, bg) => {
    expect(contrastRatio(light[fg], light[bg])).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(dark[fg] ?? light[fg], dark[bg] ?? light[bg])).toBeGreaterThanOrEqual(4.5);
  });

  it('uses the same bar colours as lib/theme.ts', () => {
    expect(light['color-appbar']).toBe(THEME_COLORS.light);
    expect(dark['color-appbar']).toBe(THEME_COLORS.dark);
  });
});
