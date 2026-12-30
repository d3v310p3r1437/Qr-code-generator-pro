import React, { useId } from 'react';
import { FOLDER_MAX, TAGS_MAX, UTM_MEDIUM_HINTS, UTM_SOURCE_HINTS, applyUtm, readUtm, type UtmKey } from '../../shared/qr/organize';
import { TextField } from './Field';
import type { OrganizeState } from './organize';

import { t, translated } from '../../shared/i18n';
/** Folder and tags: only the owner sees them, to find codes in the list. */
export function OrganizeFields({ org, setOrg }: { org: OrganizeState; setOrg: React.Dispatch<React.SetStateAction<OrganizeState>> }) {
  return (
    <div className="cq-grid-220">
      <TextField
        id="f-folder"
        label={t('Хавтас (заавал биш)')}
        placeholder={t('Жишээ нь: 1-р салбар')}
        value={org.folder}
        maxLength={FOLDER_MAX + 20}
        onChange={(folder) => setOrg((o) => ({ ...o, folder }))}
      />
      <TextField
        id="f-tags"
        label={t('Шошго (заавал биш)')}
        placeholder={t('кафе, зун, постер')}
        value={org.tags}
        onChange={(tags) => setOrg((o) => ({ ...o, tags }))}
        hint={t('Таслалаар тусгаарлана, {TAGS_MAX} хүртэл. Жагсаалтаас хайж шүүхэд хэрэгтэй, зөвхөн танд харагдана.', { TAGS_MAX })}
      />
    </div>
  );
}

const FIELDS: { key: UtmKey; label: string; hints: readonly string[]; placeholder: string }[] = translated([
  { key: 'utm_source', label: 'Эх сурвалж (utm_source)', hints: UTM_SOURCE_HINTS, placeholder: 'poster' },
  { key: 'utm_medium', label: 'Суваг (utm_medium)', hints: UTM_MEDIUM_HINTS, placeholder: 'qr' },
  { key: 'utm_campaign', label: 'Кампанит ажил (utm_campaign)', hints: [], placeholder: 'zuny-hyamdral' },
]);

/**
 * UTM tags for a web link: written straight into the address, so Google
 * Analytics and similar tools see which poster or flyer a visit came from.
 */
export function UtmFields({ url, onChange }: { url: string; onChange: (url: string) => void }) {
  const id = useId();
  const utm = readUtm(url);
  const usable = applyUtm(url, {}) !== null;
  const has = Object.keys(utm).length > 0;
  return (
    <details className="cq-fieldset" open={has || undefined}>
      <summary className="lbl" style={{ cursor: 'pointer' }}>
        {t('UTM шошго нэмэх (заавал биш)')}
      </summary>
      <p className="hint" id={`${id}-h`}>
        {t('Хаягийн ард нэмэгдэж, Google Analytics зэрэгт аль постер, тараах хуудаснаас орж ирснийг харуулна.{v}', { v: !usable && t(' Эхлээд зөв вэб хаяг бичнэ үү.') })}
      </p>
      <div className="cq-grid-220">
        {FIELDS.map((f) => (
          <div key={f.key}>
            <TextField
              id={`f-${f.key}`}
              label={f.label}
              placeholder={f.placeholder}
              value={utm[f.key] ?? ''}
              disabled={!usable}
              list={f.hints.length ? `${id}-${f.key}` : undefined}
              maxLength={100}
              onChange={(v) => onChange(applyUtm(url, { [f.key]: v }) ?? url)}
            />
            {f.hints.length > 0 && (
              <datalist id={`${id}-${f.key}`}>
                {f.hints.map((h) => (
                  <option key={h} value={h} />
                ))}
              </datalist>
            )}
          </div>
        ))}
      </div>
    </details>
  );
}
