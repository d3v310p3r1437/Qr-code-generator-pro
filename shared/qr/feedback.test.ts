import { describe, expect, it } from 'vitest';
import { DEFAULT_QUESTION, cleanAnswerText, sanitizeFeedback, summarizeRatings } from './feedback';

describe('sanitizeFeedback', () => {
  it('keeps public fields only and fills defaults', () => {
    expect(sanitizeFeedback({ name: ' Хангай ', secret: 'x', theme_color: 'red', ask_comment: false })).toEqual({
      name: 'Хангай',
      question: DEFAULT_QUESTION,
      ask_comment: false,
      ask_contact: false,
    });
    expect(sanitizeFeedback(null).ask_comment).toBe(true);
  });
});

describe('summarizeRatings', () => {
  it('counts stars and rounds the average to one decimal', () => {
    expect(summarizeRatings([5, 4, 4, 1, 9, 2.5])).toEqual({ count: 4, average: 3.5, distribution: [1, 0, 0, 2, 1] });
    expect(summarizeRatings([])).toEqual({ count: 0, average: null, distribution: [0, 0, 0, 0, 0] });
  });
});

describe('cleanAnswerText', () => {
  it('trims, limits and drops control characters', () => {
    expect(cleanAnswerText('  hi\u0000 there\n\n\n\nbye ', 100, true)).toBe('hi there\n\nbye');
    expect(cleanAnswerText('a\nb', 100, false)).toBe('a b');
    expect(cleanAnswerText('   ', 100, true)).toBeNull();
    expect(cleanAnswerText(5, 100, true)).toBeNull();
    expect(cleanAnswerText('abcdef', 3, false)).toBe('abc');
  });
});
