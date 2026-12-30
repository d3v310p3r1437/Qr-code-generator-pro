import React from 'react';
import { useParams } from 'react-router-dom';
import { normalizeHttpUrl } from '../../shared/qr/payloads';
import { CenteredPage } from '../../components/AppLayout';
import { Icon } from '../../components/ui/icons';
import { usePublicQr } from './usePublicQr';
import { PublicError, PublicLoading, useTitle, MadeWith } from './PublicBits';

import { t } from '../../shared/i18n';
/** Shown on devices that are neither iOS nor Android (the scan redirect handles those). */
export default function AppPage() {
  const { id } = useParams<{ id: string }>();
  const { qr, error, loading, retry } = usePublicQr(id, ['app']);
  useTitle(qr?.title);

  if (error) return <PublicError text={error} retry={retry} />;
  if (loading || !qr) return <PublicLoading />;

  const ios = normalizeHttpUrl(qr.content?.iosUrl);
  const android = normalizeHttpUrl(qr.content?.androidUrl);
  const web = normalizeHttpUrl(qr.content?.fallbackUrl);

  return (
    <CenteredPage footer={t('QR Код Үүсгэгчээр бүтээв')}>
      <div className="card p-6 flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-[24px] font-bold leading-tight m-0 break-words">{qr.title}</h1>
          <p className="text-ink-2 m-0">{t('Төхөөрөмждөө тохирох дэлгүүрийг сонгоно уу.')}</p>
        </div>
        {ios && (
          <a className="btn btn-p min-h-12" href={ios} rel="noopener noreferrer">
            <Icon name="download" size={20} />
            {t('App Store-оос татах')}
          </a>
        )}
        {android && (
          <a className="btn btn-p min-h-12" href={android} rel="noopener noreferrer">
            <Icon name="play" size={20} />
            {t('Google Play-ээс татах')}
          </a>
        )}
        {web && (
          <a className="btn btn-s min-h-12" href={web} rel="noopener noreferrer">
            <Icon name="globe" size={20} />
            {t('Вэб хуудас нээх')}
          </a>
        )}
        {!ios && !android && !web && <p role="alert" className="m-0">{t('Татах холбоос тохируулагдаагүй байна.')}</p>}
      </div>
      <MadeWith show={qr.badge} />
    </CenteredPage>
  );
}
