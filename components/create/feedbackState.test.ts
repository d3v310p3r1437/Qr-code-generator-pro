import { describe, expect, it } from 'vitest';
import { DEFAULT_QUESTION } from '../../shared/qr/feedback';
import { buildFeedback, emptyFeedback, feedbackFromContent } from './feedbackState';

describe('buildFeedback', () => {
  it('needs a name', () => {
    expect(buildFeedback(emptyFeedback()).errors).toEqual({ 'fb-name': 'Газар эсвэл арга хэмжээний нэрийг бичнэ үү.' });
  });
  it('trims and drops empty optional text', () => {
    const r = buildFeedback({ ...emptyFeedback(), name: ' Хангай ', question: ' ', intro: ' ', thanks: ' Баярлалаа ' });
    expect(r.content).toEqual({ name: 'Хангай', question: DEFAULT_QUESTION, ask_comment: true, ask_contact: false, thanks: 'Баярлалаа' });
  });
  it('round-trips saved content', () => {
    const saved = { name: 'A', question: 'Q?', intro: 'I', ask_comment: false, ask_contact: true, thanks: 'T' };
    expect(buildFeedback(feedbackFromContent(saved)).content).toEqual(saved);
  });
});
