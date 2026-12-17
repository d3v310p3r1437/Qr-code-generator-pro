/**
 * Pure helpers for the multi-language menu type. Shared by the editor, the
 * server (what is saved) and the public page (what is shown), so all three
 * agree on languages, limits and how a price reads.
 */

export const MENU_LANGS = ['mn', 'en', 'zh', 'ru'] as const;
export type MenuLang = (typeof MENU_LANGS)[number];

/** Each language named in itself, as a switcher shows it. */
export const MENU_LANG_LABELS: Record<MenuLang, string> = {
  mn: 'Монгол',
  en: 'English',
  zh: '中文',
  ru: 'Русский',
};

export const MENU_LIMITS = {
  sections: 20,
  items: 200,
  name: 120,
  sectionName: 80,
  itemName: 80,
  itemDescription: 300,
  intro: 500,
  phone: 40,
  address: 300,
  hours: 200,
  /** Largest price, in tögrög. */
  price: 100_000_000,
} as const;

export type Localized = Partial<Record<MenuLang, string>>;

export interface MenuItem {
  id: string;
  name: Localized;
  description?: Localized;
  /** Whole tögrög; left out when the item has no price. */
  price?: number;
  image_url?: string;
  sold_out?: boolean;
}

export interface MenuSection {
  id: string;
  name: Localized;
  items: MenuItem[];
}

export interface MenuContent {
  name: string;
  intro?: Localized;
  phone?: string;
  address?: string;
  hours?: string;
  /** Mongolian always first. */
  languages: MenuLang[];
  theme_color?: string;
  sections: MenuSection[];
}

export function isMenuLang(v: unknown): v is MenuLang {
  return typeof v === 'string' && (MENU_LANGS as readonly string[]).includes(v);
}

/** Known languages only, no repeats, Mongolian first and always present. */
export function normalizeLanguages(list: unknown): MenuLang[] {
  const out: MenuLang[] = ['mn'];
  if (Array.isArray(list)) {
    for (const l of list) if (isMenuLang(l) && !out.includes(l)) out.push(l);
  }
  return out;
}

/**
 * Reads a price typed by a person: "12500", "12 500", "12,500", "12.500" or
 * "12500₮". Returns undefined for an empty box (no price) and null when it is
 * not a whole number of tögrög within the limit.
 */
export function parsePrice(input: string | number | null | undefined): number | null | undefined {
  if (input == null) return undefined;
  if (typeof input === 'number') {
    return Number.isInteger(input) && input >= 0 && input <= MENU_LIMITS.price ? input : null;
  }
  const raw = input.trim().replace(/₮|төг(рөг)?\.?$/i, '').trim();
  if (!raw) return undefined;
  if (!/^\d{1,3}([ ,.\u00a0]\d{3})*$|^\d+$/.test(raw)) return null;
  const n = Number(raw.replace(/[ ,.\u00a0]/g, ''));
  return Number.isSafeInteger(n) && n <= MENU_LIMITS.price ? n : null;
}

/** "12,500₮". Grouped by hand so every browser shows the same. */
export function formatPrice(n: number): string {
  const s = String(Math.round(Math.abs(n)));
  return `${s.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}₮`;
}

/** The text in `lang`, else Mongolian, else the first language that has one. */
export function localizedText(text: Localized | undefined, lang: MenuLang): string {
  if (!text) return '';
  const own = text[lang]?.trim();
  if (own) return own;
  const mn = text.mn?.trim();
  if (mn) return mn;
  for (const l of MENU_LANGS) {
    const v = text[l]?.trim();
    if (v) return v;
  }
  return '';
}

/**
 * The language to open a menu in: the first of the visitor's browser
 * languages that the menu has ("en-US" counts as "en"), else Mongolian.
 */
export function pickMenuLang(browserLangs: readonly string[] | undefined, available: readonly MenuLang[]): MenuLang {
  for (const tag of browserLangs ?? []) {
    const base = tag.toLowerCase().split(/[-_]/)[0];
    if (isMenuLang(base) && available.includes(base)) return base;
  }
  return available.includes('mn') || !available.length ? 'mn' : available[0];
}

export function countMenuItems(sections: readonly { items: readonly unknown[] }[]): number {
  return sections.reduce((n, s) => n + s.items.length, 0);
}

/** Every item picture a menu uses. */
export function menuImageUrls(content: unknown): Set<string> {
  const out = new Set<string>();
  const sections = (content as { sections?: unknown } | null)?.sections;
  if (!Array.isArray(sections)) return out;
  for (const s of sections) {
    const items = (s as { items?: unknown } | null)?.items;
    if (!Array.isArray(items)) continue;
    for (const it of items) {
      const url = (it as { image_url?: unknown } | null)?.image_url;
      if (typeof url === 'string' && url) out.add(url);
    }
  }
  return out;
}

type Obj = Record<string, unknown>;

function asObj(v: unknown): Obj {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {};
}

function cleanLocalized(v: unknown, max: number, langs: readonly MenuLang[]): Localized | undefined {
  const src = asObj(v);
  const out: Localized = {};
  for (const l of langs) {
    const t = src[l];
    if (typeof t === 'string' && t.trim()) out[l] = t.trim().slice(0, max);
  }
  return Object.keys(out).length ? out : undefined;
}

function cleanText(v: unknown, max: number): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined;
}

function httpsUrl(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  try {
    const u = new URL(v.trim());
    return u.protocol === 'https:' && !u.username && !u.password ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * What a public menu page may show: known fields only, within the limits,
 * https pictures only. Safe on rows saved by older code or edited by hand.
 */
export function sanitizeMenu(src: unknown): MenuContent {
  const o = asObj(src);
  const languages = normalizeLanguages(o.languages);
  const out: MenuContent = { name: cleanText(o.name, MENU_LIMITS.name) ?? '', languages, sections: [] };
  const intro = cleanLocalized(o.intro, MENU_LIMITS.intro, languages);
  if (intro) out.intro = intro;
  const phone = cleanText(o.phone, MENU_LIMITS.phone);
  if (phone) out.phone = phone;
  const address = cleanText(o.address, MENU_LIMITS.address);
  if (address) out.address = address;
  const hours = cleanText(o.hours, MENU_LIMITS.hours);
  if (hours) out.hours = hours;
  if (typeof o.theme_color === 'string' && /^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(o.theme_color)) out.theme_color = o.theme_color;

  let budget: number = MENU_LIMITS.items;
  const sections = Array.isArray(o.sections) ? o.sections.slice(0, MENU_LIMITS.sections) : [];
  sections.forEach((rawSection, si) => {
    const s = asObj(rawSection);
    const items: MenuItem[] = [];
    const rawItems = Array.isArray(s.items) ? s.items : [];
    rawItems.forEach((rawItem, ii) => {
      if (budget <= 0) return;
      const it = asObj(rawItem);
      const name = cleanLocalized(it.name, MENU_LIMITS.itemName, languages);
      if (!name) return;
      budget--;
      const item: MenuItem = { id: cleanText(it.id, 64) ?? `i${si}-${ii}`, name };
      const description = cleanLocalized(it.description, MENU_LIMITS.itemDescription, languages);
      if (description) item.description = description;
      const price = typeof it.price === 'number' ? parsePrice(it.price) : undefined;
      if (typeof price === 'number') item.price = price;
      const img = httpsUrl(it.image_url);
      if (img) item.image_url = img;
      if (it.sold_out === true) item.sold_out = true;
      items.push(item);
    });
    const name = cleanLocalized(s.name, MENU_LIMITS.sectionName, languages);
    if (!name && !items.length) return;
    out.sections.push({ id: cleanText(s.id, 64) ?? `s${si}`, name: name ?? {}, items });
  });
  return out;
}
