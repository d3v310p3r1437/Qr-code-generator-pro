/**
 * Editor state for the menu type, and the pure steps between it and what
 * the server stores. Kept apart from helpers.ts so it can be tested alone.
 */
import {
  MENU_LANGS, MENU_LIMITS, countMenuItems, isMenuLang, normalizeLanguages, parsePrice,
  type Localized, type MenuContent, type MenuItem, type MenuLang,
} from '../../shared/qr/menu';
import { normalizePhone } from '../../shared/qr/payloads';

import { t } from '../../shared/i18n';
export type FieldErrors = Record<string, string>;

export interface MenuItemState {
  id: string;
  name: Localized;
  description: Localized;
  /** As typed, so "12 500" stays as the person wrote it until saved. */
  price: string;
  image_url: string;
  sold_out: boolean;
}

export interface MenuSectionState {
  id: string;
  name: Localized;
  items: MenuItemState[];
}

export interface MenuState {
  name: string;
  intro: Localized;
  phone: string;
  address: string;
  hours: string;
  languages: MenuLang[];
  theme_color: string;
  sections: MenuSectionState[];
}

export const DEFAULT_MENU_COLOR = '#B4442C';

export function newId(prefix: string): string {
  return `${prefix}${crypto.randomUUID().slice(0, 8)}`;
}

export function emptyMenuItem(): MenuItemState {
  return { id: newId('i'), name: {}, description: {}, price: '', image_url: '', sold_out: false };
}

export function emptyMenuSection(): MenuSectionState {
  return { id: newId('s'), name: {}, items: [emptyMenuItem()] };
}

export function emptyMenu(): MenuState {
  return {
    name: '', intro: {}, phone: '', address: '', hours: '', languages: ['mn'], theme_color: DEFAULT_MENU_COLOR,
    sections: [{ id: 's1', name: { mn: t('Үндсэн хоол') }, items: [{ ...emptyMenuItem(), id: 'i1' }] }],
  };
}

/** Field ids, shared with the editor so errors land beside their boxes. */
export const menuFieldId = {
  name: 'm-name',
  phone: 'm-phone',
  sections: 'm-sections',
  sectionName: (sid: string) => `m-s-${sid}-name`,
  itemName: (iid: string) => `m-i-${iid}-name`,
  itemPrice: (iid: string) => `m-i-${iid}-price`,
};

function cleanLocalized(v: Localized, langs: readonly MenuLang[]): Localized | undefined {
  const out: Localized = {};
  for (const l of langs) {
    const t = v[l]?.trim();
    if (t) out[l] = t;
  }
  return Object.keys(out).length ? out : undefined;
}

export interface BuiltMenu {
  content: MenuContent | null;
  errors: FieldErrors;
}

/** Validates the editor state and builds what is sent to the server. */
export function buildMenu(m: MenuState): BuiltMenu {
  const errors: FieldErrors = {};
  const languages = normalizeLanguages(m.languages);
  const name = m.name.trim();
  if (!name) errors[menuFieldId.name] = t('Газрын нэрийг бичнэ үү.');
  const phone = m.phone.trim() ? normalizePhone(m.phone) : '';
  if (phone === null) errors[menuFieldId.phone] = t('Утасны дугаар буруу байна.');
  if (!m.sections.length) errors[menuFieldId.sections] = t('Дор хаяж нэг ангилал нэмнэ үү.');
  else if (countMenuItems(m.sections) > MENU_LIMITS.items) {
    errors[menuFieldId.sections] = t('Цэсэнд {items}-аас олон хоол оруулах боломжгүй.', { items: MENU_LIMITS.items });
  }

  const sections: MenuContent['sections'] = [];
  m.sections.forEach((s, si) => {
    const sectionName = cleanLocalized(s.name, languages);
    if (!sectionName?.mn) errors[menuFieldId.sectionName(s.id)] = t('{v}-р ангиллын нэрийг монголоор бичнэ үү.', { v: si + 1 });
    const items: MenuItem[] = [];
    s.items.forEach((it, ii) => {
      const itemName = cleanLocalized(it.name, languages);
      if (!itemName?.mn) errors[menuFieldId.itemName(it.id)] = t('{v}-р ангиллын {v2}-р хоолны нэрийг монголоор бичнэ үү.', { v: si + 1, v2: ii + 1 });
      const price = parsePrice(it.price);
      if (price === null) errors[menuFieldId.itemPrice(it.id)] = t('Үнийг бүхэл тоогоор бичнэ үү. Жишээ нь: 12500');
      const item: MenuItem = { id: it.id, name: itemName ?? {} };
      const description = cleanLocalized(it.description, languages);
      if (description) item.description = description;
      if (typeof price === 'number') item.price = price;
      if (it.image_url) item.image_url = it.image_url;
      if (it.sold_out) item.sold_out = true;
      items.push(item);
    });
    sections.push({ id: s.id, name: sectionName ?? {}, items });
  });

  if (Object.keys(errors).length) return { content: null, errors };
  const content: MenuContent = { name, languages, sections };
  const intro = cleanLocalized(m.intro, languages);
  if (intro) content.intro = intro;
  if (phone) content.phone = phone;
  if (m.address.trim()) content.address = m.address.trim();
  if (m.hours.trim()) content.hours = m.hours.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(m.theme_color)) content.theme_color = m.theme_color;
  return { content, errors };
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function localizedFrom(v: unknown): Localized {
  const out: Localized = {};
  if (v && typeof v === 'object') {
    for (const [k, t] of Object.entries(v as Record<string, unknown>)) {
      if (isMenuLang(k) && typeof t === 'string') out[k] = t;
    }
  }
  return out;
}

/** Editor state from a saved row's content. */
export function menuFromContent(raw: unknown): MenuState {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const sections = Array.isArray(o.sections) ? o.sections : [];
  return {
    name: str(o.name),
    intro: localizedFrom(o.intro),
    phone: str(o.phone),
    address: str(o.address),
    hours: str(o.hours),
    languages: normalizeLanguages(o.languages),
    theme_color: /^#[0-9a-fA-F]{6}$/.test(str(o.theme_color)) ? str(o.theme_color) : DEFAULT_MENU_COLOR,
    sections: sections
      .filter((s): s is Record<string, unknown> => !!s && typeof s === 'object')
      .map((s, si) => ({
        id: str(s.id) || `s${si}`,
        name: localizedFrom(s.name),
        items: (Array.isArray(s.items) ? s.items : [])
          .filter((it): it is Record<string, unknown> => !!it && typeof it === 'object')
          .map((it, ii) => ({
            id: str(it.id) || `i${si}-${ii}`,
            name: localizedFrom(it.name),
            description: localizedFrom(it.description),
            price: typeof it.price === 'number' ? String(it.price) : '',
            image_url: str(it.image_url),
            sold_out: it.sold_out === true,
          })),
      })),
  };
}

/** Other languages the menu can add, in the fixed order. */
export function extraLanguages(): MenuLang[] {
  return MENU_LANGS.filter((l) => l !== 'mn');
}
