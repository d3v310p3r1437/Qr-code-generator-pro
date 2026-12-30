import React, { useEffect, useState } from 'react';
import { Logo, Icon } from './ui/icons';
import { canPromptInstall, dismissHint, hintDismissed, isIos, isStandalone, onInstallChange, promptInstall } from '../lib/pwa';

import { t } from '../shared/i18n';
/**
 * Offers to add the app to the home screen. On Android and desktop Chrome or
 * Edge it opens the browser's install dialog; on iPhone and iPad, where no
 * such dialog exists, it shows the three Share-menu steps.
 *
 * `inline` is the always-visible version for the settings page; the default
 * banner can be closed and stays away for 30 days.
 */
export function InstallHint({ inline = false }: { inline?: boolean }) {
  const [canPrompt, setCanPrompt] = useState(canPromptInstall);
  const [hidden, setHidden] = useState(() => !inline && hintDismissed());
  const [installed, setInstalled] = useState(isStandalone);
  const ios = typeof navigator !== 'undefined' && isIos();

  useEffect(() => onInstallChange(() => setCanPrompt(canPromptInstall())), []);
  useEffect(() => {
    const mq = window.matchMedia?.('(display-mode: standalone)');
    const on = () => setInstalled(isStandalone());
    mq?.addEventListener?.('change', on);
    return () => mq?.removeEventListener?.('change', on);
  }, []);

  if (installed) {
    return inline ? <p className="text-sm text-ink-2 m-0">{t('Апп таны нүүр дэлгэцэнд нэмэгдсэн байна.')}</p> : null;
  }
  if (!inline && (hidden || (!canPrompt && !ios))) return null;

  async function install() {
    if (await promptInstall()) setHidden(true);
  }

  function close() {
    dismissHint();
    setHidden(true);
  }

  const body = (
    <>
      {canPrompt ? (
        <button type="button" className="btn btn-p self-start" onClick={install}>
          <Icon name="plus" size={16} />
          {t('Нүүр дэлгэцэнд нэмэх')}
        </button>
      ) : ios ? (
        <ol className="m-0 pl-5 text-sm text-ink-2 flex flex-col gap-1">
          <li>
            {t('Хөтчийн')}{' '}<strong className="text-ink">{t('Хуваалцах')}</strong>{' '}{t('товчийг (дээшээ сумтай дөрвөлжин) дарна.')}
          </li>
          <li>
            {t('Жагсаалтаас')}{' '}<strong className="text-ink">{t('Нүүр дэлгэцэнд нэмэх')}</strong>{' '}{t('(Add to Home Screen)-ийг сонгоно.')}
          </li>
          <li>
            {t('Баруун дээд буланд')}{' '}<strong className="text-ink">{t('Нэмэх')}</strong>{' '}{t('(Add) дарна.')}
          </li>
        </ol>
      ) : (
        <p className="text-sm text-ink-2 m-0">
          {t('Chrome эсвэл Edge хөтчийн цэснээс «Апп суулгах» эсвэл «Нүүр дэлгэцэнд нэмэх»-ийг сонгоно уу.')}
        </p>
      )}
    </>
  );

  if (inline) return <div className="flex flex-col gap-3">{body}</div>;

  return (
    <aside aria-labelledby="install-h" className="card p-4 flex gap-3 items-start bg-primary-soft border-primary-tint">
      <Logo size={40} />
      <div className="flex-1 min-w-0 flex flex-col gap-2">
        <div>
          <h2 id="install-h" className="text-base font-bold m-0">{t('Апп шиг ашиглах')}</h2>
          <p className="text-sm text-ink-2 m-0">{t('Нүүр дэлгэцэндээ нэмбэл нэг товшилтоор, бүтэн дэлгэцээр нээгдэнэ.')}</p>
        </div>
        {body}
      </div>
      <button type="button" className="btn btn-s cq-icon-btn flex-none !border-transparent !bg-transparent" onClick={close} aria-label={t('Санал болголтыг хаах')} title={t('Хаах')}>
        <Icon name="close" size={18} />
      </button>
    </aside>
  );
}
