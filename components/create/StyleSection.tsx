import React, { useEffect, useRef, useState } from 'react';
import { ApiError, apiFetch, mapError } from '../../lib/api';
import type { CornersStyle, DotsStyle, Me, QrStyle } from '../../lib/apiTypes';
import type { QrType } from '../../shared/qr/payloads';
import { CORNER_OPTIONS, DOT_OPTIONS, FALLBACK_CAPTIONS, LOGO_MAX_BYTES, PRESETS } from './constants';
import { Checkbox, Section, TileGroup } from './Field';
import { formatBytes } from './helpers';
import { uploadUserImage, UploadError } from './upload';
import { BusyMark } from '../ui/Spinner';

import { t } from '../../shared/i18n';
interface SavedStyle {
  id: string;
  name: string;
  fg: string;
  bg: string;
  dots: DotsStyle;
  corners: CornersStyle;
}

const storageKey = (uid: string) => `qr-styles:${uid}`;

function loadStyles(uid: string): SavedStyle[] {
  try {
    const raw = localStorage.getItem(storageKey(uid));
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? (list.filter((s) => s && typeof s.name === 'string' && typeof s.fg === 'string') as SavedStyle[]).slice(0, 30) : [];
  } catch {
    return [];
  }
}

export function StyleSection({
  me,
  type,
  title,
  style,
  setStyle,
  preset,
  setPreset,
  onBusy,
}: {
  me: Me;
  type: QrType;
  title: string;
  style: QrStyle;
  setStyle: (fn: (s: QrStyle) => QrStyle) => void;
  preset: string;
  setPreset: (p: string) => void;
  onBusy: (key: string, busy: boolean) => void;
}) {
  const set = (patch: Partial<QrStyle>) => setStyle((s) => ({ ...s, ...patch }));
  const [styles, setStyles] = useState<SavedStyle[]>(() => loadStyles(me.id));
  const [naming, setNaming] = useState(false);
  const [newName, setNewName] = useState('');
  const [storeError, setStoreError] = useState('');
  const [announce, setAnnounce] = useState('');

  const [logoOn, setLogoOn] = useState(!!style.logoSrc);
  const [logoInfo, setLogoInfo] = useState('');
  const [logoBusy, setLogoBusy] = useState(false);
  const [logoError, setLogoError] = useState('');
  const logoInput = useRef<HTMLInputElement>(null);

  const [captions, setCaptions] = useState<string[]>([]);
  const [capIdx, setCapIdx] = useState(-1);
  const [capBusy, setCapBusy] = useState(false);
  const [capNote, setCapNote] = useState('');

  useEffect(() => {
    // Suggestions depend on type and title, so ask again after they change.
    setCaptions([]);
    setCapIdx(-1);
  }, [type, title]);

  const persist = (next: SavedStyle[]) => {
    try {
      localStorage.setItem(storageKey(me.id), JSON.stringify(next));
      setStyles(next);
      setStoreError('');
      return true;
    } catch {
      setStoreError(t('Загварыг энэ хөтөч дээр хадгалж чадсангүй. Хөтчийн санах ой дүүрсэн байж магадгүй.'));
      return false;
    }
  };

  const saveStyle = () => {
    const name = newName.trim().slice(0, 40);
    if (!name) {
      document.getElementById('f-sname')?.focus();
      return;
    }
    const entry: SavedStyle = { id: crypto.randomUUID(), name, fg: style.fgColor, bg: style.bgColor, dots: style.dotsStyle, corners: style.cornersStyle };
    if (persist([...styles, entry])) {
      setNaming(false);
      setNewName('');
      setAnnounce(t('«{name}» загвар хадгалагдлаа.', { name }));
    }
  };

  const pickLogo = async (file: File | undefined) => {
    if (!file) return;
    setLogoError('');
    setLogoBusy(true);
    onBusy('logo', true);
    try {
      const url = await uploadUserImage(me.id, 'logos', file, LOGO_MAX_BYTES);
      set({ logoSrc: url, logoSize: style.logoSize ?? 18 });
      setLogoInfo(`${file.name}, ${formatBytes(file.size)}`);
    } catch (e) {
      setLogoError(e instanceof UploadError ? e.message : t('Лого хуулахад алдаа гарлаа. Дахин оролдоно уу.'));
    } finally {
      setLogoBusy(false);
      onBusy('logo', false);
      if (logoInput.current) logoInput.current.value = '';
    }
  };

  const nextCaption = async () => {
    if (captions.length) {
      const i = (capIdx + 1) % captions.length;
      setCapIdx(i);
      set({ caption: captions[i] });
      setAnnounce(t('Санал {v}: {v2}', { v: i + 1, v2: captions[i] }));
      return;
    }
    setCapBusy(true);
    setCapNote('');
    try {
      const res = await apiFetch<{ captions: string[] }>('/api/ai/caption', { method: 'POST', body: { type, ...(title.trim() ? { title: title.trim().slice(0, 120) } : {}) } });
      const list = (res?.captions ?? []).filter((c) => typeof c === 'string' && c.trim()).map((c) => c.trim().slice(0, 40));
      if (!list.length) throw new ApiError('ai_unavailable', 503, '');
      setCaptions(list);
      setCapIdx(0);
      set({ caption: list[0] });
      setAnnounce(t('Санал 1: {v}. Дахин дарвал дараагийн санал гарна.', { v: list[0] }));
    } catch (e) {
      if (e instanceof ApiError && (e.code === 'ai_unavailable' || e.status === 503)) {
        setCaptions(FALLBACK_CAPTIONS);
        setCapIdx(0);
        set({ caption: FALLBACK_CAPTIONS[0] });
        setCapNote(t('AI санал одоогоор ажиллахгүй байгаа тул бэлэн жишээ санал болголоо.'));
      } else setCapNote(mapError(e));
    } finally {
      setCapBusy(false);
    }
  };

  return (
    <Section id="s3" step={3} title={t('Харагдах байдал')} gap={22}>
      {styles.length > 0 && (
        <div>
          <p id="my-styles" style={{ fontWeight: 600, fontSize: 14, color: 'var(--color-ink-2)', marginBottom: 8 }}>
            {t('Миний загварууд')}
          </p>
          <ul aria-labelledby="my-styles" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {styles.map((st) => (
              <li key={st.id} className="cq-chip">
                <button
                  type="button"
                  className="cq-chip-main"
                  onClick={() => {
                    setStyle((s) => ({ ...s, fgColor: st.fg, bgColor: st.bg, dotsStyle: st.dots, cornersStyle: st.corners }));
                    setPreset('');
                    setAnnounce(t('«{name}» загварыг хэрэглэлээ.', { name: st.name }));
                  }}
                >
                  <span aria-hidden="true" className="cq-swatch-sm" style={{ background: st.fg, boxShadow: `0 0 0 3px ${st.bg}, 0 0 0 4px var(--color-line-strong)` }} />
                  {st.name}
                </button>
                <button
                  type="button"
                  className="cq-chip-x"
                  aria-label={t('«{name}» загварыг устгах', { name: st.name })}
                  onClick={() => {
                    if (persist(styles.filter((x) => x.id !== st.id))) setAnnounce(t('«{name}» загвар устлаа.', { name: st.name }));
                    document.getElementById('f-sstart')?.focus();
                  }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                    <path d="M18 6 6 18M6 6l12 12" />
                  </svg>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <fieldset className="cq-fieldset">
        <legend className="cq-legend">{t('Бэлэн өнгө')}</legend>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 8 }}>
          {PRESETS.map((p) => (
            <label className="opt" key={p.id}>
              <input
                type="radio"
                name="preset"
                checked={preset === p.id}
                onChange={() => {
                  setPreset(p.id);
                  set({ fgColor: p.fg, bgColor: p.bg });
                }}
              />
              <span className="opt-b" style={{ alignItems: 'center', padding: '10px 12px' }}>
                <span aria-hidden="true" style={{ width: 22, height: 22, borderRadius: 6, flex: 'none', background: p.fg, boxShadow: `0 0 0 4px ${p.bg}, 0 0 0 5px var(--color-line-strong)` }} />
                <span style={{ fontWeight: 600, fontSize: 14, marginLeft: 4 }}>{p.name}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="cq-grid-200">
        <ColorField id="c-fg" label={t('Кодын өнгө')} value={style.fgColor} onChange={(fgColor) => { set({ fgColor }); setPreset(''); }} />
        <ColorField id="c-bg" label={t('Дэвсгэр өнгө')} value={style.bgColor} onChange={(bgColor) => { set({ bgColor }); setPreset(''); }} />
      </div>

      <div className="cq-grid-240">
        <TileGroup legend={t('Цэгийн хэлбэр')} name="dots" value={style.dotsStyle} options={DOT_OPTIONS} onChange={(dotsStyle) => set({ dotsStyle })} />
        <TileGroup legend={t('Булангийн хэлбэр')} name="corners" value={style.cornersStyle} options={CORNER_OPTIONS} onChange={(cornersStyle) => set({ cornersStyle })} />
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <Checkbox
          checked={logoOn}
          onChange={(on) => {
            setLogoOn(on);
            if (!on) {
              set({ logoSrc: null });
              setLogoInfo('');
            }
          }}
        >
          <strong>{t('Төвд лого байрлуулах')}</strong>
        </Checkbox>
        {logoOn && (
          <div className="cq-panel">
            <div className="cq-row">
              <button type="button" className="btn btn-s" onClick={() => logoInput.current?.click()} disabled={logoBusy} aria-describedby="f-logo-file-h">
                {logoBusy && <BusyMark />}
                {logoBusy ? t('Хуулж байна…') : style.logoSrc ? t('Лого солих') : t('Лого сонгох')}
              </button>
              <span style={{ fontSize: 14, color: 'var(--color-ink-2)' }}>{logoInfo || (style.logoSrc ? t('Одоогийн лого') : t('Лого сонгоогүй байна'))}</span>
            </div>
            <input ref={logoInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => pickLogo(e.target.files?.[0])} />
            <p id="f-logo-file-h" className="hint" style={{ margin: 0 }}>
              {t('PNG, JPG эсвэл WEBP, 1 MB хүртэл. Тунгалаг дэвсгэртэй дөрвөлжин лого хамгийн сайн.')}
            </p>
            {logoError && (
              <p role="alert" className="err" style={{ margin: 0 }}>
                {logoError}
              </p>
            )}
            <div>
              <label className="lbl" htmlFor="f-logo">
                {t('Логоны хэмжээ: {v}%', { v: style.logoSize ?? 18 })}
              </label>
              <input
                id="f-logo"
                type="range"
                min={10}
                max={22}
                step={1}
                value={style.logoSize ?? 18}
                onChange={(e) => set({ logoSize: Number(e.target.value) })}
                aria-describedby="f-logo-h"
                aria-valuetext={t('{v} хувь', { v: style.logoSize ?? 18 })}
                style={{ width: '100%', accentColor: 'var(--color-primary)', minHeight: 44 }}
              />
              <p id="f-logo-h" className="hint" style={{ margin: 0 }}>
                {t('Лого нэмэхэд алдаа засах түвшин автоматаар хамгийн өндөр (H) болно. 22%-иас том лого уншигдахад саад болно.')}
              </p>
            </div>
          </div>
        )}
      </div>

      <div>
        <label className="lbl" htmlFor="f-cap">
          {t('Кодын доорх бичиг (заавал биш)')}
        </label>
        <div className="cq-row" style={{ gap: 8 }}>
          <input id="f-cap" className="in" value={style.caption ?? ''} onChange={(e) => set({ caption: e.target.value })} maxLength={40} style={{ flex: '1 1 240px' }} aria-describedby="f-cap-h" />
          <button type="button" className="btn btn-s" onClick={nextCaption} disabled={capBusy} aria-describedby="f-cap-h">
            {capBusy && <BusyMark />}
            {capBusy ? t('Санал авч байна…') : t('AI-аар санал авах')}
          </button>
        </div>
        <p id="f-cap-h" className="hint">
          {t('Жишээ нь: «Уншуулаад бүртгүүлээрэй». 40 тэмдэгт хүртэл. {length} / 40.', { length: (style.caption ?? '').length })}
        </p>
        {capNote && <p className="hint" role="status">{capNote}</p>}
      </div>

      <div>
        {!naming ? (
          <button type="button" id="f-sstart" className="btn btn-s" onClick={() => { setNaming(true); requestAnimationFrame(() => document.getElementById('f-sname')?.focus()); }}>
            {t('Одоогийн загварыг хадгалах')}
          </button>
        ) : (
          <div className="cq-row" style={{ alignItems: 'flex-end', gap: 8 }}>
            <div style={{ flex: '1 1 220px' }}>
              <label className="lbl" htmlFor="f-sname">
                {t('Загварын нэр')}
              </label>
              <input
                id="f-sname"
                className="in"
                value={newName}
                maxLength={40}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    saveStyle();
                  }
                }}
                placeholder={t('Жишээ нь: Байгууллагын хөх')}
              />
            </div>
            <button type="button" className="btn btn-p" onClick={saveStyle}>
              {t('Хадгалах')}
            </button>
            <button type="button" className="btn btn-s" onClick={() => { setNaming(false); setNewName(''); requestAnimationFrame(() => document.getElementById('f-sstart')?.focus()); }}>
              {t('Болих')}
            </button>
          </div>
        )}
        <p className="hint">{t('Өнгө, хэлбэрийг энэ хөтөч дээр хадгална. Лого, бичиг хадгалагдахгүй.')}</p>
        {storeError && (
          <p role="alert" className="err">
            {storeError}
          </p>
        )}
      </div>
      <p className="cq-sr" aria-live="polite">
        {announce}
      </p>
    </Section>
  );
}

function ColorField({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <label className="lbl" htmlFor={id}>
        {label}
      </label>
      <div className="cq-row" style={{ gap: 10 }}>
        <input id={id} type="color" className="cq-color" value={value} onChange={(e) => onChange(e.target.value)} />
        <span className="cq-mono" aria-hidden="true">
          {value.toUpperCase()}
        </span>
      </div>
    </div>
  );
}
