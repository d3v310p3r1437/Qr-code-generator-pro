import { describe, expect, it } from 'vitest';
import { buildMenu, emptyMenu, menuFieldId, menuFromContent, type MenuState } from './menuState';
import { buildContent, contentFromRow, emptyContent } from './helpers';

function filled(): MenuState {
  return {
    ...emptyMenu(),
    name: ' Хангай ',
    languages: ['mn', 'en'],
    intro: { mn: 'Тавтай морил', en: '' },
    phone: '9911 2233',
    sections: [
      {
        id: 's1',
        name: { mn: 'Шөл', en: 'Soups' },
        items: [
          { id: 'i1', name: { mn: 'Гуляш', en: 'Goulash' }, description: {}, price: '12 500', image_url: '', sold_out: false },
          { id: 'i2', name: { mn: 'Цуйван' }, description: { mn: 'Гоймонтой' }, price: '', image_url: 'https://x.supabase.co/a.webp', sold_out: true },
        ],
      },
    ],
  };
}

describe('buildMenu', () => {
  it('builds the stored menu from what was typed', () => {
    expect(buildMenu(filled())).toEqual({
      errors: {},
      content: {
        name: 'Хангай',
        languages: ['mn', 'en'],
        intro: { mn: 'Тавтай морил' },
        phone: '99112233',
        theme_color: '#B4442C',
        sections: [
          {
            id: 's1',
            name: { mn: 'Шөл', en: 'Soups' },
            items: [
              { id: 'i1', name: { mn: 'Гуляш', en: 'Goulash' }, price: 12500 },
              { id: 'i2', name: { mn: 'Цуйван' }, description: { mn: 'Гоймонтой' }, image_url: 'https://x.supabase.co/a.webp', sold_out: true },
            ],
          },
        ],
      },
    });
  });

  it('drops text in a language the menu no longer uses', () => {
    const m = filled();
    m.languages = ['mn'];
    const out = buildMenu(m).content!;
    expect(out.languages).toEqual(['mn']);
    expect(out.sections[0].name).toEqual({ mn: 'Шөл' });
  });

  it('puts each error beside its box', () => {
    const m = filled();
    m.name = ' ';
    m.phone = 'abc';
    m.sections[0].name = { en: 'Soups' };
    m.sections[0].items[0].name = { en: 'Goulash' };
    m.sections[0].items[0].price = '12.5';
    const { content, errors } = buildMenu(m);
    expect(content).toBeNull();
    expect(Object.keys(errors).sort()).toEqual(
      [menuFieldId.name, menuFieldId.phone, menuFieldId.sectionName('s1'), menuFieldId.itemName('i1'), menuFieldId.itemPrice('i1')].sort(),
    );
  });

  it('needs at least one section', () => {
    expect(buildMenu({ ...filled(), sections: [] }).errors[menuFieldId.sections]).toBeTruthy();
  });
});

describe('menu round trip', () => {
  it('opens a saved menu in the editor as it was', () => {
    const saved = buildMenu(filled()).content!;
    const back = menuFromContent(saved);
    expect(back.name).toBe('Хангай');
    expect(back.sections[0].items[0].price).toBe('12500');
    expect(buildMenu(back).content).toEqual(saved);
  });

  it('is wired into the shared form helpers', () => {
    const c = emptyContent();
    c.menu = filled();
    const built = buildContent('menu', c);
    expect(built.errors).toEqual({});
    expect(built.staticPayload).toBeNull();
    const row = contentFromRow({ type: 'menu', content: built.content as never, target_url: null, file_url: null, file_type: null });
    expect(row.menu.sections[0].items[1].sold_out).toBe(true);
  });
});
