import { RowActions } from '../ui/RowActions';
import React, { useRef, useState } from 'react';
import type { BioLink } from '../../lib/apiTypes';
import { contrastRatio } from '../../shared/qr/payloads';
import { PROFILE_MAX_BYTES } from './constants';
import { TextArea, TextField, useFieldCtx, describedBy, ErrorText } from './Field';
import type { BioState } from './helpers';
import { uploadUserImage, UploadError } from './upload';
import { BusyMark } from '../ui/Spinner';

import { t, translated } from '../../shared/i18n';
const MAX_LINKS = 20;

const COLORS: { key: keyof BioState; label: string }[] = translated([
  { key: 'theme_color', label: 'Толгойн өнгө' },
  { key: 'background_color', label: 'Дэвсгэр өнгө' },
  { key: 'text_color', label: 'Текстийн өнгө' },
  { key: 'button_color', label: 'Товчны өнгө' },
  { key: 'button_text_color', label: 'Товчны текстийн өнгө' },
]);

export function BioEditor({
  type,
  uid,
  bio,
  onChange,
  onBusy,
}: {
  type: 'bio' | 'mini_web_contact';
  uid: string;
  bio: BioState;
  onChange: (fn: (b: BioState) => BioState) => void;
  onBusy: (key: string, busy: boolean) => void;
}) {
  const set = (patch: Partial<BioState>) => onChange((b) => ({ ...b, ...patch }));
  const fileRef = useRef<HTMLInputElement>(null);
  const [imgBusy, setImgBusy] = useState(false);
  const [imgError, setImgError] = useState('');
  const [announce, setAnnounce] = useState('');

  const pickImage = async (file: File | undefined) => {
    if (!file) return;
    setImgError('');
    setImgBusy(true);
    onBusy('bio-image', true);
    try {
      const url = await uploadUserImage(uid, 'bio', file, PROFILE_MAX_BYTES);
      set({ profile_image_url: url });
    } catch (e) {
      setImgError(e instanceof UploadError ? e.message : t('Зураг хуулахад алдаа гарлаа. Дахин оролдоно уу.'));
    } finally {
      setImgBusy(false);
      onBusy('bio-image', false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const addLink = () => {
    const id = crypto.randomUUID().slice(0, 8);
    onChange((b) => ({ ...b, links: [...b.links, { id, label: '', url: '', icon: 'globe' }] }));
    setAnnounce(t('Шинэ холбоос нэмэгдлээ.'));
    requestAnimationFrame(() => document.getElementById(`b-link-${id}-label`)?.focus());
  };
  const updateLink = (id: string, patch: Partial<BioLink>) => onChange((b) => ({ ...b, links: b.links.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));
  const removeLink = (i: number) => {
    onChange((b) => ({ ...b, links: b.links.filter((_, j) => j !== i) }));
    setAnnounce(t('{v}-р холбоос устлаа.', { v: i + 1 }));
    requestAnimationFrame(() => document.getElementById('b-add-link')?.focus());
  };
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    onChange((b) => {
      if (j < 0 || j >= b.links.length) return b;
      const links = [...b.links];
      [links[i], links[j]] = [links[j], links[i]];
      return { ...b, links };
    });
    setAnnounce(t('Холбоос {v}-р байрт шилжлээ.', { v: j + 1 }));
    requestAnimationFrame(() => document.getElementById(`b-link-${dir < 0 ? 'up' : 'down'}-${j}`)?.focus());
  };

  const textCr = contrastRatio(bio.text_color || '#15171C', bio.background_color || '#F4F5F7');
  const btnCr = contrastRatio(bio.button_text_color || '#15171C', bio.button_color || '#FFFFFF');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="cq-row">
        {bio.profile_image_url ? (
          <img src={bio.profile_image_url} alt="" width={64} height={64} style={{ width: 64, height: 64, borderRadius: '50%', objectFit: 'cover', border: '1px solid var(--color-line)' }} />
        ) : (
          <span aria-hidden="true" style={{ width: 64, height: 64, borderRadius: '50%', background: 'var(--color-paper)', border: '1px dashed var(--color-field)' }} />
        )}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span className="lbl" style={{ margin: 0 }} id="b-img-l">
            {t('Профайл зураг (заавал биш)')}
          </span>
          <div className="cq-row">
            <button type="button" className="btn btn-s" onClick={() => fileRef.current?.click()} disabled={imgBusy} aria-describedby="b-img-h b-img-l">
              {imgBusy && <BusyMark />}
              {imgBusy ? t('Хуулж байна…') : bio.profile_image_url ? t('Зураг солих') : t('Зураг сонгох')}
            </button>
            {bio.profile_image_url && !imgBusy && (
              <button type="button" className="btn btn-s" onClick={() => set({ profile_image_url: '' })}>
                {t('Зураг хасах')}
              </button>
            )}
          </div>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => pickImage(e.target.files?.[0])} />
          <p id="b-img-h" className="hint" style={{ margin: 0 }}>
            {t('PNG, JPG эсвэл WEBP, 2 MB хүртэл.')}
          </p>
          {imgError && (
            <p role="alert" className="err" style={{ margin: 0 }}>
              {imgError}
            </p>
          )}
        </div>
      </div>

      <TextField id="b-name" label={t('Нэр эсвэл байгууллага')} placeholder={t('Жишээ нь: Хангай Кофе')} value={bio.name} onChange={(name) => set({ name })} maxLength={120} />
      <div className="cq-grid-220">
        <TextField id="b-position" label={t('Албан тушаал (заавал биш)')} value={bio.position ?? ''} onChange={(position) => set({ position })} />
        <TextField id="b-company" label={t('Байгууллага (заавал биш)')} value={bio.company ?? ''} onChange={(company) => set({ company })} />
      </div>
      <TextArea id="b-bio" label={t('Товч танилцуулга')} rows={2} maxLength={500} value={bio.bio ?? ''} onChange={(v) => set({ bio: v })} />

      {type === 'mini_web_contact' && (
        <fieldset className="cq-fieldset">
          <legend className="cq-legend">{t('Харилцагчаар хадгалагдах мэдээлэл')}</legend>
          <div className="cq-grid-220">
            <TextField id="b-phone" label={t('Утас')} type="tel" inputMode="tel" autoComplete="tel" value={bio.phone ?? ''} onChange={(phone) => set({ phone })} />
            <TextField id="b-personalPhone" label={t('Гар утас (заавал биш)')} type="tel" inputMode="tel" value={bio.personalPhone ?? ''} onChange={(personalPhone) => set({ personalPhone })} />
            <TextField id="b-email" label={t('Имэйл')} type="email" inputMode="email" autoComplete="email" value={bio.email ?? ''} onChange={(email) => set({ email })} />
            <TextField id="b-website" label={t('Вэб хаяг (заавал биш)')} type="url" inputMode="url" value={bio.website ?? ''} onChange={(website) => set({ website })} />
            <TextField id="b-address" className="cq-span-all" label={t('Хаяг (заавал биш)')} value={bio.address ?? ''} onChange={(address) => set({ address })} />
          </div>
        </fieldset>
      )}

      <fieldset className="cq-fieldset">
        <legend className="cq-legend">{t('Холбоосууд')}</legend>
        <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {bio.links.map((l, i) => (
            <li key={l.id} className="cq-link-row">
              <LinkInput id={`b-link-${l.id}-label`} label={t('{v}. Товчны нэр', { v: i + 1 })} placeholder={t('Цэс үзэх')} value={l.label} onChange={(label) => updateLink(l.id, { label })} />
              <LinkInput id={`b-link-${l.id}-url`} label={t('Холбоос, утас эсвэл имэйл')} placeholder="example.mn/tses" value={l.url} onChange={(url) => updateLink(l.id, { url })} inputMode="url" />
              <div style={{ alignSelf: 'end' }}>
                <RowActions name={t('{v}-р холбоосыг', { v: i + 1 })} index={i} count={bio.links.length} onMove={(d) => move(i, d)} ids={{ up: `b-link-up-${i}`, down: `b-link-down-${i}` }} onRemove={() => removeLink(i)} />
              </div>
            </li>
          ))}
        </ol>
        <button type="button" id="b-add-link" className="btn btn-s" style={{ alignSelf: 'flex-start', marginTop: bio.links.length ? 12 : 0 }} onClick={addLink} disabled={bio.links.length >= MAX_LINKS}>
          {t('Холбоос нэмэх')}
        </button>
        <p className="hint">
          {type === 'mini_web_contact'
            ? t('Хуудсан дээр «Харилцагчаар хадгалах» товч гарна. Сошиал хаяг, цэс, байршил зэрэг холбоосыг энд нэмнэ.')
            : t('Сошиал хаяг, цэс, байршил зэрэг холбоосыг нэмнэ. Утас эсвэл имэйл бичвэл залгах, бичих товч болно.')}
        </p>
        <p className="cq-sr" aria-live="polite">
          {announce}
        </p>
      </fieldset>

      <fieldset className="cq-fieldset">
        <legend className="cq-legend">{t('Хуудасны өнгө')}</legend>
        <div className="cq-grid-160">
          {COLORS.map((col) => (
            <div key={col.key}>
              <label className="lbl" htmlFor={`b-c-${col.key}`}>
                {col.label}
              </label>
              <div className="cq-row" style={{ gap: 10 }}>
                <input id={`b-c-${col.key}`} type="color" className="cq-color" value={(bio[col.key] as string) || '#000000'} onChange={(e) => set({ [col.key]: e.target.value } as Partial<BioState>)} />
                <span className="cq-mono">{String(bio[col.key] || '').toUpperCase()}</span>
              </div>
            </div>
          ))}
        </div>
        {(textCr < 4.5 || btnCr < 4.5) && (
          <p className="cq-alert cq-alert-warn" style={{ marginTop: 12 }}>
            {t('{v}{v2}4,5:1-ээс багагүй ялгаатай өнгө сонговол хүн бүр уншина.', { v: textCr < 4.5 ? t('Текст дэвсгэр дээр сул харагдана ({v}:1). ', { v: textCr.toFixed(1).replace('.', ',') }) : '', v2: btnCr < 4.5 ? t('Товчны текст сул харагдана ({v}:1). ', { v: btnCr.toFixed(1).replace('.', ',') }) : '' })}
          </p>
        )}
      </fieldset>
    </div>
  );
}

function LinkInput({ id, label, value, onChange, placeholder, inputMode }: { id: string; label: string; value: string; onChange: (v: string) => void; placeholder?: string; inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'] }) {
  const { err, touch } = useFieldCtx();
  const error = err(id);
  return (
    <div style={{ minWidth: 0 }}>
      <label className="lbl" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="in"
        value={value}
        placeholder={placeholder}
        inputMode={inputMode}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => touch(id)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(error && `${id}-e`)}
      />
      <ErrorText id={id} error={error} />
    </div>
  );
}
