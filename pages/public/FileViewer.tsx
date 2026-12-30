import React, { useState } from 'react';
import { useParams } from 'react-router-dom';
import { safeFileName } from '../../shared/qr/payloads';
import { Icon } from '../../components/ui/icons';
import { usePublicQr } from './usePublicQr';
import { httpsUrl, PublicError, PublicLoading, text, useTitle, MadeWith } from './PublicBits';

import { t } from '../../shared/i18n';
/** File types we preview inline. Everything else (and never HTML/SVG) is download-only. */
const IMAGE = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

function sizeLabel(bytes: unknown): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export default function FileViewer() {
  const { id } = useParams<{ id: string }>();
  const { qr, error, loading, retry } = usePublicQr(id, ['file']);
  const [previewFailed, setPreviewFailed] = useState(false);
  useTitle(qr?.title);

  if (error) return <PublicError text={error} retry={retry} />;
  if (loading || !qr) return <PublicLoading />;

  const url = httpsUrl(qr.file_url);
  const mime = (qr.file_type ?? '').toLowerCase().split(';')[0].trim();
  const fileName = text(qr.content?.fileName) || 'file';
  let downloadUrl: string | null = null;
  if (url) {
    const u = new URL(url);
    u.searchParams.set('download', safeFileName(fileName) || 'file');
    downloadUrl = u.toString();
  }
  const kind = IMAGE.includes(mime) ? 'image' : mime === 'application/pdf' ? 'pdf' : mime === 'video/mp4' ? 'video' : mime === 'audio/mpeg' ? 'audio' : 'none';

  return (
    <div className="min-h-screen flex flex-col">
      <header className="bg-surface border-b border-line">
        <div className="max-w-[960px] mx-auto px-5 py-4 flex flex-wrap items-center gap-4 justify-between">
          <div className="min-w-0">
            <h1 className="text-[22px] font-bold leading-tight m-0 break-words">{qr.title || fileName}</h1>
            <p className="text-sm text-ink-2 m-0 break-all">{fileName}{sizeLabel(qr.content?.size) ? `, ${sizeLabel(qr.content?.size)}` : ''}</p>
          </div>
          {downloadUrl && (
            <a className="btn btn-p" href={downloadUrl} rel="noopener noreferrer">
              <Icon name="download" />
              {t('Татах')}
            </a>
          )}
        </div>
      </header>
      <main id="main" className="flex-1 w-full max-w-[960px] mx-auto px-5 py-6 box-border flex flex-col gap-4">
        {!url ? (
          <div role="alert" className="card p-6">
            <p className="m-0">{t('Файл олдсонгүй. Кодыг байршуулсан байгууллагаас асууна уу.')}</p>
          </div>
        ) : kind === 'none' || previewFailed ? (
          <div className="card p-8 flex flex-col items-center gap-3 text-center">
            <span className="text-primary"><Icon name="file" size={48} strokeWidth={1.6} /></span>
            <p className="m-0 text-ink-2">{t('Энэ файлыг хөтөч дээр шууд харуулах боломжгүй. «Татах» товчийг дарж төхөөрөмждөө хадгална уу.')}</p>
          </div>
        ) : kind === 'image' ? (
          <img src={url} alt={qr.title || fileName} className="max-w-full h-auto mx-auto rounded-lg border border-line bg-white" onError={() => setPreviewFailed(true)} />
        ) : kind === 'pdf' ? (
          <object data={url} type="application/pdf" aria-label={qr.title || fileName} className="w-full h-[75vh] rounded-lg border border-line bg-white">
            <p className="p-6 m-0">{t('PDF-ийг энд харуулах боломжгүй байна. «Татах» товчийг дарна уу.')}</p>
          </object>
        ) : kind === 'video' ? (
          <video src={url} controls preload="metadata" className="w-full rounded-lg bg-black" aria-label={qr.title || fileName} onError={() => setPreviewFailed(true)} />
        ) : (
          <audio src={url} controls preload="metadata" className="w-full" aria-label={qr.title || fileName} onError={() => setPreviewFailed(true)} />
        )}
        {url && <p className="hint m-0">{t('Аюулгүй байдлын үүднээс холбоос 10 минут хүчинтэй. Дууссан бол хуудсаа дахин ачаална уу.')}</p>}
      </main>
      <MadeWith show={qr.badge} />
    </div>
  );
}
