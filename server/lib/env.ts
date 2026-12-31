import crypto from 'node:crypto';

/**
 * Environment access. Everything is read lazily, at request time, so that
 * importing the app never throws and tests can set variables per case.
 */

export function isProduction(): boolean {
  return process.env.NODE_ENV === 'production';
}

export function supabaseUrl(): string | null {
  const raw = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  return raw ? raw.replace(/\/+$/, '') : null;
}

export function serviceRoleKey(): string | null {
  return process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SERVICE_ROLE_KEY || null;
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

/**
 * The public origin used for every generated link. In production it must come
 * from APP_URL (or VITE_APP_URL); the Host header is never trusted there.
 * In development the request's own origin is an acceptable fallback.
 */
export function appOrigin(req?: { protocol: string; get(name: string): string | undefined }): string | null {
  const raw = process.env.APP_URL || process.env.VITE_APP_URL || '';
  if (raw) {
    try {
      return new URL(raw).origin;
    } catch {
      return null;
    }
  }
  if (!isProduction() && req) {
    const host = req.get('host');
    if (host) return `${req.protocol}://${host}`;
  }
  return null;
}

let devUnlockSecret: Buffer | null = null;

/** HMAC key for unlock cookies. Fails closed in production when unset or short. */
export function unlockSecret(): Buffer {
  const raw = process.env.QR_UNLOCK_SECRET || '';
  if (raw.length >= 32) return Buffer.from(raw, 'utf8');
  if (isProduction()) throw new ConfigError('QR_UNLOCK_SECRET must be set (at least 32 characters) in production');
  if (raw) return Buffer.from(raw, 'utf8');
  if (!devUnlockSecret) devUnlockSecret = crypto.randomBytes(32);
  return devUnlockSecret;
}

let fallbackSalt: string | null = null;
let warnedSalt = false;

/** Salt for scan IP hashes. A random per-process salt is used when unset. */
export function ipHashSalt(): string {
  const raw = process.env.IP_HASH_SALT || '';
  if (raw) return raw;
  if (!warnedSalt) {
    warnedSalt = true;
    console.warn('[config] IP_HASH_SALT is not set; using a random per-process salt');
  }
  if (!fallbackSalt) fallbackSalt = crypto.randomBytes(16).toString('hex');
  return fallbackSalt;
}

export function geminiApiKey(): string | null {
  return process.env.GEMINI_API_KEY || null;
}

export function geminiModel(): string {
  return process.env.GEMINI_MODEL || 'gemini-2.5-flash';
}

/** Shared secret Vercel Cron sends as a Bearer token. Maintenance is off without it. */
export function cronSecret(): string | null {
  const raw = process.env.CRON_SECRET || '';
  return raw.length >= 16 ? raw : null;
}

/** Days raw scan logs are kept (statistics live on in scan_daily). 7 to 3650, default 90. */
export function scanLogRetentionDays(): number {
  const n = Number(process.env.SCAN_LOG_RETENTION_DAYS);
  return Number.isInteger(n) && n >= 7 && n <= 3650 ? n : 90;
}

/** Telegram bot for admin alerts (BotFather token). Alerts are off without it or the chat id. */
export function telegramBotToken(): string | null {
  const raw = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  return /^\d{5,15}:[A-Za-z0-9_-]{30,60}$/.test(raw) ? raw : null;
}

/** Chat that receives admin alerts: a person's id, or a group's (negative). */
export function telegramChatId(): string | null {
  const raw = (process.env.TELEGRAM_CHAT_ID || '').trim();
  return /^-?\d{3,20}$/.test(raw) ? raw : null;
}

/** Resend API key for the plan reminder emails (re_…). Reminders are off without it or EMAIL_FROM. */
export function resendApiKey(): string | null {
  const raw = (process.env.RESEND_API_KEY || '').trim();
  return /^re_[A-Za-z0-9_]{10,100}$/.test(raw) ? raw : null;
}

/** Sender of the reminder emails: "QR Manager <noreply@example.mn>" or a bare address on a domain verified in Resend. */
export function emailFrom(): string | null {
  const raw = (process.env.EMAIL_FROM || '').trim();
  if (raw.length > 200 || /[\r\n]/.test(raw)) return null;
  return /^([^<>@]{1,80} <)?[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+>?$/.test(raw) && (raw.includes('<') === raw.endsWith('>')) ? raw : null;
}
