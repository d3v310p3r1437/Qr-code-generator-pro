import React, { useId } from 'react';
import { useTheme, type ThemePref } from '../lib/theme';
import { Icon, type IconName } from './ui/icons';

import { t, translated } from '../shared/i18n';
export const THEME_OPTIONS: { value: ThemePref; label: string; icon: IconName }[] = translated([
  { value: 'system', label: 'Систем', icon: 'monitor' },
  { value: 'light', label: 'Цайвар', icon: 'sun' },
  { value: 'dark', label: 'Бараан', icon: 'moon' },
]);

/** Систем / Цайвар / Бараан as one row of radio buttons. The choice is kept on this device. */
export function ThemeSwitch({ label = t('Харагдах байдал'), compact = false, className = '' }: { label?: string; compact?: boolean; className?: string }) {
  const { pref, setPref } = useTheme();
  const name = useId();
  return (
    <div role="radiogroup" aria-label={label} className={`seg ${className}`}>
      {THEME_OPTIONS.map((o) => (
        <label key={o.value} className="seg-opt" title={compact ? o.label : undefined}>
          <input type="radio" name={name} value={o.value} checked={pref === o.value} onChange={() => setPref(o.value)} aria-label={compact ? o.label : undefined} />
          <span className={`seg-b ${compact ? 'seg-b-icon' : ''}`}>
            <Icon name={o.icon} size={compact ? 18 : 16} />
            {!compact && o.label}
          </span>
        </label>
      ))}
    </div>
  );
}

/** App-bar button that cycles Систем → Цайвар → Бараан. */
export function ThemeCycleButton({ className = 'appbar-icon' }: { className?: string }) {
  const { pref, theme, setPref } = useTheme();
  const i = THEME_OPTIONS.findIndex((o) => o.value === pref);
  const cur = THEME_OPTIONS[i] ?? THEME_OPTIONS[0];
  const next = THEME_OPTIONS[(i + 1) % THEME_OPTIONS.length];
  const shown = pref === 'system' ? (theme === 'dark' ? t('бараан') : t('цайвар')) : null;
  return (
    <button
      type="button"
      className={className}
      onClick={() => setPref(next.value)}
      aria-label={t('Харагдах байдал: {label}{v}. Дарвал «{label2}» болно.', { label: cur.label, v: shown ? t(' (одоо {shown})', { shown }) : '', label2: next.label })}
      title={t('Харагдах байдал: {label}', { label: cur.label })}
    >
      <Icon name={cur.icon} size={20} />
    </button>
  );
}
