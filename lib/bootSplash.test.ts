import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootAppMounted, hideBootSplash, holdBootSplash, resetBootSplash } from './bootSplash';
import { matchRoute } from './routes';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function fakeBoot() {
  const attrs = new Map<string, string>([['role', 'status']]);
  const el = {
    dataset: {} as Record<string, string>,
    removed: false,
    setAttribute: (k: string, v: string) => void attrs.set(k, v),
    removeAttribute: (k: string) => void attrs.delete(k),
    remove() {
      this.removed = true;
    },
    attrs,
  };
  const doc = { getElementById: (id: string) => (id === 'boot' && !el.removed ? el : null) } as unknown as Pick<Document, 'getElementById'>;
  return { el, doc };
}

describe('first-paint loading screen', () => {
  beforeEach(() => {
    resetBootSplash();
    vi.useFakeTimers();
  });
  afterEach(() => {
    resetBootSplash();
    vi.useRealTimers();
  });

  it('stays up while a page loader holds it, then fades out and is removed', () => {
    const { el, doc } = fakeBoot();
    const release = holdBootSplash(doc);
    bootAppMounted(doc);
    vi.advanceTimersByTime(1000);
    expect(el.dataset.state).toBeUndefined();

    release();
    vi.advanceTimersByTime(100);
    expect(el.dataset.state).toBe('out');
    expect(el.attrs.get('aria-hidden')).toBe('true');
    expect(el.attrs.has('role')).toBe(false);
    expect(el.removed).toBe(false);
    vi.advanceTimersByTime(300);
    expect(el.removed).toBe(true);
  });

  it('does not drop the screen when one loader hands over to the next', () => {
    const { el, doc } = fakeBoot();
    const fallback = holdBootSplash(doc);
    bootAppMounted(doc);
    fallback();
    const pageLoader = holdBootSplash(doc);
    vi.advanceTimersByTime(500);
    expect(el.dataset.state).toBeUndefined();
    pageLoader();
    pageLoader();
    vi.advanceTimersByTime(100);
    expect(el.dataset.state).toBe('out');
  });

  it('goes straight away when the first page needs no loader', () => {
    const { el, doc } = fakeBoot();
    bootAppMounted(doc);
    vi.advanceTimersByTime(100);
    expect(el.dataset.state).toBe('out');
  });

  it('waits for the app to mount before deciding', () => {
    const { el, doc } = fakeBoot();
    holdBootSplash(doc)();
    vi.advanceTimersByTime(500);
    expect(el.dataset.state).toBeUndefined();
  });

  it('is harmless when the screen is already gone', () => {
    const { el, doc } = fakeBoot();
    hideBootSplash(doc);
    hideBootSplash(doc);
    vi.advanceTimersByTime(300);
    expect(el.removed).toBe(true);
    expect(() => hideBootSplash(doc)).not.toThrow();
  });
});

describe('big mark for the app, small mark for scanned pages', () => {
  const src = read('public/theme-init.js');
  const bootFor = (pathname: string) => {
    const attrs: Record<string, string> = {};
    const root = { setAttribute: (k: string, v: string) => void (attrs[k] = v), style: { colorScheme: '' } };
    runInNewContext(src, {
      localStorage: { getItem: () => null },
      window: {},
      location: { pathname },
      document: { documentElement: root, querySelector: () => null },
    });
    return attrs['data-boot'];
  };

  it('marks the same pages as public as lib/routes.ts', () => {
    const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
    for (const p of ['p', 'view', 'c', 'e', 'a', 'm', 'f', 'g', 'secure']) {
      const path = `/${p}/${id}`;
      expect(matchRoute(path).kind).toBe('public');
      expect(bootFor(path), path).toBe('public');
    }
    expect(bootFor('/qr-error')).toBe('public');
    for (const path of ['/', '/dashboard', '/login', '/create', `/qr/${id}`, '/settings', '/billing', '/admin', '/no-such-page']) {
      expect(bootFor(path), path).toBe('app');
    }
  });

  it('opens the app on the same indigo as the phone splash (manifest background_color)', () => {
    const manifest = JSON.parse(read('public/manifest.webmanifest')) as { background_color: string };
    expect(read('index.html')).toContain(`html[data-boot="app"] #boot { background: ${manifest.background_color};`);
  });
});
