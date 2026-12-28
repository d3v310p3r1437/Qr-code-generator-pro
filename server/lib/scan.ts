import crypto from 'node:crypto';
import net from 'node:net';
import type { Request, Response } from 'express';
import { UAParser } from 'ua-parser-js';
import { ipHashSalt, isProduction } from './env.js';

const BOT_UA = new RegExp(
  [
    'bot\\b', 'bot/', 'crawl', 'spider', 'slurp', 'facebookexternalhit', 'facebookcatalog', 'facebot',
    'meta-externalagent', 'twitterbot', 'linkedinbot', 'slackbot', 'slack-imgproxy', 'discordbot',
    'telegrambot', 'whatsapp', 'viber', 'skypeuripreview', 'embedly', 'quora link preview', 'pinterest',
    'vkshare', 'redditbot', 'applebot', 'bingpreview', 'googlebot', 'google-inspectiontool',
    'adsbot', 'mediapartners', 'yandex', 'baiduspider', 'duckduckbot', 'petalbot', 'semrush', 'ahrefs',
    'headlesschrome', 'phantomjs', 'lighthouse', 'pagespeed', 'preview', 'prerender', 'curl/', 'wget/',
    'python-requests', 'python-urllib', 'go-http-client', 'okhttp', 'axios/', 'node-fetch', 'undici',
    'httpclient', 'java/', 'libwww', 'scrapy', 'outlook', 'microsoft office', 'ms-office',
  ].join('|'),
  'i',
);

/** Link previewers, crawlers, scripts and prefetches: redirected, never counted. */
export function isNonHumanRequest(req: Request): boolean {
  const ua = req.get('user-agent') || '';
  if (!ua.trim()) return true;
  if (BOT_UA.test(ua)) return true;
  const purpose = `${req.get('purpose') || ''} ${req.get('sec-purpose') || ''} ${req.get('x-purpose') || ''} ${req.get('x-moz') || ''}`.toLowerCase();
  return /prefetch|prerender|preview/.test(purpose);
}

export type AppPlatform = 'ios' | 'android' | 'mac' | 'other';

/** iPhone/iPad/iPod → ios, Android → android. iPadOS in desktop mode reports Macintosh: "mac". */
export function detectPlatform(ua: string): AppPlatform {
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  if (/Macintosh/i.test(ua)) return 'mac';
  return 'other';
}

function stripMapped(ip: string): string {
  const m = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  return m ? m[1] : ip;
}

function expandIpv6(ip: string): string[] | null {
  const noZone = ip.split('%')[0];
  const [head, tail] = noZone.split('::');
  if (noZone.split('::').length > 2) return null;
  const h = head ? head.split(':') : [];
  const t = tail !== undefined && tail ? tail.split(':') : [];
  if (tail === undefined && h.length !== 8) return null;
  const fill = 8 - h.length - t.length;
  if (fill < 0) return null;
  return [...h, ...Array(tail === undefined ? 0 : fill).fill('0'), ...t];
}

/** The client address Express resolved (trust proxy 1), without IPv4-mapped prefix. */
export function clientIp(req: Request): string {
  return stripMapped(req.ip || req.socket?.remoteAddress || '');
}

/** IPv4 with the last octet zeroed; IPv6 reduced to its /48. Null when not an IP. */
export function anonymizeIp(raw: string): string | null {
  const ip = stripMapped(raw.trim());
  const kind = net.isIP(ip);
  if (kind === 4) return ip.replace(/\.\d+$/, '.0');
  if (kind === 6) {
    const groups = expandIpv6(ip);
    if (!groups) return null;
    return `${groups.slice(0, 3).map((g) => g.toLowerCase().replace(/^0+(?=.)/, '')).join(':')}::`;
  }
  return null;
}

export function hashIp(ip: string): string | null {
  if (!ip) return null;
  // 128 bits are plenty to tell visitors apart and halve the stored size.
  return crypto.createHash('sha256').update(ipHashSalt() + ip).digest('hex').slice(0, 32);
}

function headerText(req: Request, name: string, max = 100): string | null {
  const raw = req.get(name);
  if (!raw) return null;
  let value = raw;
  try {
    value = decodeURIComponent(raw);
  } catch {
    /* keep raw */
  }
  value = value.replace(/[\u0000-\u001f]/g, '').trim();
  return value ? value.slice(0, max) : null;
}

/** Country (ISO code) and city from the edge's headers only: Vercel's own, or the same headers worker/edge.ts writes from Cloudflare's data. */
export function geoFromHeaders(req: Request): { country: string | null; city: string | null } {
  return { country: headerText(req, 'x-vercel-ip-country', 8), city: headerText(req, 'x-vercel-ip-city', 100) };
}

export function parseUserAgent(ua: string): { device: string; os: string; browser: string } {
  const r = new UAParser(ua).getResult();
  return {
    device: (r.device.type || 'desktop').slice(0, 30),
    os: (r.os.name || 'Unknown').slice(0, 50),
    browser: (r.browser.name || 'Unknown').slice(0, 50),
  };
}

// ---------------------------------------------------------------------------
// Device id for "one scan per device" (migration 0012)
// ---------------------------------------------------------------------------

/** Cookie with a random id for this browser. Only the scan link (/r) reads it. */
export const DEVICE_COOKIE = 'qr_did';
/** Browsers cap cookie lifetimes at about 400 days. */
const DEVICE_COOKIE_MAX_AGE_MS = 400 * 24 * 60 * 60 * 1000;
const DEVICE_ID_RE = /^[A-Za-z0-9_-]{22}$/;

export function isDeviceId(v: unknown): v is string {
  return typeof v === 'string' && DEVICE_ID_RE.test(v);
}

export function newDeviceId(): string {
  return crypto.randomBytes(16).toString('base64url');
}

/** The id stored in the database: salted, so the raw cookie value never leaves the browser and server. */
export function hashDeviceId(id: string): string {
  return crypto.createHash('sha256').update(`${ipHashSalt()}device:${id}`).digest('hex').slice(0, 32);
}

/**
 * This browser's device id: the cookie's, or a new one. The cookie is (re)set on every scan so it
 * lasts as long as the browser allows. A private window, another browser or cleared cookies give a
 * new id; that is the known weak spot of the feature.
 */
export function deviceIdFor(req: Request, res: Response): string {
  const current = (req.cookies as Record<string, unknown> | undefined)?.[DEVICE_COOKIE];
  const id = isDeviceId(current) ? current : newDeviceId();
  res.cookie(DEVICE_COOKIE, id, {
    httpOnly: true,
    secure: isProduction(),
    sameSite: 'lax',
    maxAge: DEVICE_COOKIE_MAX_AGE_MS,
    path: '/r',
  });
  return id;
}
