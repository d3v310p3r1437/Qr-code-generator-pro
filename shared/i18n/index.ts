/**
 * Languages of the interface: Mongolian (the source), English, Russian, Korean.
 *
 * Every text in the code is written in Mongolian and passed through `t()`.
 * The Mongolian text is the key: the other languages map it to their own
 * wording in shared/i18n/locales/{en,ru,ko}.ts. A missing translation shows
 * the Mongolian text, so nothing ever breaks.
 *
 * Placeholders: `{name}` is replaced by `vars.name`. Numbers are grouped for
 * the language (1 284 / 1,284). `{name:abl}` adds the Mongolian ablative
 * suffix in Mongolian ("10-аас") and is a plain number in other languages.
 *
 * The server always answers in Mongolian. `tr()` translates such a message on
 * the client: an exact match first, then the templates that have placeholders.
 */
export type Lang = 'mn' | 'en' | 'ru' | 'ko';
export type Dict = Readonly<Record<string, string>>;

export const LANGS: readonly Lang[] = ['mn', 'en', 'ru', 'ko'];
export const DEFAULT_LANG: Lang = 'mn';
export const LANG_KEY = 'qr-lang';

/** Each language in its own name. */
export const LANG_NAMES: Readonly<Record<Lang, string>> = { mn: 'Монгол', en: 'English', ru: 'Русский', ko: '한국어' };
export const LANG_SHORT: Readonly<Record<Lang, string>> = { mn: 'МН', en: 'EN', ru: 'RU', ko: 'KO' };
const LOCALES: Readonly<Record<Lang, string>> = { mn: 'mn-MN', en: 'en-US', ru: 'ru-RU', ko: 'ko-KR' };

export function isLang(v: unknown): v is Lang {
  return typeof v === 'string' && (LANGS as readonly string[]).includes(v);
}

/** First supported language in a browser's list ("ko-KR", "en"); Mongolian when none is. */
export function detectLang(list: readonly (string | null | undefined)[]): Lang {
  for (const tag of list) {
    const primary = String(tag ?? '').trim().toLowerCase().split(/[-_]/)[0];
    if (isLang(primary)) return primary;
  }
  return DEFAULT_LANG;
}

let current: Lang = DEFAULT_LANG;
let dict: Dict | null = null;
let patterns: { re: RegExp; names: string[]; key: string }[] | null = null;

/** Sets the language and its dictionary (null for Mongolian). */
export function setLanguage(lang: Lang, dictionary: Dict | null): void {
  current = lang;
  dict = lang === 'mn' ? null : dictionary;
  patterns = null;
}

export function getLang(): Lang {
  return current;
}

/** BCP 47 locale of the current language, for Intl. */
export function locale(lang: Lang = current): string {
  return LOCALES[lang];
}

/** 1 284 in Mongolian and Russian, 1,284 in English and Korean. */
export function fmtNum(n: number | null | undefined, lang: Lang = current): string {
  const s = String(Math.round(n ?? 0));
  const sep = lang === 'en' || lang === 'ko' ? ',' : ' ';
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
}

const ABL_DIGIT = ['', 'ээс', 'оос', 'аас', 'өөс', 'аас', 'аас', 'оос', 'аас', 'өөс'];
// 10 арав→арваас, 20 хорь→хориос, 30 гуч→гучаас, 40 дөч→дөчөөс, 50 тавь→тавиас,
// 60 жар→жараас, 70 дал→далаас, 80 ная→наяас, 90 ер→ерөөс.
const ABL_TENS = ['', 'аас', 'иос', 'аас', 'өөс', 'иас', 'аас', 'аас', 'аас', 'өөс'];

/**
 * The Mongolian ablative suffix ("-аас/-ээс/-оос/-өөс") of a number, which
 * follows the vowel of the last spoken word: 20-иос, 10-аас, 4-өөс, 1-ээс.
 */
export function ablSuffix(n: number): string {
  const v = Math.abs(Math.round(n));
  if (v === 0) return 'ээс';
  if (v % 10) return ABL_DIGIT[v % 10];
  if (v % 100) return ABL_TENS[(v % 100) / 10];
  // 100 зуу→зуугаас, 1000 мянга→мянгаас.
  if (v % 1000) return 'гаас';
  return 'аас';
}

export type Vars = Readonly<Record<string, unknown>>;

function formatValue(value: unknown, mod: string | undefined, lang: Lang): string {
  if (mod === 'abl') {
    const n = Number(value);
    return lang === 'mn' && Number.isFinite(n) ? `${fmtNum(n, lang)}-${ablSuffix(n)}` : typeof value === 'number' ? fmtNum(value, lang) : String(value ?? '');
  }
  if (typeof value === 'number') return Number.isInteger(value) ? fmtNum(value, lang) : String(value);
  return String(value ?? '');
}

/** Fills `{name}` and `{name:abl}` placeholders. */
export function format(template: string, vars?: Vars, lang: Lang = current): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)(?::(\w+))?\}/g, (whole, name: string, mod: string | undefined) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? formatValue(vars[name], mod, lang) : whole,
  );
}

/** The text in the current language, with placeholders filled. */
export function t(text: string, vars?: Vars): string {
  const found = dict ? dict[text] : undefined;
  return format(found ?? text, vars);
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function compilePatterns(d: Dict) {
  const out: { re: RegExp; names: string[]; key: string }[] = [];
  for (const key of Object.keys(d)) {
    if (!key.includes('{')) continue;
    const names: string[] = [];
    const parts = key.split(/\{(\w+)(?::\w+)?\}/);
    if (parts.length < 2) continue;
    let src = '';
    parts.forEach((part, i) => {
      if (i % 2) {
        names.push(part);
        src += '([\\s\\S]+?)';
      } else src += escapeRe(part);
    });
    out.push({ re: new RegExp(`^${src}$`), names, key });
  }
  // Longer templates first, so the most specific one wins.
  out.sort((a, b) => b.key.length - a.key.length);
  return out;
}

/**
 * Translates a Mongolian message that arrived ready-made, for example from
 * the server: an exact match, else a template with placeholders, whose
 * values are translated too ("«Цэс» төрөл ..." → "The "Menu" type ...").
 */
export function tr(message: string | null | undefined): string {
  const text = String(message ?? '');
  if (!dict || !text) return text;
  const exact = dict[text];
  if (exact !== undefined) return exact;
  patterns ??= compilePatterns(dict);
  for (const p of patterns) {
    const m = p.re.exec(text);
    if (!m) continue;
    const vars: Record<string, string> = {};
    p.names.forEach((name, i) => {
      const v = m[i + 1];
      vars[name] = dict![v] ?? v;
    });
    return format(dict[p.key], vars);
  }
  // A few sentences joined: translate each one.
  const sentences = text.split(/(?<=[.!?])\s+(?=\S)/);
  if (sentences.length > 1) {
    const parts = sentences.map((s) => tr(s));
    if (parts.some((p, i) => p !== sentences[i])) return parts.join(' ');
  }
  return text;
}

/**
 * A map or list of Mongolian labels that is translated when read. Module-level
 * constants are built before the language is known, so they keep Mongolian
 * text and this wrapper translates each string as code reads it.
 */
export function translated<T extends object>(value: T): T {
  return new Proxy(value, {
    get(target, prop, receiver) {
      const v = Reflect.get(target, prop, receiver);
      if (typeof v === 'string') return t(v);
      if (v && typeof v === 'object') return translated(v as object);
      return v;
    },
  });
}
