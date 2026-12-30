import React, { useEffect } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { MeProvider, useMe, useSession } from '../lib/profile';
import { mapError } from '../lib/api';
import { isSupabaseConfigured, SUPABASE_CONFIG_ERROR } from '../services/supabaseClient';
import { AppLayout, CenteredPage } from './AppLayout';
import { PageLoader } from './ui/Spinner';
import { Icon } from './ui/icons';

import { t } from '../shared/i18n';
/** Guard for the signed-in app: needs a session and a usable profile (GET /api/me). */
export function RequireAuth() {
  const { session, loading } = useSession();
  const location = useLocation();

  if (!isSupabaseConfigured) return <ConfigMissing />;
  if (loading) return <PageLoader />;
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;

  return (
    <MeProvider userId={session.user.id}>
      <MeGate />
    </MeProvider>
  );
}

function MeGate() {
  const { me, loading, error, refresh } = useMe();
  const { signOut } = useSession();
  const navigate = useNavigate();
  const location = useLocation();

  // Refresh the quota counter whenever the person comes back to their list.
  useEffect(() => {
    if (me && location.pathname === '/dashboard') refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);

  useEffect(() => {
    if (error?.code === 'unauthorized') {
      signOut().then(() => navigate('/login', { replace: true, state: { expired: true } }));
    }
  }, [error, signOut, navigate]);

  if (error && (error.code === 'no_profile' || error.code === 'account_expired' || error.code === 'unauthorized')) {
    return <AccountProblem code={error.code} />;
  }
  if (!me && loading) return <PageLoader />;
  if (!me) {
    return (
      <CenteredPage>
        <div role="alert" className="card p-7 flex flex-col gap-3">
          <h1 className="text-[22px] font-bold m-0">{t('Бүртгэлийн мэдээллийг ачаалж чадсангүй')}</h1>
          <p className="text-ink-2 m-0">{error ? mapError(error) : t('Системд алдаа гарлаа. Дахин оролдоно уу.')}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-p" onClick={() => refresh()}>{t('Дахин оролдох')}</button>
            <button type="button" className="btn btn-s" onClick={() => signOut()}>{t('Гарах')}</button>
          </div>
        </div>
      </CenteredPage>
    );
  }
  return <AppLayout />;
}

function AccountProblem({ code }: { code: 'no_profile' | 'account_expired' | 'unauthorized' }) {
  const { signOut } = useSession();
  const navigate = useNavigate();
  const text = {
    no_profile: {
      title: t('Таны бүртгэл бүрэн үүсээгүй байна'),
      body: t('Энэ имэйлээр нэвтэрсэн ч хэрэглэгчийн эрх үүсээгүй байна. Сайтын админд хандана уу.'),
    },
    account_expired: {
      title: t('Таны эрхийн хугацаа дууссан байна'),
      body: t('Шинээр QR код үүсгэх, засах боломжгүй боллоо. Дахин нэвтэрч «Миний багц» хэсгээс эрхээ сунгана уу.'),
    },
    unauthorized: {
      title: t('Нэвтрэх хугацаа дууссан'),
      body: t('Дахин нэвтэрнэ үү.'),
    },
  }[code];
  return (
    <CenteredPage>
      <div role="alert" className="card p-7 flex flex-col gap-3">
        <span className="inline-flex w-[52px] h-[52px] rounded-xl bg-warning-soft text-warning items-center justify-center">
          <Icon name="warn" size={26} />
        </span>
        <h1 className="text-[22px] font-bold leading-tight m-0">{text.title}</h1>
        <p className="text-ink-2 m-0">{text.body}</p>
        <button
          type="button"
          className="btn btn-p"
          onClick={async () => {
            await signOut();
            navigate('/login', { replace: true });
          }}
        >
          {t('Гарах')}
        </button>
      </div>
    </CenteredPage>
  );
}

function ConfigMissing() {
  return (
    <CenteredPage>
      <div role="alert" className="card p-7 flex flex-col gap-3">
        <h1 className="text-[22px] font-bold m-0">{t('Тохиргоо дутуу байна')}</h1>
        <p className="text-ink-2 m-0">{t('{SUPABASE_CONFIG_ERROR} Сайтын админ орчны хувьсагчаа тохируулаад дахин build хийх шаардлагатай.', { SUPABASE_CONFIG_ERROR })}</p>
      </div>
    </CenteredPage>
  );
}

/** Only for admins; others see a short notice instead of an empty page. */
export function RequireAdmin({ children }: { children: React.ReactNode }) {
  const { me } = useMe();
  if (me?.role !== 'admin') {
    return (
      <div role="alert" className="card p-8 flex flex-col gap-3 items-start">
        <h1 className="text-[22px] font-bold m-0">{t('Энэ хуудсыг зөвхөн админ үзнэ')}</h1>
        <p className="text-ink-2 m-0">{t('Танд энэ хэсэгт хандах эрх алга.')}</p>
      </div>
    );
  }
  return <>{children}</>;
}

