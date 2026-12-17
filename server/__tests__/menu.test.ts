import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { auth, imageUrl, setup, style } from './helpers.js';

const create = (app: any, token: string, body: Record<string, unknown>) =>
  request(app).post('/api/qr-codes').set(auth(token)).send({ style, ...body });

function menu(extra: Record<string, unknown> = {}) {
  return {
    name: ' Хангай ресторан ',
    languages: ['en', 'mn', 'en'],
    intro: { mn: 'Тавтай морил', en: 'Welcome', zh: 'not in languages' },
    phone: '9911 2233',
    sections: [
      {
        id: 's1',
        name: { mn: 'Шөл', en: 'Soups' },
        items: [
          { id: 'i1', name: { mn: 'Гуляш', en: 'Goulash' }, description: { mn: 'Үхрийн мах' }, price: 12500 },
          { id: 'i2', name: { mn: 'Цуйван', en: '  ' }, sold_out: true },
        ],
      },
    ],
    ...extra,
  };
}

describe('menu QR', () => {
  it('stores a cleaned menu: Mongolian first, phone normalised, empty languages dropped', async () => {
    const { app, alice } = setup();
    const res = await create(app, alice.token, { title: 'Menu', type: 'menu', content: menu() });
    expect(res.status).toBe(201);
    expect(res.body.target_url).toBeNull();
    expect(res.body.content).toEqual({
      name: 'Хангай ресторан',
      languages: ['mn', 'en'],
      intro: { mn: 'Тавтай морил', en: 'Welcome' },
      phone: '99112233',
      sections: [
        {
          id: 's1',
          name: { mn: 'Шөл', en: 'Soups' },
          items: [
            { id: 'i1', name: { mn: 'Гуляш', en: 'Goulash' }, description: { mn: 'Үхрийн мах' }, price: 12500 },
            { id: 'i2', name: { mn: 'Цуйван' }, sold_out: true },
          ],
        },
      ],
    });
  });

  it('needs a name, Mongolian section and item names, whole prices and a sane size', async () => {
    const { app, alice } = setup();
    const bad = [
      menu({ name: '  ' }),
      menu({ sections: [{ id: 's', name: { en: 'Soups' }, items: [] }] }),
      menu({ sections: [{ id: 's', name: { mn: 'Шөл' }, items: [{ id: 'i', name: { en: 'Goulash' } }] }] }),
      menu({ sections: [{ id: 's', name: { mn: 'Шөл' }, items: [{ id: 'i', name: { mn: 'Гуляш' }, price: 12.5 }] }] }),
      menu({ sections: [{ id: 's', name: { mn: 'Шөл' }, items: [{ id: 'i', name: { mn: 'Гуляш' }, price: -1 }] }] }),
      menu({ phone: 'abc' }),
      menu({ languages: ['de'] }),
      menu({ extra: 1 }),
      menu({
        sections: Array.from({ length: 3 }, (_, s) => ({
          id: `s${s}`, name: { mn: 'A' },
          items: Array.from({ length: 70 }, (_, i) => ({ id: `i${s}-${i}`, name: { mn: 'B' } })),
        })),
      }),
    ];
    for (const content of bad) {
      const res = await create(app, alice.token, { title: 'Menu', type: 'menu', content });
      expect(res.status, JSON.stringify(content).slice(0, 80)).toBe(400);
      expect(res.body.error).toBe('validation');
    }
  });

  it("accepts item pictures only from the owner's folder, and keeps an unchanged one", async () => {
    const { app, alice, bob } = setup();
    const withImage = (url: string) =>
      menu({ sections: [{ id: 's', name: { mn: 'Шөл' }, items: [{ id: 'i', name: { mn: 'Гуляш' }, image_url: url }] }] });
    expect((await create(app, alice.token, { title: 'M', type: 'menu', content: withImage(imageUrl(bob.user.id, 'menu/a.webp')) })).status).toBe(400);
    expect((await create(app, alice.token, { title: 'M', type: 'menu', content: withImage('https://evil.example/a.webp') })).status).toBe(400);
    const own = await create(app, alice.token, { title: 'M', type: 'menu', content: withImage(imageUrl(alice.user.id, 'menu/a.webp')) });
    expect(own.status).toBe(201);
    const patched = await request(app)
      .patch(`/api/qr-codes/${own.body.id}`)
      .set(auth(alice.token))
      .send({ content: { ...own.body.content, name: 'Шинэ нэр' } });
    expect(patched.status).toBe(200);
    expect(patched.body.content.sections[0].items[0].image_url).toBe(imageUrl(alice.user.id, 'menu/a.webp'));
  });

  it('serves a public menu with known fields and https pictures only', async () => {
    const { app, db, alice } = setup();
    const row = db.addQr({
      user_id: alice.user.id, title: 'Menu', type: 'menu',
      bio_data: {
        name: 'Хангай', languages: ['mn', 'ru'], secret: 'x',
        sections: [{ id: 's', name: { mn: 'Шөл' }, items: [{ id: 'i', name: { mn: 'Гуляш' }, price: 9000, image_url: 'http://insecure.example/a.png', owner: 'x' }] }],
      },
    });
    const res = await request(app).get(`/api/public/qr-codes/${row.id}`);
    expect(res.status).toBe(200);
    expect(res.body.content).toEqual({
      name: 'Хангай', languages: ['mn', 'ru'],
      sections: [{ id: 's', name: { mn: 'Шөл' }, items: [{ id: 'i', name: { mn: 'Гуляш' }, price: 9000 }] }],
    });
  });
});
