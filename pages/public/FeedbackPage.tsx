import React, { useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { apiFetch, mapError } from '../../lib/api';
import { DEFAULT_THANKS, FEEDBACK_LIMITS, RATING_LABELS, sanitizeFeedback } from '../../shared/qr/feedback';
import { usePublicQr } from './usePublicQr';
import { PublicError, PublicLoading, useTitle, MadeWith } from './PublicBits';
import { hex, readable } from './colors';
import { SURFACE, useTheme } from '../../lib/theme';
import { BusyMark } from '../../components/ui/Spinner';

import { t, tr } from '../../shared/i18n';
function Star({ filled }: { filled: boolean }) {
  return (
    <svg width="36" height="36" viewBox="0 0 24 24" aria-hidden="true" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
      <path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z" />
    </svg>
  );
}

export default function FeedbackPage() {
  const { id } = useParams<{ id: string }>();
  const { qr, error, loading, retry } = usePublicQr(id, ['feedback']);
  const form = sanitizeFeedback(qr?.content);
  useTitle(form.name || qr?.title);

  const mode = useTheme().theme;
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [contact, setContact] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [needRating, setNeedRating] = useState(false);
  const starsRef = useRef<HTMLDivElement>(null);
  const doneRef = useRef<HTMLHeadingElement>(null);

  if (error) return <PublicError text={error} retry={retry} />;
  if (loading || !qr) return <PublicLoading />;

  const theme = hex(form.theme_color, '#2F5D50');
  const onTheme = readable('#FFFFFF', theme);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (sending) return;
    if (!rating) {
      setNeedRating(true);
      starsRef.current?.querySelector<HTMLInputElement>('input')?.focus();
      return;
    }
    setSending(true);
    setSendError(null);
    try {
      const body: Record<string, unknown> = { rating };
      if (form.ask_comment && comment.trim()) body.comment = comment.trim().slice(0, FEEDBACK_LIMITS.comment);
      if (form.ask_contact && contact.trim()) body.contact = contact.trim().slice(0, FEEDBACK_LIMITS.contact);
      await apiFetch(`/api/public/qr-codes/${encodeURIComponent(id ?? '')}/feedback`, { method: 'POST', auth: false, body });
      setSent(true);
      requestAnimationFrame(() => doneRef.current?.focus());
    } catch (err) {
      setSendError(mapError(err));
    } finally {
      setSending(false);
    }
  }

  return (
    <div lang="mn" className="min-h-screen flex flex-col bg-paper">
      <header style={{ background: theme, color: onTheme }} className="px-5 pt-8 pb-6">
        <div className="max-w-[560px] mx-auto flex flex-col gap-2">
          <h1 className="text-[26px] font-bold leading-tight m-0 break-words">{form.name || qr.title}</h1>
          {form.intro && <p className="m-0 whitespace-pre-line break-words opacity-95">{form.intro}</p>}
        </div>
      </header>

      <main id="main" className="flex-1 w-full max-w-[560px] mx-auto px-4 py-6 box-border">
        {sent ? (
          <div className="card px-6 py-10 flex flex-col items-center gap-4 text-center">
            <span aria-hidden="true" className="grid place-items-center w-16 h-16 rounded-full" style={{ background: theme, color: onTheme }}>
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 12.5l4.5 4.5L19 7.5" />
              </svg>
            </span>
            <h2 ref={doneRef} tabIndex={-1} className="text-xl font-bold m-0 outline-none">
              {form.thanks || t(DEFAULT_THANKS)}
            </h2>
          </div>
        ) : (
          <form className="card px-5 py-6 flex flex-col gap-6" onSubmit={submit} noValidate>
            <fieldset className="border-0 m-0 p-0 min-w-0" aria-describedby={needRating && !rating ? 'fb-rating-e' : undefined}>
              <legend className="text-[18px] font-bold mb-3 p-0">{tr(form.question)}</legend>
              <div ref={starsRef} className="flex gap-1" style={{ color: readable(theme, SURFACE[mode], 3) }}>
                {RATING_LABELS.map((label, i) => {
                  const value = i + 1;
                  return (
                    <label key={value} className="cursor-pointer rounded-md focus-within:outline focus-within:outline-2" style={{ outlineColor: readable(theme, SURFACE[mode], 3) }}>
                      <input
                        type="radio"
                        name="rating"
                        value={value}
                        checked={rating === value}
                        onChange={() => {
                          setRating(value);
                          setNeedRating(false);
                        }}
                        className="sr-only"
                      />
                      <Star filled={value <= rating} />
                      <span className="sr-only">
                        {t('{value} од, {label}', { value, label })}
                      </span>
                    </label>
                  );
                })}
              </div>
              <p className="m-0 mt-2 text-[14px] text-ink-2" aria-live="polite">
                {rating ? RATING_LABELS[rating - 1] : t('Од дээр дарж үнэлнэ үү.')}
              </p>
              {needRating && !rating && (
                <p id="fb-rating-e" role="alert" className="m-0 mt-1 text-[14px] text-danger">
                  {t('Үнэлгээгээ сонгоно уу.')}
                </p>
              )}
            </fieldset>

            {form.ask_comment && (
              <div>
                <label className="lbl" htmlFor="fb-comment">
                  {t('Сэтгэгдэл (заавал биш)')}
                </label>
                <textarea id="fb-comment" className="in" rows={4} maxLength={FEEDBACK_LIMITS.comment} value={comment} onChange={(e) => setComment(e.target.value)} style={{ resize: 'vertical' }} />
              </div>
            )}
            {form.ask_contact && (
              <div>
                <label className="lbl" htmlFor="fb-contact">
                  {t('Утас эсвэл имэйл (заавал биш)')}
                </label>
                <input id="fb-contact" className="in" autoComplete="off" maxLength={FEEDBACK_LIMITS.contact} value={contact} onChange={(e) => setContact(e.target.value)} aria-describedby="fb-contact-h" />
                <p id="fb-contact-h" className="hint">
                  {t('Хариу авахыг хүсвэл үлдээнэ үү.')}
                </p>
              </div>
            )}

            {sendError && (
              <p role="alert" className="m-0 text-danger">
                {sendError}
              </p>
            )}
            <button type="submit" className="btn btn-p" disabled={sending} style={{ background: theme, borderColor: theme, color: onTheme }}>
              {sending && <BusyMark />}
              {sending ? t('Илгээж байна…') : t('Илгээх')}
            </button>
          </form>
        )}
      </main>
      <MadeWith show={qr.badge} />
    </div>
  );
}
