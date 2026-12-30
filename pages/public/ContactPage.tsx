import React from 'react';
import { useParams } from 'react-router-dom';
import { isEmail, normalizeHttpUrl, normalizePhone, type VCardContent } from '../../shared/qr/payloads';
import { CenteredPage } from '../../components/AppLayout';
import { Icon } from '../../components/ui/icons';
import { usePublicQr } from './usePublicQr';
import { PublicError, PublicLoading, text, useTitle, MadeWith } from './PublicBits';

import { t } from '../../shared/i18n';
export default function ContactPage() {
  const { id } = useParams<{ id: string }>();
  const { qr, error, loading, retry } = usePublicQr(id, ['vcard', 'vcard_bulk']);
  const c = (qr?.content ?? {}) as VCardContent;
  const name = [text(c.lastName), text(c.firstName)].filter(Boolean).join(' ') || text(c.organization) || qr?.title || '';
  useTitle(name);

  if (error) return <PublicError text={error} retry={retry} />;
  if (loading || !qr) return <PublicLoading />;

  const org = [text(c.organization), text(c.department)].filter(Boolean).join(', ');
  const mobile = normalizePhone(c.personalPhone);
  const work = normalizePhone(c.phone);
  const email = isEmail(text(c.email)) ? text(c.email) : null;
  const web = normalizeHttpUrl(c.website);
  const rows: { term: string; node: React.ReactNode }[] = [];
  if (mobile) rows.push({ term: t('Гар утас'), node: <a href={`tel:${mobile}`}>{text(c.personalPhone)}</a> });
  if (work) rows.push({ term: t('Ажлын утас'), node: <a href={`tel:${work}`}>{text(c.phone)}</a> });
  if (email) rows.push({ term: t('Имэйл'), node: <a className="break-all" href={`mailto:${email}`}>{email}</a> });
  if (web) rows.push({ term: t('Вэб'), node: <a className="break-all" href={web} rel="noopener noreferrer">{web.replace(/^https?:\/\//, '').replace(/\/$/, '')}</a> });
  if (text(c.address)) rows.push({ term: t('Хаяг'), node: text(c.address) });
  if (text(c.note)) rows.push({ term: t('Тэмдэглэл'), node: <span className="whitespace-pre-line">{text(c.note)}</span> });

  return (
    <CenteredPage footer={t('QR Код Үүсгэгчээр бүтээв')}>
      <div className="card p-6 flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-[24px] font-bold leading-tight m-0 break-words">{name}</h1>
          {(text(c.title) || org) && <p className="text-ink-2 m-0">{[text(c.title), org].filter(Boolean).join(', ')}</p>}
        </div>
        <a className="btn btn-p min-h-12" href={`/api/public/qr-codes/${encodeURIComponent(qr.id)}/vcard`}>
          <Icon name="userPlus" size={20} />
          {t('Харилцагчаар хадгалах')}
        </a>
        {rows.length > 0 && (
          <dl className="m-0 flex flex-col gap-3">
            {rows.map((r) => (
              <div key={r.term}>
                <dt className="text-[13px] font-semibold text-ink-2">{r.term}</dt>
                <dd className="m-0 font-semibold">{r.node}</dd>
              </div>
            ))}
          </dl>
        )}
        <p className="hint m-0">{t('«Харилцагчаар хадгалах» товч таны утасны харилцагчийн жагсаалтад нэмэх файл татна.')}</p>
      </div>
      <MadeWith show={qr.badge} />
    </CenteredPage>
  );
}
