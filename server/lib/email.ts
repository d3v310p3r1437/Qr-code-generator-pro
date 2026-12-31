/**
 * Plain-text email through Resend (https://resend.com/docs/api-reference/emails/send-email).
 * Off unless RESEND_API_KEY and EMAIL_FROM are set. A failed send is logged with its status
 * only (never the key or the address) and reported as false.
 */
import { logError } from './errors.js';
import { emailFrom, resendApiKey } from './env.js';

const TIMEOUT_MS = 8000;

export function emailConfigured(): boolean {
  return resendApiKey() !== null && emailFrom() !== null;
}

export async function sendEmail(
  msg: { to: string; subject: string; text: string },
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const key = resendApiKey();
  const from = emailFrom();
  if (!key || !from) return false;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [msg.to], subject: msg.subject.slice(0, 200), text: msg.text }),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      logError('email', { code: String(res.status), message: 'send refused' });
      return false;
    }
    return true;
  } catch (err) {
    logError('email', { code: (err as Error)?.name ?? 'error', message: 'send failed' });
    return false;
  } finally {
    clearTimeout(timer);
  }
}
