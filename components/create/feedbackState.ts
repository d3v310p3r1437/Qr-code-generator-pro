import { DEFAULT_QUESTION, FEEDBACK_LIMITS, type FeedbackContent } from '../../shared/qr/feedback';

export interface FeedbackState {
  name: string;
  question: string;
  intro: string;
  ask_comment: boolean;
  ask_contact: boolean;
  thanks: string;
}

export function emptyFeedback(): FeedbackState {
  return { name: '', question: DEFAULT_QUESTION, intro: '', ask_comment: true, ask_contact: false, thanks: '' };
}

export function feedbackFromContent(raw: unknown): FeedbackState {
  const c = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const s = (v: unknown) => (typeof v === 'string' ? v : '');
  return {
    name: s(c.name),
    question: s(c.question) || DEFAULT_QUESTION,
    intro: s(c.intro),
    ask_comment: c.ask_comment !== false,
    ask_contact: c.ask_contact === true,
    thanks: s(c.thanks),
  };
}

/** Field ids: fb-name, fb-question, fb-intro, fb-thanks. */
export function buildFeedback(f: FeedbackState): { content: FeedbackContent | null; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const name = f.name.trim();
  if (!name) errors['fb-name'] = 'Газар эсвэл арга хэмжээний нэрийг бичнэ үү.';
  else if (name.length > FEEDBACK_LIMITS.name) errors['fb-name'] = `Нэр ${FEEDBACK_LIMITS.name} тэмдэгтээс ихгүй байна.`;
  const question = f.question.trim();
  if (question.length > FEEDBACK_LIMITS.question) errors['fb-question'] = `Асуулт ${FEEDBACK_LIMITS.question} тэмдэгтээс ихгүй байна.`;
  const intro = f.intro.trim();
  if (intro.length > FEEDBACK_LIMITS.intro) errors['fb-intro'] = `Тайлбар ${FEEDBACK_LIMITS.intro} тэмдэгтээс ихгүй байна.`;
  const thanks = f.thanks.trim();
  if (thanks.length > FEEDBACK_LIMITS.thanks) errors['fb-thanks'] = `Талархлын үг ${FEEDBACK_LIMITS.thanks} тэмдэгтээс ихгүй байна.`;
  if (Object.keys(errors).length) return { content: null, errors };
  const content: FeedbackContent = { name, question: question || DEFAULT_QUESTION, ask_comment: f.ask_comment, ask_contact: f.ask_contact };
  if (intro) content.intro = intro;
  if (thanks) content.thanks = thanks;
  return { content, errors };
}
