import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { detectLang, fmtNum, format, setLanguage, t, tr, translated, type Dict } from './index';
import en from './locales/en';
import ru from './locales/ru';
import ko from './locales/ko';

afterEach(() => setLanguage('mn', null));

describe('t', () => {
  it('keeps Mongolian and fills placeholders', () => {
    expect(t('{count} QR код', { count: 1284 })).toBe('1 284 QR код');
    expect(t('{limit:abl} {count} ашигласан', { limit: 10, count: 3 })).toBe('10-аас 3 ашигласан');
  });

  it('uses the dictionary of the language', () => {
    setLanguage('en', { '{limit:abl} {count} ашигласан': '{count} of {limit:abl} used' });
    expect(t('{limit:abl} {count} ашигласан', { limit: 1000, count: 3 })).toBe('3 of 1,000 used');
    expect(t('Тайлбаргүй текст')).toBe('Тайлбаргүй текст');
  });

  it('groups numbers the way each language does', () => {
    expect(fmtNum(29900, 'en')).toBe('29,900');
    expect(fmtNum(29900, 'ru')).toBe('29 900');
    expect(format('{n}', { n: 1500 }, 'ko')).toBe('1,500');
  });
});

describe('tr (messages from the server)', () => {
  it('translates exact and template messages, and the words inside them', () => {
    setLanguage('en', en);
    expect(tr('Нууц үг буруу байна.')).toBe('Wrong password.');
    expect(tr('Шошго 20-аас ихгүй байна.')).toBe('No more than 20 tags.');
    expect(tr('«Хоолны цэс» төрөл Бизнес багцаас эхэлнэ. «Миний багц» хэсгээс багцаа ахиулна уу.')).toBe(
      'The “Food menu” type starts with the Business plan. Upgrade your plan under “My plan”.',
    );
    expect(tr('Огт байхгүй мессеж')).toBe('Огт байхгүй мессеж');
  });
});

describe('translated', () => {
  it('translates strings when they are read', () => {
    const labels = translated({ a: 'Идэвхтэй', list: [{ label: 'Идэвхгүй' }] });
    expect(labels.a).toBe('Идэвхтэй');
    setLanguage('ru', ru);
    expect(labels.a).toBe('Активен');
    expect(labels.list.map((x) => x.label)).toEqual(['Неактивен']);
  });
});

describe('detectLang', () => {
  it('takes the first supported language, else Mongolian', () => {
    expect(detectLang(['ko-KR', 'en'])).toBe('ko');
    expect(detectLang(['ja', 'en-GB'])).toBe('en');
    expect(detectLang(['ja', 'zh'])).toBe('mn');
    expect(detectLang([])).toBe('mn');
  });
});

// ---------------------------------------------------------------------------
// Every text the code passes to t() has its English, Russian and Korean.
// ---------------------------------------------------------------------------

const ROOT = join(__dirname, '..', '..');
const DIRS = ['components', 'pages', 'lib', 'shared'];

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name !== 'node_modules' && name !== '__tests__' && name !== 'locales') sourceFiles(p, out);
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\./.test(name)) out.push(p);
  }
  return out;
}

function tKeys(): string[] {
  const keys = new Set<string>();
  for (const dir of DIRS) {
    for (const file of sourceFiles(join(ROOT, dir))) {
      const src = readFileSync(file, 'utf8');
      for (const m of src.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'/g)) {
        keys.add(m[1].replace(/\\(.)/g, (_, c: string) => (c === 'n' ? '\n' : c)));
      }
    }
  }
  return [...keys].filter((k) => /[А-Яа-яӨөҮүЁё]/.test(k));
}

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)(?::\w+)?\}/g)].map((m) => m[1]).sort();

describe.each([['en', en], ['ru', ru], ['ko', ko]] as [string, Dict][])('%s dictionary', (_lang, dict) => {
  it('has every text of the interface', () => {
    const missing = tKeys().filter((k) => dict[k] === undefined);
    expect(missing).toEqual([]);
  });

  it('keeps the placeholders of each text', () => {
    const wrong = Object.entries(dict).filter(([k, v]) => placeholders(k).join() !== placeholders(v).join());
    expect(wrong).toEqual([]);
  });
});
