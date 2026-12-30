import { RowActions } from '../ui/RowActions';
import React, { useRef, useState } from 'react';
import { MENU_LANG_LABELS, MENU_LIMITS, countMenuItems, type Localized, type MenuLang } from '../../shared/qr/menu';
import { PROFILE_MAX_BYTES } from './constants';
import { Checkbox, ErrorText, TextArea, TextField, useFieldCtx } from './Field';
import {
  emptyMenuItem, emptyMenuSection, extraLanguages, menuFieldId,
  type MenuItemState, type MenuSectionState, type MenuState,
} from './menuState';
import { uploadMenuImage, UploadError } from './upload';
import { BusyMark } from '../ui/Spinner';

import { t } from '../../shared/i18n';
type SetMenu = (fn: (m: MenuState) => MenuState) => void;

function langSuffix(l: MenuLang): string {
  return l === 'mn' ? '' : ` (${MENU_LANG_LABELS[l]})`;
}

function move<T>(list: T[], i: number, dir: -1 | 1): T[] {
  const j = i + dir;
  if (j < 0 || j >= list.length) return list;
  const out = [...list];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

export function MenuEditor({
  uid,
  menu,
  onChange,
  onBusy,
}: {
  uid: string;
  menu: MenuState;
  onChange: SetMenu;
  onBusy: (key: string, busy: boolean) => void;
}) {
  const [announce, setAnnounce] = useState('');
  const { err } = useFieldCtx();
  const set = (patch: Partial<MenuState>) => onChange((m) => ({ ...m, ...patch }));
  const setIntro = (l: MenuLang, v: string) => onChange((m) => ({ ...m, intro: { ...m.intro, [l]: v } }));
  const langs = menu.languages;
  const total = countMenuItems(menu.sections);
  const full = total >= MENU_LIMITS.items;

  const toggleLang = (l: MenuLang, on: boolean) =>
    onChange((m) => ({ ...m, languages: on ? [...m.languages.filter((x) => x !== l), l] : m.languages.filter((x) => x !== l) }));

  const updateSection = (sid: string, fn: (s: MenuSectionState) => MenuSectionState) =>
    onChange((m) => ({ ...m, sections: m.sections.map((s) => (s.id === sid ? fn(s) : s)) }));

  const addSection = () => {
    const s = emptyMenuSection();
    onChange((m) => ({ ...m, sections: [...m.sections, s] }));
    setAnnounce(t('Шинэ ангилал нэмэгдлээ.'));
    requestAnimationFrame(() => document.getElementById(menuFieldId.sectionName(s.id))?.focus());
  };

  const removeSection = (i: number) => {
    onChange((m) => ({ ...m, sections: m.sections.filter((_, j) => j !== i) }));
    setAnnounce(t('{v}-р ангилал устлаа.', { v: i + 1 }));
    requestAnimationFrame(() => document.getElementById('m-add-section')?.focus());
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <TextField id={menuFieldId.name} label={t('Газрын нэр')} placeholder={t('Жишээ нь: Хангай ресторан')} value={menu.name} onChange={(name) => set({ name })} maxLength={MENU_LIMITS.name} />

      <fieldset className="cq-fieldset">
        <legend className="cq-legend">{t('Цэсний хэл')}</legend>
        <p className="hint" style={{ marginTop: 0 }}>
          {t('Монгол хэл үргэлж байна. Зочны утасны хэл цэсэнд байвал тэр хэлээр нээгдэнэ, үгүй бол монголоор.')}
        </p>
        <div className="cq-row">
          {extraLanguages().map((l) => (
            <Checkbox key={l} id={`m-lang-${l}`} checked={langs.includes(l)} onChange={(on) => toggleLang(l, on)}>
              {MENU_LANG_LABELS[l]}
            </Checkbox>
          ))}
        </div>
      </fieldset>

      {langs.map((l) => (
        <TextArea
          key={l}
          id={`m-intro-${l}`}
          label={t('Товч танилцуулга{langSuffix} (заавал биш)', { langSuffix: langSuffix(l) })}
          rows={2}
          maxLength={MENU_LIMITS.intro}
          value={menu.intro[l] ?? ''}
          onChange={(v) => setIntro(l, v)}
        />
      ))}

      <div className="cq-grid-220">
        <TextField id={menuFieldId.phone} label={t('Утас (заавал биш)')} type="tel" inputMode="tel" value={menu.phone} onChange={(phone) => set({ phone })} maxLength={MENU_LIMITS.phone} />
        <TextField id="m-hours" label={t('Цагийн хуваарь (заавал биш)')} placeholder={t('Өдөр бүр 10:00–22:00')} value={menu.hours} onChange={(hours) => set({ hours })} maxLength={MENU_LIMITS.hours} />
        <TextField id="m-address" label={t('Хаяг (заавал биш)')} value={menu.address} onChange={(address) => set({ address })} maxLength={MENU_LIMITS.address} />
        <div>
          <label className="lbl" htmlFor="m-color">
            {t('Үндсэн өнгө')}
          </label>
          <input id="m-color" type="color" className="cq-color" value={menu.theme_color} onChange={(e) => set({ theme_color: e.target.value })} />
        </div>
      </div>

      <p className="hint" id={menuFieldId.sections} tabIndex={-1} style={{ margin: 0 }}>
        {t('{total} / {items} хоол, {length} / {sections} ангилал', { total, items: MENU_LIMITS.items, length: menu.sections.length, sections: MENU_LIMITS.sections })}
      </p>
      <ErrorText id={menuFieldId.sections} error={err(menuFieldId.sections)} />

      {menu.sections.map((s, si) => (
        <SectionEditor
          key={s.id}
          uid={uid}
          index={si}
          count={menu.sections.length}
          section={s}
          langs={langs}
          canAddItem={!full}
          onChange={(fn) => updateSection(s.id, fn)}
          onMove={(dir) => {
            onChange((m) => ({ ...m, sections: move(m.sections, si, dir) }));
            setAnnounce(t('Ангилал {v}-р байрт шилжлээ.', { v: si + dir + 1 }));
          }}
          onRemove={() => removeSection(si)}
          onBusy={onBusy}
          announce={setAnnounce}
        />
      ))}

      <div>
        <button id="m-add-section" type="button" className="btn btn-s" onClick={addSection} disabled={menu.sections.length >= MENU_LIMITS.sections || full}>
          {t('+ Ангилал нэмэх')}
        </button>
      </div>
      <p aria-live="polite" className="sr-only">
        {announce}
      </p>
    </div>
  );
}

function LocalizedFields({
  idBase,
  label,
  value,
  langs,
  max,
  onChange,
  multiline = false,
  optional = false,
}: {
  idBase: string;
  label: string;
  value: Localized;
  langs: MenuLang[];
  max: number;
  onChange: (l: MenuLang, v: string) => void;
  multiline?: boolean;
  optional?: boolean;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {langs.map((l) => {
        // Mongolian is required, so its box carries the field's own id and error.
        const id = l === 'mn' ? idBase : `${idBase}-${l}`;
        const lbl = `${label}${langSuffix(l)}${optional || l !== 'mn' ? t(' (заавал биш)') : ''}`;
        const props = { id, label: lbl, value: value[l] ?? '', maxLength: max, onChange: (v: string) => onChange(l, v) };
        return multiline ? <TextArea key={l} rows={2} {...props} /> : <TextField key={l} {...props} />;
      })}
    </div>
  );
}

function SectionEditor({
  uid,
  index,
  count,
  section,
  langs,
  canAddItem,
  onChange,
  onMove,
  onRemove,
  onBusy,
  announce,
}: {
  uid: string;
  index: number;
  count: number;
  section: MenuSectionState;
  langs: MenuLang[];
  canAddItem: boolean;
  onChange: (fn: (s: MenuSectionState) => MenuSectionState) => void;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
  onBusy: (key: string, busy: boolean) => void;
  announce: (msg: string) => void;
}) {
  const updateItem = (iid: string, patch: Partial<MenuItemState>) =>
    onChange((s) => ({ ...s, items: s.items.map((it) => (it.id === iid ? { ...it, ...patch } : it)) }));

  const addItem = () => {
    const it = emptyMenuItem();
    onChange((s) => ({ ...s, items: [...s.items, it] }));
    announce(t('Шинэ хоол нэмэгдлээ.'));
    requestAnimationFrame(() => document.getElementById(menuFieldId.itemName(it.id))?.focus());
  };

  return (
    <fieldset className="card cq-fieldset" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <legend className="cq-sr">{t('{v}-р ангилал', { v: index + 1 })}</legend>
      <div className="row-head">
        <span className="cq-legend" style={{ margin: 0 }} aria-hidden="true">{t('{v}-р ангилал', { v: index + 1 })}</span>
        <RowActions name={t('{v}-р ангиллыг', { v: index + 1 })} index={index} count={count} onMove={onMove} onRemove={onRemove} />
      </div>
      <LocalizedFields
        idBase={menuFieldId.sectionName(section.id)}
        label={t('Ангиллын нэр')}
        value={section.name}
        langs={langs}
        max={MENU_LIMITS.sectionName}
        onChange={(l, v) => onChange((s) => ({ ...s, name: { ...s.name, [l]: v } }))}
      />

      {section.items.map((it, ii) => (
        <ItemEditor
          key={it.id}
          uid={uid}
          sectionIndex={index}
          index={ii}
          count={section.items.length}
          item={it}
          langs={langs}
          onChange={(patch) => updateItem(it.id, patch)}
          onMove={(dir) => {
            onChange((s) => ({ ...s, items: move(s.items, ii, dir) }));
            announce(t('Хоол {v}-р байрт шилжлээ.', { v: ii + dir + 1 }));
          }}
          onRemove={() => {
            onChange((s) => ({ ...s, items: s.items.filter((x) => x.id !== it.id) }));
            announce(t('{v}-р хоол устлаа.', { v: ii + 1 }));
          }}
          onBusy={onBusy}
        />
      ))}
      <div>
        <button type="button" className="btn btn-s" onClick={addItem} disabled={!canAddItem}>
          {t('+ Хоол нэмэх')}
        </button>
      </div>
    </fieldset>
  );
}

function ItemEditor({
  uid,
  sectionIndex,
  index,
  count,
  item,
  langs,
  onChange,
  onMove,
  onRemove,
  onBusy,
}: {
  uid: string;
  sectionIndex: number;
  index: number;
  count: number;
  item: MenuItemState;
  langs: MenuLang[];
  onChange: (patch: Partial<MenuItemState>) => void;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
  onBusy: (key: string, busy: boolean) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [imgError, setImgError] = useState('');
  const busyKey = `menu-img-${item.id}`;

  const pickImage = async (file: File | undefined) => {
    if (!file) return;
    setImgError('');
    setBusy(true);
    onBusy(busyKey, true);
    try {
      onChange({ image_url: await uploadMenuImage(uid, file, PROFILE_MAX_BYTES * 2) });
    } catch (e) {
      setImgError(e instanceof UploadError ? e.message : t('Зураг хуулахад алдаа гарлаа. Дахин оролдоно уу.'));
    } finally {
      setBusy(false);
      onBusy(busyKey, false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div style={{ borderTop: '1px solid var(--color-line)', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="row-head">
        <span className="lbl" style={{ margin: 0 }}>
          {sectionIndex + 1}.{index + 1}. {item.name.mn?.trim() || t('Шинэ хоол')}
        </span>
        <RowActions name={t('{v}.{v2} хоолыг', { v: sectionIndex + 1, v2: index + 1 })} index={index} count={count} onMove={onMove} onRemove={onRemove} />
      </div>
      <LocalizedFields
        idBase={menuFieldId.itemName(item.id)}
        label={t('Хоолны нэр')}
        value={item.name}
        langs={langs}
        max={MENU_LIMITS.itemName}
        onChange={(l, v) => onChange({ name: { ...item.name, [l]: v } })}
      />
      <LocalizedFields
        idBase={`m-i-${item.id}-desc`}
        label={t('Тайлбар')}
        value={item.description}
        langs={langs}
        max={MENU_LIMITS.itemDescription}
        multiline
        optional
        onChange={(l, v) => onChange({ description: { ...item.description, [l]: v } })}
      />
      <div className="cq-grid-220">
        <TextField
          id={menuFieldId.itemPrice(item.id)}
          label={t('Үнэ, ₮ (заавал биш)')}
          inputMode="numeric"
          placeholder="12500"
          value={item.price}
          onChange={(price) => onChange({ price })}
          maxLength={14}
        />
        <div style={{ display: 'flex', alignItems: 'flex-end' }}>
          <Checkbox id={`m-i-${item.id}-sold`} checked={item.sold_out} onChange={(sold_out) => onChange({ sold_out })}>
            {t('Дууссан')}
          </Checkbox>
        </div>
      </div>
      <div className="cq-row">
        {item.image_url ? (
          <img src={item.image_url} alt="" width={56} height={56} style={{ width: 56, height: 56, borderRadius: 8, objectFit: 'cover', border: '1px solid var(--color-line)' }} />
        ) : null}
        <button type="button" className="btn btn-s" onClick={() => fileRef.current?.click()} disabled={busy}>
          {busy && <BusyMark />}
          {busy ? t('Хуулж байна…') : item.image_url ? t('Зураг солих') : t('Зураг нэмэх')}
        </button>
        {item.image_url && !busy && (
          <button type="button" className="btn btn-s" onClick={() => onChange({ image_url: '' })}>
            {t('Зураг хасах')}
          </button>
        )}
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => pickImage(e.target.files?.[0])} />
      </div>
      {imgError && (
        <p role="alert" className="err" style={{ margin: 0 }}>
          {imgError}
        </p>
      )}
    </div>
  );
}
