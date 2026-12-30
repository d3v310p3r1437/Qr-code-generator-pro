/**
 * Admin alerts through a Telegram bot. Off unless TELEGRAM_BOT_TOKEN and
 * TELEGRAM_CHAT_ID are set; a failed alert is logged and never fails the
 * request that caused it. Text is sent plain (no Markdown/HTML), so nothing a
 * person types can change how the message looks or add links.
 */
import { logError } from './errors.js';
import { telegramBotToken, telegramChatId } from './env.js';

const TIMEOUT_MS = 4000;
const MAX_LEN = 3500;

export function telegramConfigured(): boolean {
  return telegramBotToken() !== null && telegramChatId() !== null;
}

/** Sends one message to the admin chat. Resolves to true when Telegram accepted it. */
export async function notifyAdmin(text: string, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  const token = telegramBotToken();
  const chat = telegramChatId();
  if (!token || !chat) return false;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text: text.slice(0, MAX_LEN), disable_web_page_preview: true }),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      // The body may echo the request; only the status is logged, never the token.
      logError('telegram', { code: String(res.status), message: 'sendMessage refused' });
      return false;
    }
    return true;
  } catch (err) {
    logError('telegram', { code: (err as Error)?.name ?? 'error', message: 'sendMessage failed' });
    return false;
  } finally {
    clearTimeout(timer);
  }
}

const fmt = (n: number) => `${Math.round(n).toLocaleString('en-US')}₮`;

/** The alert for a new «Төлсөн» claim. */
export function claimMessage(c: { email: string | null; kind: string; plan_name: string; months: number; amount_mnt: number; reference: string }, adminUrl: string | null): string {
  const what = c.kind === 'upgrade' ? `${c.plan_name} руу ахиулах` : `${c.plan_name}, ${c.months} сар`;
  return [
    'Шинэ «Төлсөн» хүсэлт',
    `Хэрэглэгч: ${c.email ?? '—'}`,
    `Багц: ${what}`,
    `Дүн: ${fmt(c.amount_mnt)}`,
    `Гүйлгээний утга: ${c.reference}`,
    adminUrl ? `Батлах: ${adminUrl}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}
