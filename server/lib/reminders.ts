/**
 * Reminder emails before a trial or paid period ends: 7 days and 1 day before (migration 0017
 * keeps them to once per end date). Written in the person's chosen language, Mongolian by default.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { logError } from './errors.js';
import { emailConfigured, sendEmail } from './email.js';

type Lang = 'mn' | 'en' | 'ru' | 'ko';
const LANGS: Lang[] = ['mn', 'en', 'ru', 'ko'];

export interface DueReminder {
  user_id: string;
  deadline: string;
  kind: '7d' | '1d';
  plan_code: string;
  on_trial: boolean;
  email: string;
  lang: string | null;
}

const PLAN_NAMES: Record<Lang, Record<string, string>> = {
  mn: { basic: 'Энгийн', business: 'Бизнес' },
  en: { basic: 'Basic', business: 'Business' },
  ru: { basic: 'Базовый', business: 'Бизнес' },
  ko: { basic: '베이직', business: '비즈니스' },
};

const LOCALES: Record<Lang, string> = { mn: 'mn-MN', en: 'en-US', ru: 'ru-RU', ko: 'ko-KR' };

/** The end date as people there write it, in Ulaanbaatar time. */
export function fmtDeadline(iso: string, lang: Lang): string {
  const d = new Date(iso);
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ulaanbaatar', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const [y, m, day] = [get('year'), get('month'), get('day')];
  if (lang === 'ru') return `${day}.${m}.${y}`;
  if (lang === 'en') return new Intl.DateTimeFormat(LOCALES.en, { timeZone: 'Asia/Ulaanbaatar', month: 'short', day: 'numeric', year: 'numeric' }).format(d);
  return `${y}.${m}.${day}`;
}

export function reminderEmail(r: Pick<DueReminder, 'deadline' | 'plan_code' | 'on_trial' | 'lang'>, appUrl: string | null, now = Date.now()): { subject: string; text: string } {
  const lang: Lang = LANGS.includes(r.lang as Lang) ? (r.lang as Lang) : 'mn';
  const days = Math.max(1, Math.ceil((Date.parse(r.deadline) - now) / 86_400_000));
  const date = fmtDeadline(r.deadline, lang);
  const plan = PLAN_NAMES[lang][r.plan_code] ?? r.plan_code;
  const link = appUrl ? `${appUrl}/billing` : '';
  switch (lang) {
    case 'en': {
      const what = r.on_trial ? 'Your free trial' : `Your ${plan} plan`;
      return {
        subject: `${what} ends in ${days} ${days === 1 ? 'day' : 'days'}`,
        text: [
          'Hello,',
          '',
          `${what} on QR Manager ends on ${date}. After that, your printed QR codes keep working, but some features will be locked.`,
          link ? `To extend it, open: ${link}` : 'To extend it, open «My plan» in the app.',
          '',
          'QR Manager',
        ].join('\n'),
      };
    }
    case 'ru': {
      const what = r.on_trial ? 'Ваш пробный период' : `Ваш тариф «${plan}»`;
      return {
        subject: `${what} закончится через ${days} дн.`,
        text: [
          'Здравствуйте!',
          '',
          `${what} в QR Manager закончится ${date}. Напечатанные QR-коды продолжат работать, но часть функций будет недоступна.`,
          link ? `Продлить: ${link}` : 'Продлить можно в разделе «Мой тариф».',
          '',
          'QR Manager',
        ].join('\n'),
      };
    }
    case 'ko': {
      const what = r.on_trial ? '무료 체험 기간이' : `${plan} 요금제가`;
      return {
        subject: `${what} ${days}일 후 종료됩니다`,
        text: [
          '안녕하세요.',
          '',
          `QR Manager의 ${what} ${date}에 종료됩니다. 인쇄된 QR 코드는 계속 작동하지만 일부 기능이 제한됩니다.`,
          link ? `연장하기: ${link}` : '앱의 «내 요금제»에서 연장할 수 있습니다.',
          '',
          'QR Manager',
        ].join('\n'),
      };
    }
    default: {
      const what = r.on_trial ? 'Таны туршилтын хугацаа' : `Таны ${plan} багцын эрх`;
      return {
        subject: `${what} ${days} хоногийн дараа дуусна`,
        text: [
          'Сайн байна уу,',
          '',
          `QR Manager дээрх ${what.charAt(0).toLowerCase()}${what.slice(1)} ${date}-нд дуусна. Дууссаны дараа хэвлэсэн QR кодууд уншигдсаар байх ч зарим боломж хаагдана.`,
          link ? `Сунгах бол: ${link}` : 'Сунгах бол апп-ын «Миний багц» хэсгийг нээнэ үү.',
          '',
          'QR Manager',
        ].join('\n'),
      };
    }
  }
}

/** Sends the reminders that are due. Returns how many went out; skipped without email or migration 0017. */
export async function sendDueReminders(admin: SupabaseClient, appUrl: string | null, limit = 30): Promise<number> {
  if (!emailConfigured()) return 0;
  const { data, error } = await admin.rpc('billing_reminders_claim', { p_limit: limit });
  if (error) {
    if (error.code !== 'PGRST202') logError('reminders.claim', error);
    return 0;
  }
  let sent = 0;
  for (const r of (data ?? []) as DueReminder[]) {
    const ok = r.email ? await sendEmail({ to: r.email, ...reminderEmail(r, appUrl) }) : false;
    if (ok) {
      sent++;
      continue;
    }
    const rel = await admin.rpc('billing_reminder_release', { p_user: r.user_id, p_deadline: r.deadline, p_kind: r.kind });
    if (rel.error) logError('reminders.release', rel.error);
  }
  return sent;
}
