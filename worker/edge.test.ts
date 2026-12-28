import { describe, expect, it } from 'vitest';
import { cronRequest, edgeRequest } from './edge.js';

describe('edgeRequest', () => {
  it('drops address and location headers sent by the visitor and writes Cloudflare’s own', () => {
    const req = new Request('https://qr.example.mn/r/abc', {
      headers: {
        'cf-connecting-ip': '203.0.113.7',
        'x-forwarded-for': '1.2.3.4',
        'x-vercel-ip-country': 'US',
        'x-vercel-ip-city': 'Fake',
        'user-agent': 'UA',
      },
    });
    const out = edgeRequest(req, { country: 'MN', city: 'Улаанбаатар' });
    expect(out.headers.get('x-forwarded-for')).toBe('203.0.113.7');
    expect(out.headers.get('x-forwarded-proto')).toBe('https');
    expect(out.headers.get('x-vercel-ip-country')).toBe('MN');
    expect(decodeURIComponent(out.headers.get('x-vercel-ip-city')!)).toBe('Улаанбаатар');
    expect(out.headers.get('user-agent')).toBe('UA');
  });

  it('leaves the country out when Cloudflare does not know it', () => {
    for (const country of ['XX', 'T1', '']) {
      const out = edgeRequest(new Request('https://a.mn/r/x', { headers: { 'x-vercel-ip-country': 'US' } }), { country });
      expect(out.headers.get('x-vercel-ip-country')).toBeNull();
      expect(out.headers.get('x-forwarded-for')).toBeNull();
    }
  });

  it('keeps the method and body of a POST', async () => {
    const out = edgeRequest(new Request('https://a.mn/api/x', { method: 'POST', body: '{"a":1}', headers: { 'content-type': 'application/json' } }));
    expect(out.method).toBe('POST');
    expect(await out.text()).toBe('{"a":1}');
  });
});

describe('cronRequest', () => {
  it('calls the maintenance route with the secret', () => {
    const req = cronRequest('https://qr.example.mn/app', 's3cret-0123456789');
    expect(req!.url).toBe('https://qr.example.mn/api/cron/maintenance');
    expect(req!.headers.get('authorization')).toBe('Bearer s3cret-0123456789');
  });

  it('does nothing without a secret and survives a bad APP_URL', () => {
    expect(cronRequest('https://a.mn', undefined)).toBeNull();
    expect(cronRequest('not a url', 'x')!.url).toBe('https://localhost/api/cron/maintenance');
  });
});
