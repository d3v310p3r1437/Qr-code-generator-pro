import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(`../public/${path}`, import.meta.url), 'utf8');

describe('web app manifest', () => {
  const manifest = JSON.parse(read('manifest.webmanifest')) as Record<string, unknown>;

  // "any" makes Android's installed app ignore the phone's rotation lock, so
  // the screen flips to landscape and back when the app or a link opens.
  // Leaving orientation out lets the phone's own setting decide.
  it('does not force an orientation', () => {
    expect(manifest).not.toHaveProperty('orientation');
  });
});

describe('service worker', () => {
  const sw = read('sw.js');

  it('fetches the manifest from the network first', () => {
    expect(sw).toMatch(/url\.pathname === '\/manifest\.webmanifest'\)\s*\{\s*event\.respondWith\(networkFirst\(request\)\)/);
  });
});
