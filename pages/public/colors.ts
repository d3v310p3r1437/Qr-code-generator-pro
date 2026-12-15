import { contrastRatio, parseHexColor } from '../../shared/qr/payloads';

const INK = '#15171C';
const WHITE = '#FFFFFF';

/** A colour string we can safely put in a style attribute: #rgb or #rrggbb. */
export function hex(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const v = value.trim();
  if (!parseHexColor(v)) return fallback;
  return v.startsWith('#') ? v : `#${v}`;
}

/**
 * Keeps a person's chosen text colour when it reads well on the background
 * (WCAG AA, 4.5:1); otherwise switches to ink or white, whichever is clearer.
 */
export function readable(fg: unknown, bg: string, min = 4.5): string {
  const f = hex(fg, '');
  if (f && contrastRatio(f, bg) >= min) return f;
  return contrastRatio(INK, bg) >= contrastRatio(WHITE, bg) ? INK : WHITE;
}
