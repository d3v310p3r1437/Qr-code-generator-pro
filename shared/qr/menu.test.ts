import { describe, expect, it } from 'vitest';
import {
  MENU_LIMITS, countMenuItems, formatPrice, localizedText, menuImageUrls, normalizeLanguages, parsePrice, pickMenuLang, sanitizeMenu,
} from './menu';

describe('menu languages', () => {
  it('keeps known languages once, Mongolian first and always present', () => {
    expect(normalizeLanguages(['en', 'ru', 'en', 'de', 5])).toEqual(['mn', 'en', 'ru']);
    expect(normalizeLanguages(undefined)).toEqual(['mn']);
    expect(normalizeLanguages(['zh', 'mn'])).toEqual(['mn', 'zh']);
  });

  it("opens in the visitor's first browser language that the menu has", () => {
    expect(pickMenuLang(['en-US', 'mn'], ['mn', 'en'])).toBe('en');
    expect(pickMenuLang(['zh_CN'], ['mn', 'zh'])).toBe('zh');
    expect(pickMenuLang(['de-DE', 'ru'], ['mn', 'ru'])).toBe('ru');
    expect(pickMenuLang(['ko'], ['mn', 'en'])).toBe('mn');
    expect(pickMenuLang(undefined, ['mn'])).toBe('mn');
  });

  it('falls back to Mongolian, then any language that has text', () => {
    expect(localizedText({ mn: 'Шөл', en: 'Soup' }, 'en')).toBe('Soup');
    expect(localizedText({ mn: 'Шөл', en: '  ' }, 'en')).toBe('Шөл');
    expect(localizedText({ ru: 'Суп' }, 'en')).toBe('Суп');
    expect(localizedText(undefined, 'mn')).toBe('');
  });
});

describe('menu prices', () => {
  it('reads the ways people type a price', () => {
    expect(parsePrice('12500')).toBe(12500);
    expect(parsePrice('12 500')).toBe(12500);
    expect(parsePrice('12,500₮')).toBe(12500);
    expect(parsePrice('1.250.000')).toBe(1250000);
    expect(parsePrice('0')).toBe(0);
    expect(parsePrice('  ')).toBeUndefined();
    expect(parsePrice(undefined)).toBeUndefined();
  });

  it('rejects fractions, negatives, words and very large numbers', () => {
    expect(parsePrice('12.5')).toBeNull();
    expect(parsePrice('-100')).toBeNull();
    expect(parsePrice('арван')).toBeNull();
    expect(parsePrice('1,25,00')).toBeNull();
    expect(parsePrice(String(MENU_LIMITS.price + 1))).toBeNull();
    expect(parsePrice(12.5)).toBeNull();
  });

  it('groups thousands with commas and adds the tögrög sign', () => {
    expect(formatPrice(12500)).toBe('12,500₮');
    expect(formatPrice(900)).toBe('900₮');
    expect(formatPrice(1250000)).toBe('1,250,000₮');
  });
});

describe('sanitizeMenu', () => {
  it('keeps known fields only, drops languages the menu does not use and insecure pictures', () => {
    const out = sanitizeMenu({
      name: ' Хангай ', languages: ['mn', 'en'], owner: 'x', theme_color: 'red',
      intro: { mn: 'Сайн уу', zh: '你好' },
      sections: [
        {
          id: 's1', name: { mn: 'Шөл' },
          items: [
            { id: 'i1', name: { mn: 'Гуляш' }, price: 12500, image_url: 'https://cdn.example/a.webp', sold_out: true, extra: 1 },
            { id: 'i2', name: { mn: 'Хуушуур' }, price: '9000', image_url: 'http://cdn.example/b.webp', sold_out: 'yes' },
            { id: 'i3', name: {} },
          ],
        },
        { id: 's2', name: {}, items: [] },
      ],
    });
    expect(out).toEqual({
      name: 'Хангай', languages: ['mn', 'en'], intro: { mn: 'Сайн уу' },
      sections: [
        {
          id: 's1', name: { mn: 'Шөл' },
          items: [
            { id: 'i1', name: { mn: 'Гуляш' }, price: 12500, image_url: 'https://cdn.example/a.webp', sold_out: true },
            { id: 'i2', name: { mn: 'Хуушуур' } },
          ],
        },
      ],
    });
  });

  it('caps sections and items', () => {
    const big = {
      sections: Array.from({ length: 30 }, (_, s) => ({
        id: `s${s}`, name: { mn: 'A' }, items: Array.from({ length: 20 }, (_, i) => ({ id: `${s}-${i}`, name: { mn: 'B' } })),
      })),
    };
    const out = sanitizeMenu(big);
    expect(out.sections.length).toBeLessThanOrEqual(MENU_LIMITS.sections);
    expect(countMenuItems(out.sections)).toBe(MENU_LIMITS.items);
  });

  it('is safe on garbage', () => {
    expect(sanitizeMenu(null)).toEqual({ name: '', languages: ['mn'], sections: [] });
    expect(sanitizeMenu({ sections: 'x' })).toEqual({ name: '', languages: ['mn'], sections: [] });
  });
});

describe('menuImageUrls', () => {
  it('lists every item picture', () => {
    const urls = menuImageUrls({ sections: [{ items: [{ image_url: 'a' }, {}, { image_url: 'b' }] }, { items: [{ image_url: 'a' }] }] });
    expect([...urls]).toEqual(['a', 'b']);
    expect(menuImageUrls(null).size).toBe(0);
  });
});
