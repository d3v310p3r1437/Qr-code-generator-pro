import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { CenteredPage } from '../../components/AppLayout';
import { Icon, type IconName } from '../../components/ui/icons';
import { useTitle } from './PublicBits';

import { t, translated } from '../../shared/i18n';
const REASONS: Record<string, { title: string; body: string; icon: IconName; tone: string }> = translated({
  not_found: {
    title: 'QR код олдсонгүй',
    body: 'Энэ код устгагдсан эсвэл идэвхгүй болсон байна. Кодыг байршуулсан байгууллагаас шинэ кодыг асууна уу.',
    icon: 'warn',
    tone: 'bg-danger-soft text-danger',
  },
  expired: {
    title: 'Энэ QR кодын хугацаа дууссан',
    body: 'Кодын эзэн тавьсан хугацаа дууссан тул нээгдэхгүй байна. Шаардлагатай бол кодыг байршуулсан байгууллагад хандана уу.',
    icon: 'clock',
    tone: 'bg-danger-soft text-danger',
  },
  limit: {
    title: 'Уншилтын хязгаарт хүрсэн',
    body: 'Энэ кодыг уншуулах боломжит тоо дууссан байна. Кодыг байршуулсан байгууллагад хандана уу.',
    icon: 'stop',
    tone: 'bg-warning-soft text-warning',
  },
  repeat: {
    title: 'Та энэ кодыг өмнө уншуулсан байна',
    body: 'Энэ кодыг нэг төхөөрөмжөөс нэг л удаа нээх боломжтой. Таны төхөөрөмжөөс өмнө нь уншуулсан тул дахин нээгдэхгүй.',
    icon: 'ok',
    tone: 'bg-warning-soft text-warning',
  },
  static: {
    title: 'Энэ QR кодыг шинэчлэх шаардлагатай',
    body: 'Код хуучин хэлбэрээр үүссэн тул ажиллахгүй байна. Кодын эзэн шинээр үүсгэж хэвлэх хэрэгтэй.',
    icon: 'warn',
    tone: 'bg-warning-soft text-warning',
  },
  error: {
    title: 'Түр алдаа гарлаа',
    body: 'Кодыг нээх үед алдаа гарлаа. Хэдэн минутын дараа дахин уншуулна уу.',
    icon: 'warn',
    tone: 'bg-warning-soft text-warning',
  },
});

/** Where the scan redirect sends people when a code cannot be opened. No window.close tricks. */
export default function QrErrorPage() {
  const [params] = useSearchParams();
  const reason = params.get('reason') ?? params.get('type') ?? 'error';
  const r = REASONS[reason] ?? (reason === 'limit_reached' ? REASONS.limit : REASONS.error);
  useTitle(r.title);

  return (
    <CenteredPage>
      <div className="card p-7 flex flex-col gap-3">
        <span aria-hidden="true" className={`inline-flex w-[52px] h-[52px] rounded-xl items-center justify-center ${r.tone}`}>
          <Icon name={r.icon} size={26} />
        </span>
        <h1 className="text-[22px] font-bold leading-tight m-0">{r.title}</h1>
        <p className="text-ink-2 m-0">{r.body}</p>
        <p className="text-[13px] text-muted m-0">{t('Та энэ хуудсыг хааж болно.')}</p>
      </div>
    </CenteredPage>
  );
}
