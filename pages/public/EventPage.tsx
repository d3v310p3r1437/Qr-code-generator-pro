import React from 'react';
import { useParams } from 'react-router-dom';
import { DEFAULT_TZ, isValidTimeZone, parseDateTimeInZone, type EventContent } from '../../shared/qr/payloads';
import { CenteredPage } from '../../components/AppLayout';
import { Icon } from '../../components/ui/icons';
import { fmtDate, timeIn, tzName, weekdayIn } from '../../components/qrMeta';
import { usePublicQr } from './usePublicQr';
import { PublicError, PublicLoading, text, useTitle, MadeWith } from './PublicBits';

import { t } from '../../shared/i18n';
function offsetLabel(date: Date, tz: string): string {
  try {
    const part = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' })
      .formatToParts(date).find((p) => p.type === 'timeZoneName')?.value;
    return part ? part.replace('GMT', 'UTC') : '';
  } catch {
    return '';
  }
}

export default function EventPage() {
  const { id } = useParams<{ id: string }>();
  const { qr, error, loading, retry } = usePublicQr(id, ['event']);
  const c = (qr?.content ?? {}) as EventContent;
  useTitle(text(c.title) || qr?.title);

  if (error) return <PublicError text={error} retry={retry} />;
  if (loading || !qr) return <PublicLoading />;

  const tz = c.tz && isValidTimeZone(c.tz) ? c.tz : DEFAULT_TZ;
  const start = parseDateTimeInZone(c.startDate, tz);
  const end = parseDateTimeInZone(c.endDate, tz);
  const sameDay = start && end && fmtDate(start.toISOString(), tz) === fmtDate(end.toISOString(), tz);
  const when = start
    ? `${fmtDate(start.toISOString(), tz)}, ${weekdayIn(start, tz)} ${timeIn(start, tz)}${end ? ` – ${sameDay ? '' : `${fmtDate(end.toISOString(), tz)} `}${timeIn(end, tz)}` : ''}`
    : '';

  return (
    <CenteredPage footer={t('QR Код Үүсгэгчээр бүтээв')}>
      <div className="card p-6 flex flex-col gap-4">
        <span aria-hidden="true" className="inline-flex w-[52px] h-[52px] rounded-xl bg-primary-tint text-primary items-center justify-center">
          <Icon name="calendar" size={26} />
        </span>
        <h1 className="text-[24px] font-bold leading-tight m-0 break-words">{text(c.title) || qr.title}</h1>
        <dl className="m-0 flex flex-col gap-3">
          {when && (
            <div>
              <dt className="text-[13px] font-semibold text-ink-2">{t('Хэзээ')}</dt>
              <dd className="m-0 font-semibold">{when}</dd>
              <dd className="m-0 text-[13px] text-ink-2">{t('Цагийн бүс: {tzName}{v}', { tzName: tzName(tz), v: start ? ` (${offsetLabel(start, tz)})` : '' })}</dd>
            </div>
          )}
          {text(c.location) && (
            <div>
              <dt className="text-[13px] font-semibold text-ink-2">{t('Байршил')}</dt>
              <dd className="m-0 font-semibold break-words">{text(c.location)}</dd>
            </div>
          )}
          {text(c.description) && (
            <div>
              <dt className="text-[13px] font-semibold text-ink-2">{t('Тайлбар')}</dt>
              <dd className="m-0 whitespace-pre-line break-words">{text(c.description)}</dd>
            </div>
          )}
        </dl>
        <a className="btn btn-p min-h-12" href={`/api/public/qr-codes/${encodeURIComponent(qr.id)}/ics`}>
          <Icon name="calendar" size={20} />
          {t('Хуанлид нэмэх')}
        </a>
        <p className="hint m-0">{t('Товч дарахад таны утас эсвэл компьютерийн хуанлид нэмэх файл татагдана.')}</p>
      </div>
      <MadeWith show={qr.badge} />
    </CenteredPage>
  );
}
