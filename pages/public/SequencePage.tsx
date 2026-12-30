import React, { useRef } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { publicSequence } from '../../shared/qr/imageSequence';
import { Icon } from '../../components/ui/icons';
import { usePublicQr } from './usePublicQr';
import { httpsUrl, PublicError, PublicLoading, useTitle, MadeWith } from './PublicBits';

import { t } from '../../shared/i18n';
/**
 * The picture of one scan of an "image sequence" code. /r/{id} counts the scan,
 * picks the picture and sends the visitor here with a 30-minute token in ?t=.
 * Without a valid token the page shows no picture and asks to scan the code.
 */
export default function SequencePage() {
  const { id } = useParams<{ id: string }>();
  const [params] = useSearchParams();
  const token = params.get('t');
  const { qr, error, loading, retry } = usePublicQr(id, ['image_sequence'], token);
  const retried = useRef(false);
  const content = publicSequence(qr?.content);
  useTitle(content.heading || qr?.title);

  if (error) return <PublicError text={error} retry={retry} />;
  if (loading || !qr) return <PublicLoading />;

  const url = httpsUrl(qr.image?.url);
  const heading = content.heading || qr.title || t('Зураг');
  let downloadUrl: string | null = null;
  if (url) {
    const u = new URL(url);
    u.searchParams.set('download', 'zurag');
    downloadUrl = u.toString();
  }

  return (
    <div className="min-h-screen flex flex-col">
      <header className="bg-surface border-b border-line">
        <div className="max-w-[720px] mx-auto px-5 py-4 flex flex-wrap items-center gap-4 justify-between">
          <h1 className="text-[22px] font-bold leading-tight m-0 break-words min-w-0">{heading}</h1>
          {downloadUrl && (
            <a className="btn btn-p" href={downloadUrl} rel="noopener noreferrer">
              <Icon name="download" />
              {t('Хадгалах')}
            </a>
          )}
        </div>
      </header>
      <main id="main" className="flex-1 w-full max-w-[720px] mx-auto px-5 py-6 box-border flex flex-col gap-4">
        {url ? (
          <>
            <img
              src={url}
              alt={heading}
              className="max-w-full h-auto mx-auto rounded-lg border border-line bg-white"
              onError={() => {
                // The signed link lives 10 minutes: ask for a fresh one once.
                if (!retried.current) {
                  retried.current = true;
                  retry();
                }
              }}
            />
            {content.caption && <p className="m-0 text-ink-2 whitespace-pre-line">{content.caption}</p>}
            <p className="hint m-0">{t('Энэ зураг таны уншуулсанд зориулагдсан. Хуудсыг дахин нээхэд мөн энэ зураг харагдана.')}</p>
          </>
        ) : (
          <div role="status" className="card p-8 flex flex-col items-center gap-3 text-center">
            <span className="text-primary">
              <Icon name="qr" size={48} strokeWidth={1.6} />
            </span>
            <p className="m-0">
              {token
                ? t('Энэ холбоосын хугацаа дууссан байна. Зургаа харахын тулд QR кодыг утасныхаа камераар дахин уншуулна уу.')
                : t('Зураг харахын тулд QR кодыг утасныхаа камераар уншуулна уу.')}
            </p>
          </div>
        )}
      </main>
      <MadeWith show={qr?.badge} />
    </div>
  );
}
