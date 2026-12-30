import React, { useId, useState } from 'react';
import { getLang, isLang, LANG_NAMES, LANGS, t, type Lang } from '../shared/i18n';
import { changeLanguage } from '../lib/i18n';
import { Icon } from './ui/icons';

function useChange() {
  const [busy, setBusy] = useState(false);
  const onChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const next = e.target.value;
    if (!isLang(next) || next === getLang()) return;
    setBusy(true);
    void changeLanguage(next as Lang);
  };
  return { busy, onChange };
}

/** Language list for the settings page and the account sheet. Each language is named in itself. */
export function LanguageSelect({ className = '', hideLabel = false }: { className?: string; hideLabel?: boolean }) {
  const id = useId();
  const { busy, onChange } = useChange();
  return (
    <div className={`flex flex-col gap-1 ${className}`}>
      <label className={hideLabel ? 'sr-only' : 'lbl'} htmlFor={id}>{t('Хэл')}</label>
      <select id={id} className="in" value={getLang()} onChange={onChange} disabled={busy} aria-busy={busy || undefined}>
        {LANGS.map((l) => (
          <option key={l} value={l} lang={l}>{LANG_NAMES[l]}</option>
        ))}
      </select>
    </div>
  );
}

/** 🌐 Монгол ▾ on the sign-in page, top corner. */
export function LanguageCornerSelect() {
  const { busy, onChange } = useChange();
  return (
    <label className="lang-corner" title={t('Хэл')}>
      <Icon name="globe" size={18} />
      <span className="sr-only">{t('Хэл')}</span>
      <select value={getLang()} onChange={onChange} disabled={busy} aria-busy={busy || undefined}>
        {LANGS.map((l) => (
          <option key={l} value={l} lang={l}>{LANG_NAMES[l]}</option>
        ))}
      </select>
    </label>
  );
}
