import { describe, expect, it } from 'vitest';
import { TAGS_MAX, applyUtm, normalizeFolder, normalizeTags, organizeError, readUtm } from './organize';

describe('folders and tags', () => {
  it('cleans a folder name', () => {
    expect(normalizeFolder('  Салбар   1 ')).toBe('Салбар 1');
    expect(normalizeFolder('   ')).toBeNull();
    expect(normalizeFolder(null)).toBeNull();
  });

  it('reads tags from a comma list or an array, lower case, no repeats', () => {
    expect(normalizeTags('Кафе, #Зун,  кафе ,, хямдрал')).toEqual(['кафе', 'зун', 'хямдрал']);
    expect(normalizeTags(['Poster', 'poster', '  '])).toEqual(['poster']);
    expect(normalizeTags('')).toEqual([]);
    expect(normalizeTags(undefined)).toEqual([]);
  });

  it('reports a broken limit', () => {
    expect(organizeError('a'.repeat(61), [])?.field).toBe('folder');
    expect(organizeError(null, Array.from({ length: TAGS_MAX + 1 }, (_, i) => `t${i}`))?.field).toBe('tags');
    expect(organizeError(null, ['a'.repeat(31)])?.field).toBe('tags');
    expect(organizeError('Салбар', ['кафе'])).toBeNull();
  });
});

describe('UTM', () => {
  it('adds tags and keeps the rest of the address', () => {
    expect(applyUtm('https://shop.mn/sale?id=5#top', { utm_source: 'poster', utm_medium: 'qr', utm_campaign: 'Зуны хямдрал' }))
      .toBe('https://shop.mn/sale?id=5&utm_source=poster&utm_medium=qr&utm_campaign=%D0%97%D1%83%D0%BD%D1%8B+%D1%85%D1%8F%D0%BC%D0%B4%D1%80%D0%B0%D0%BB#top');
  });

  it('adds https:// like the URL field, and refuses other schemes', () => {
    expect(applyUtm('shop.mn', { utm_source: 'qr' })).toBe('https://shop.mn/?utm_source=qr');
    expect(applyUtm('javascript:alert(1)', { utm_source: 'qr' })).toBeNull();
    expect(applyUtm('  ', { utm_source: 'qr' })).toBeNull();
  });

  it('removes a tag set to empty and leaves unmentioned ones', () => {
    const url = 'https://shop.mn/?utm_source=a&utm_medium=b';
    expect(applyUtm(url, { utm_source: '' })).toBe('https://shop.mn/?utm_medium=b');
  });

  it('reads tags back', () => {
    expect(readUtm('https://shop.mn/?utm_source=poster&x=1&utm_campaign=sale')).toEqual({ utm_source: 'poster', utm_campaign: 'sale' });
    expect(readUtm('shop.mn/?utm_medium=qr')).toEqual({ utm_medium: 'qr' });
    expect(readUtm('not a url')).toEqual({});
  });
});
