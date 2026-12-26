import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { contrastRatio } from '../../shared/qr/payloads';
import { BusyMark, rayAngles, rayDelay, Spinner, ToonoMark } from './Spinner';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

/** Every element tag that carries the animated pole class. */
const rayTags = (html: string) => html.match(/<[a-z]+[^>]*class="[^"]*\btn-ray\b[^"]*"[^>]*>/g) ?? [];

describe('pole geometry', () => {
  it('spaces the poles evenly from 12 o\'clock', () => {
    expect(rayAngles(12)).toEqual([0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330]);
    expect(rayAngles(8)).toEqual([0, 45, 90, 135, 180, 225, 270, 315]);
  });

  it('staggers the fade so the lit pole walks clockwise', () => {
    expect(rayDelay(0, 12)).toBe('-1.2s');
    expect(rayDelay(11, 12)).toBe('-0.1s');
    expect(rayDelay(4, 8)).toBe('-0.6s');
  });
});

describe('Spinner markup', () => {
  it('announces the label to screen readers and hides the drawing', () => {
    const html = renderToStaticMarkup(<Spinner label="QR кодуудыг ачаалж байна…" />);
    expect(html).toContain('role="status"');
    expect(html).toContain('QR кодуудыг ачаалж байна…');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('tn-wait');
  });

  it('draws 12 poles on the full mark and 8 on the button mark', () => {
    expect(rayTags(renderToStaticMarkup(<ToonoMark />))).toHaveLength(12);
    expect(rayTags(renderToStaticMarkup(<BusyMark />))).toHaveLength(8);
  });

  // The bug in the first concept page: a pole rotated by its own transform
  // attribute also picks up CSS transform-origin and swings off the mark.
  it('rotates each pole on a wrapping group, never on the animated path', () => {
    for (const html of [renderToStaticMarkup(<ToonoMark />), renderToStaticMarkup(<BusyMark />)]) {
      for (const tag of rayTags(html)) expect(tag).not.toMatch(/transform=/);
      expect(html.match(/<g transform="rotate\(/g)?.length).toBe(rayTags(html).length);
    }
  });
});

describe('first-paint copy in index.html', () => {
  const html = read('index.html');
  const boot = html.slice(html.indexOf('<div id="boot"'), html.indexOf('<div id="root"></div>'));

  it('shows the same mark on the loading screen, outside #root so React leaves it alone', () => {
    expect(boot).toContain('<div id="boot" role="status"><svg class="tn-mark"');
    expect(html).toContain('<div id="root"></div>');
    expect(boot).toContain('Ачаалж байна…');
    expect(rayTags(boot)).toHaveLength(12);
    for (const tag of rayTags(boot)) expect(tag).not.toMatch(/transform=/);
    const frame = /class="tn-frame" d="([^"]+)"/;
    expect(frame.exec(boot)?.[1]).toBe(frame.exec(renderToStaticMarkup(<ToonoMark />))?.[1]);
  });

  it('uses the same colours as the app', () => {
    const css = read('index.css');
    const token = (block: RegExp, name: string) => new RegExp(`--color-${name}:\\s*(#[0-9A-Fa-f]{6})`).exec(block.exec(css)?.[1] ?? '')?.[1];
    const light = /@theme \{([\s\S]*?)\n\}/;
    const dark = /:root\[data-theme="dark"\] \{([\s\S]*?)\n\}/;
    expect(html).toContain(`--tn-frame: ${token(light, 'tn-frame')}; --tn-accent: ${token(light, 'tn-accent')};`);
    expect(html).toContain(`--tn-frame: ${token(dark, 'tn-frame')}; --tn-accent: ${token(dark, 'tn-accent')};`);
  });
});

describe('mark colours', () => {
  const css = read('index.css');
  const grab = (re: RegExp) => Object.fromEntries([...(re.exec(css)?.[1] ?? '').matchAll(/--([\w-]+):\s*([^;]+);/g)].map((x) => [x[1], x[2].trim()]));
  const light = grab(/@theme \{([\s\S]*?)\n\}/);
  const dark = { ...light, ...grab(/:root\[data-theme="dark"\] \{([\s\S]*?)\n\}/) };

  it.each(['color-tn-frame', 'color-tn-accent'])('%s stands out at 3:1 on paper and surface in both modes', (k) => {
    for (const t of [light, dark]) {
      expect(contrastRatio(t[k], t['color-paper'])).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(t[k], t['color-surface'])).toBeGreaterThanOrEqual(3);
    }
  });
});
