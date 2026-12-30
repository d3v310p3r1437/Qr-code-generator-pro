import React from 'react';
import { useBootHold } from '../../lib/bootSplash';

import { t } from '../../shared/i18n';
/*
 * «Уни туяа» loading mark, built on the Toono logo: the QR finder square stays
 * still, the 12 roof poles (уни) light up one after another around the roof ring.
 * Colours and motion live in index.css (.tn-*), so light/dark and
 * prefers-reduced-motion are handled there. index.html carries a static copy of
 * the same mark for the first paint; keep the two in step.
 *
 * Each pole is rotated by an SVG transform on its own <g>, and only the inner
 * path is animated. Never put the rotation on the animated element itself: CSS
 * transform-origin would then move its centre and the poles fly off the mark.
 */

/** One lap of the poles, in seconds. */
export const RAY_PERIOD_S = 1.2;

/** Angles (degrees) of `count` poles, evenly spaced from 12 o'clock clockwise. */
export function rayAngles(count: number): number[] {
  return Array.from({ length: count }, (_, i) => (360 / count) * i);
}

/** Negative delay so pole `i` is part-way through its fade: the lit pole walks clockwise. */
export function rayDelay(i: number, count: number): string {
  return `${Number(((-RAY_PERIOD_S * (count - i)) / count).toFixed(3))}s`;
}

const FRAME = 'M15 6H33A9 9 0 0 1 42 15V33A9 9 0 0 1 33 42H15A9 9 0 0 1 6 33V15A9 9 0 0 1 15 6Z';

/** The full mark (frame, 12 poles, ring and cross) in the theme's colours. */
export function ToonoMark({ size = 40 }: { size?: number }) {
  return (
    <svg className="tn-mark" width={size} height={size} viewBox="0 0 48 48" fill="none" strokeLinecap="round" aria-hidden="true" focusable="false">
      <path className="tn-frame" d={FRAME} strokeWidth={4} />
      {rayAngles(12).map((a, i) => (
        <g key={a} transform={`rotate(${a} 24 24)`}>
          <path className="tn-ray" d="M24 12.6V9.4" strokeWidth={2.2} style={{ animationDelay: rayDelay(i, 12) }} />
        </g>
      ))}
      <circle className="tn-ring" cx={24} cy={24} r={7.5} strokeWidth={3} />
      <path className="tn-ring" d="M19 24H29M24 19V29" strokeWidth={2.2} />
    </svg>
  );
}

/**
 * Small mark for busy buttons and status lines: 8 poles round a ring, drawn in
 * the text colour, so it fits any button. Decorative: the button's own text
 * ("Хадгалж байна…") says what is happening.
 */
export function BusyMark({ size = 16 }: { size?: number }) {
  return (
    <svg className="tn-mark tn-mini" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden="true" focusable="false">
      {rayAngles(8).map((a, i) => (
        <g key={a} transform={`rotate(${a} 12 12)`}>
          <path className="tn-ray" d="M12 6.2V2.8" strokeWidth={2.2} style={{ animationDelay: rayDelay(i, 8) }} />
        </g>
      ))}
      <circle cx={12} cy={12} r={3} strokeWidth={2.2} />
    </svg>
  );
}

/**
 * Loading indicator with a text label for screen readers. The mark fades in
 * after 0.4 s, so quick loads show nothing at all.
 */
export function Spinner({ label = t('Ачаалж байна…'), size = 40 }: { label?: string; size?: number }) {
  return (
    <span role="status" className="inline-flex items-center gap-3 text-ink-2">
      <span className="tn-wait inline-flex">
        <ToonoMark size={size} />
      </span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

/** Full-page loader. While the first-paint loading screen is still up, it keeps that screen up instead. */
export function PageLoader({ label }: { label?: string }) {
  useBootHold();
  return (
    <div className="min-h-[50vh] flex items-center justify-center">
      <Spinner label={label} size={56} />
    </div>
  );
}
