import { createApp, type AppOptions } from '../app.js';
import { FakeSupabase } from './fakeSupabase.js';

export const SUPA = 'https://test.supabase.co';
export const APP = 'https://qr.example.mn';

export function setTestEnv(): void {
  process.env.NODE_ENV = 'test';
  process.env.SUPABASE_URL = SUPA;
  process.env.APP_URL = APP;
  process.env.IP_HASH_SALT = 'test-salt';
  process.env.QR_UNLOCK_SECRET = 'test-unlock-secret-0123456789abcdef';
  delete process.env.GEMINI_API_KEY;
}

export function setup(opts: Omit<AppOptions, 'adminFactory'> = {}) {
  setTestEnv();
  const db = new FakeSupabase();
  const app = createApp({ ...opts, adminFactory: () => db as never });
  const alice = db.addUser({ email: 'alice@example.mn', qr_limit: 10 });
  const bob = db.addUser({ email: 'bob@example.mn', qr_limit: 10 });
  const admin = db.addUser({ email: 'admin@example.mn', role: 'admin', qr_limit: 999 });
  return { db, app, alice, bob, admin };
}

export const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

export const style = { fgColor: '#000000', bgColor: '#ffffff', dotsStyle: 'square', cornersStyle: 'square' } as const;

export function imageUrl(uid: string, name: string): string {
  return `${SUPA}/storage/v1/object/public/qrcodes/${uid}/${name}`;
}

export const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
export const ANDROID_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';
export const WINDOWS_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
export const MAC_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15';
