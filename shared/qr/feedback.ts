import { translated } from '../i18n';
/**
 * Pure helpers for the feedback (rating) type. Shared by the editor, the server
 * and the public page, so all three agree on limits and on what is public.
 */

export const FEEDBACK_LIMITS = {
  name: 120,
  question: 200,
  intro: 500,
  thanks: 300,
  comment: 1000,
  contact: 120,
  /** Responses the owner's list returns at once. */
  page: 500,
} as const;

export const RATING_LABELS = translated(['Маш муу', 'Муу', 'Дунд', 'Сайн', 'Маш сайн'] as const);

export interface FeedbackContent {
  /** Business or event name shown on top. */
  name: string;
  /** The question above the stars. */
  question: string;
  intro?: string;
  ask_comment: boolean;
  ask_contact: boolean;
  /** Shown after sending. */
  thanks?: string;
  theme_color?: string;
}

export interface FeedbackResponse {
  id: string;
  rating: number;
  comment: string | null;
  contact: string | null;
  created_at: string;
}

export interface FeedbackSummary {
  count: number;
  /** One decimal, null when there are no responses. */
  average: number | null;
  /** Counts for 1 to 5 stars. */
  distribution: [number, number, number, number, number];
}

export const DEFAULT_QUESTION = 'Манай үйлчилгээг хэрхэн үнэлэх вэ?';
export const DEFAULT_THANKS = 'Баярлалаа! Таны санал бидэнд хүрлээ.';

const HEX = /^#[0-9a-fA-F]{6}$|^#[0-9a-fA-F]{3}$/;

function text(v: unknown, max: number): string | undefined {
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  return t ? t.slice(0, max) : undefined;
}

/** What the public page may see of a stored feedback content. */
export function sanitizeFeedback(raw: unknown): FeedbackContent {
  const c = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: FeedbackContent = {
    name: text(c.name, FEEDBACK_LIMITS.name) ?? '',
    question: text(c.question, FEEDBACK_LIMITS.question) ?? DEFAULT_QUESTION,
    ask_comment: c.ask_comment !== false,
    ask_contact: c.ask_contact === true,
  };
  const intro = text(c.intro, FEEDBACK_LIMITS.intro);
  if (intro) out.intro = intro;
  const thanks = text(c.thanks, FEEDBACK_LIMITS.thanks);
  if (thanks) out.thanks = thanks;
  if (typeof c.theme_color === 'string' && HEX.test(c.theme_color)) out.theme_color = c.theme_color;
  return out;
}

export function summarizeRatings(ratings: number[]): FeedbackSummary {
  const distribution: FeedbackSummary['distribution'] = [0, 0, 0, 0, 0];
  let sum = 0;
  let count = 0;
  for (const r of ratings) {
    if (!Number.isInteger(r) || r < 1 || r > 5) continue;
    distribution[r - 1]++;
    sum += r;
    count++;
  }
  return { count, average: count ? Math.round((sum / count) * 10) / 10 : null, distribution };
}

/** Trims a comment or contact; empty becomes null. Strips control characters but keeps line breaks in comments. */
export function cleanAnswerText(v: unknown, max: number, multiline: boolean): string | null {
  if (typeof v !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const stripped = v.replace(multiline ? /[\u0000-\u0009\u000b-\u001f\u007f]/g : /[\u0000-\u001f\u007f]/g, multiline ? '' : ' ');
  const t = stripped.replace(/\n{3,}/g, '\n\n').trim();
  return t ? t.slice(0, max) : null;
}
