import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { auth, setup } from './helpers.js';
import { cleanCaption } from '../routes/ai.js';

describe('POST /api/ai/caption', () => {
  it('answers 503 ai_unavailable when GEMINI_API_KEY is not set', async () => {
    const { app, alice } = setup({ captionGenerator: async () => '{"captions":["a","b","c"]}' });
    const res = await request(app).post('/api/ai/caption').set(auth(alice.token)).send({ type: 'url', title: 'Кофе' });
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ error: 'ai_unavailable' });
  });

  it('returns three cleaned captions of at most 40 characters', async () => {
    const long = 'Энэ бол дөчөөс илүү тэмдэгттэй маш урт уриа бөгөөд таслагдах ёстой';
    const { app, alice } = setup({
      captionGenerator: async (prompt) => {
        expect(prompt).toContain('Кофе');
        return JSON.stringify({ captions: ['"Уншуул, амтал"', long, 'Шинэ\nамт', 'extra'] });
      },
    });
    process.env.GEMINI_API_KEY = 'test-key';
    const res = await request(app).post('/api/ai/caption').set(auth(alice.token)).send({ type: 'url', title: 'Кофе' });
    expect(res.status).toBe(200);
    expect(res.body.captions).toHaveLength(3);
    expect(res.body.captions[0]).toBe('Уншуул, амтал');
    expect(res.body.captions[2]).toBe('Шинэ амт');
    for (const c of res.body.captions) expect([...c].length).toBeLessThanOrEqual(40);
  });

  it('never forwards upstream errors', async () => {
    const { app, alice } = setup({ captionGenerator: async () => { throw new Error('API key invalid: AIza-secret'); } });
    process.env.GEMINI_API_KEY = 'test-key';
    const res = await request(app).post('/api/ai/caption').set(auth(alice.token)).send({ type: 'url' });
    expect(res.status).toBe(503);
    expect(JSON.stringify(res.body)).not.toContain('AIza');
  });

  it('requires auth and limits to 5 per minute per user', async () => {
    const { app, alice, bob } = setup({ captionGenerator: async () => '{"captions":["a","b","c"]}' });
    process.env.GEMINI_API_KEY = 'test-key';
    expect((await request(app).post('/api/ai/caption').send({ type: 'url' })).status).toBe(401);
    for (let i = 0; i < 5; i++) {
      expect((await request(app).post('/api/ai/caption').set(auth(alice.token)).send({ type: 'url' })).status).toBe(200);
    }
    const limited = await request(app).post('/api/ai/caption').set(auth(alice.token)).send({ type: 'url' });
    expect(limited.status).toBe(429);
    expect((await request(app).post('/api/ai/caption').set(auth(bob.token)).send({ type: 'url' })).status).toBe(200);
  });

  it('cleanCaption trims to one line and 40 code points', () => {
    expect(cleanCaption('  «Сайн»  ')).toBe('Сайн');
    expect([...(cleanCaption('я'.repeat(60)) ?? '')].length).toBe(40);
    expect(cleanCaption('   ')).toBeNull();
  });
});
