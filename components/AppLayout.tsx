import React, { Suspense, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useMe, useSession } from '../lib/profile';
import { Icon, Logo } from './ui/icons';
import { PageLoader } from './ui/Spinner';
import { Dialog } from './ui/Dialog';
import { usageText } from './qrMeta';
import { accountNotice } from './billingMeta';
import { ThemeCycleButton, ThemeSwitch } from './ThemeSwitch';
import { LanguageBarSelect, LanguageSelect } from './LanguageSwitch';

import { t } from '../shared/i18n';
export const FOOTER_TEXT = '© 2026 QR Код Үүсгэгч';

export function SiteFooter() {
  return (
    <footer className="border-t border-line px-6 py-5 text-center text-[13px] text-muted">{t(FOOTER_TEXT)}</footer>
  );
}

/** Small usage meter: "10-аас 3 ашигласан" with a bar that turns amber near the limit. */
export function UsageMeter({ limit, count, className = '', onDark = false }: { limit: number; count: number; className?: string; onDark?: boolean }) {
  const pct = limit > 0 ? Math.min(100, Math.round((count / limit) * 100)) : 0;
  const tone = pct >= 100 ? 'bg-danger' : pct >= 80 ? 'bg-[#B86E00]' : onDark ? 'meter-fill' : 'bg-primary';
  return (
    <span className={`flex flex-col gap-1 text-[13px] ${onDark ? 'meter-dark' : 'text-ink-2'} ${className}`}>
      <span>
        <span className="sr-only">{t('QR кодын хязгаар:')}{' '}</span>
        {usageText(limit, count)}
      </span>
      {limit > 0 && (
        <span aria-hidden="true" className="meter-track block h-1.5 w-full min-w-[120px] rounded-full bg-hover overflow-hidden">
          <span className={`block h-full rounded-full ${tone}`} style={{ width: `${Math.max(pct, 4)}%` }} />
        </span>
      )}
    </span>
  );
}

/** App-bar title for screens that are not a bottom tab (they get a back button). */
export function screenTitle(path: string): string | null {
  if (path === '/create') return t('Шинэ QR код');
  if (/^\/qr\/[^/]+\/edit\/?$/.test(path)) return t('QR код засах');
  if (/^\/qr\/[^/]+\/?$/.test(path)) return t('QR кодын дэлгэрэнгүй');
  return null;
}

/** Screens that cover the whole app, like a native "push" screen, hide the bottom tabs. */
export function hidesTabs(path: string): boolean {
  return path === '/create' || /^\/qr\/[^/]+\/edit\/?$/.test(path);
}

/**
 * Signed-in app shell. Phones get a native-app layout: a brand app bar that
 * runs under the status bar, a bottom tab bar with a raised "new code" button,
 * back buttons on inner screens and an account sheet. Wider screens keep the
 * top navigation.
 */
export function AppLayout() {
  const { me } = useMe();
  const { signOut } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const first = useRef(true);
  const [accountOpen, setAccountOpen] = useState(false);
  const path = location.pathname;
  const title = screenTitle(path);
  const tabs = !hidesTabs(path);

  // Move focus to the page on client-side navigation so screen readers announce it.
  useEffect(() => {
    setAccountOpen(false);
    if (first.current) {
      first.current = false;
      return;
    }
    mainRef.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [path]);

  async function logout() {
    setAccountOpen(false);
    await signOut();
    navigate('/login', { replace: true });
  }

  function back() {
    // "default" is the key of the first history entry: there is nothing in-app to go back to.
    if (location.key !== 'default') navigate(-1);
    else navigate('/dashboard');
  }

  const initial = me?.email?.trim().charAt(0) || '?';
  const notice = me ? accountNotice(me) : null;

  return (
    <div className="min-h-screen flex flex-col">
      <a href="#main" className="skip-link">{t('Үндсэн агуулга руу шилжих')}</a>
      <header className="appbar">
        <div className="appbar-in">
          {title ? (
            <div className="flex md:hidden items-center gap-1 min-w-0 flex-1">
              <button type="button" className="appbar-icon -ml-1" onClick={back} aria-label={t('Буцах')}>
                <Icon name="chevronLeft" size={24} strokeWidth={2.4} />
              </button>
              <p className="appbar-title">{title}</p>
            </div>
          ) : null}
          <Link to="/dashboard" className={`appbar-brand ${title ? 'hidden md:flex' : 'flex'}`}>
            <Logo size={32} />
            <span>{t('QR Код Үүсгэгч')}</span>
          </Link>
          <nav aria-label={t('Үндсэн цэс')} className="hidden md:flex gap-1">
            <NavLink to="/dashboard" className="nav-dark">{t('Миний QR кодууд')}</NavLink>
            <NavLink to="/create" className="nav-dark">{t('Шинэ QR үүсгэх')}</NavLink>
            {me && me.role !== 'admin' && <NavLink to="/billing" className="nav-dark">{t('Миний багц')}</NavLink>}
            {me?.role === 'admin' && <NavLink to="/admin" className="nav-dark">{t('Админ')}</NavLink>}
          </nav>
          <div className="ml-auto hidden md:flex items-center gap-3">
            {me && <UsageMeter limit={me.qr_limit} count={me.qr_count} onDark />}
            <LanguageBarSelect />
            <ThemeCycleButton />
            <NavLink to="/settings" className="nav-dark">{t('Тохиргоо')}</NavLink>
            <button type="button" className="btn btn-on-dark" onClick={logout}>{t('Гарах')}</button>
          </div>
          <LanguageBarSelect className="ml-auto md:hidden" />
          <button
            type="button"
            className="appbar-icon md:hidden"
            onClick={() => setAccountOpen(true)}
            aria-haspopup="dialog"
            aria-label={t('Миний бүртгэл')}
          >
            <span className="appbar-avatar" aria-hidden="true">{initial}</span>
          </button>
        </div>
      </header>
      <main
        id="main"
        ref={mainRef}
        tabIndex={-1}
        className={`flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-6 pt-5 md:pt-6 box-border outline-none ${tabs ? 'pb-[calc(96px+env(safe-area-inset-bottom))]' : 'pb-16'} md:pb-16`}
      >
        {notice && path !== '/billing' && (
          <div role={notice.tone === 'bad' ? 'alert' : 'status'} className={`cq-alert ${notice.tone === 'bad' ? 'cq-alert-danger' : 'cq-alert-warn'} mb-5 flex flex-wrap items-center gap-x-3 gap-y-2`}>
            <span className="flex-1 min-w-[200px]">{notice.text}</span>
            <Link to="/billing" className="btn btn-sm btn-s">{t('Сунгах')}</Link>
          </div>
        )}
        <Suspense fallback={<PageLoader />}>
          <div key={path} className="page-enter">
            <Outlet />
          </div>
        </Suspense>
      </main>
      <div className="hidden md:block">
        <SiteFooter />
      </div>
      {tabs && <TabBar admin={me?.role === 'admin'} />}
      <Dialog
        open={accountOpen}
        onClose={() => setAccountOpen(false)}
        title={t('Миний бүртгэл')}
        description={me?.email}
      >
        {me && <UsageMeter limit={me.qr_limit} count={me.qr_count} className="py-1" />}
        <div className="flex flex-col gap-2">
          <p className="m-0 text-[13px] font-semibold text-ink-2">{t('Харагдах байдал')}</p>
          <ThemeSwitch className="w-full [&>.seg-opt]:flex-1 [&_.seg-b]:w-full" />
        </div>
        <LanguageSelect />
        <nav aria-label={t('Бүртгэлийн цэс')} className="flex flex-col -mx-2">
          {me && me.role !== 'admin' && (
            <Link to="/billing" className="sheet-row">
              <Icon name="card" size={20} />
              <span className="flex-1">{t('Миний багц')}</span>
              <Icon name="chevronRight" size={18} />
            </Link>
          )}
          <Link to="/settings" className="sheet-row">
            <Icon name="settings" size={20} />
            <span className="flex-1">{t('Тохиргоо')}</span>
            <Icon name="chevronRight" size={18} />
          </Link>
          {me?.role === 'admin' && (
            <Link to="/admin" className="sheet-row">
              <Icon name="shield" size={20} />
              <span className="flex-1">{t('Админ')}</span>
              <Icon name="chevronRight" size={18} />
            </Link>
          )}
          <button type="button" className="sheet-row sheet-row-danger" onClick={logout}>
            <Icon name="logout" size={20} />
            <span className="flex-1 text-left">{t('Гарах')}</span>
          </button>
        </nav>
      </Dialog>
    </div>
  );
}

/** Phone-only bottom navigation with a raised "new code" button in the middle. */
function TabBar({ admin }: { admin: boolean }) {
  return (
    <nav aria-label={t('Үндсэн цэс')} className="tabbar md:hidden">
      <ul className="tabbar-list">
        <li>
          <NavLink to="/dashboard" className="tab">
            <span className="tab-ico"><Icon name="qr" size={22} /></span>
            {t('Кодууд')}
          </NavLink>
        </li>
        <li>
          <NavLink to="/create" className="tab tab-new">
            <span className="tab-fab"><Icon name="plus" size={26} strokeWidth={2.6} /></span>
            {t('Шинэ QR')}
          </NavLink>
        </li>
        {!admin && (
          <li>
            <NavLink to="/billing" className="tab">
              <span className="tab-ico"><Icon name="card" size={22} /></span>
              {t('Багц')}
            </NavLink>
          </li>
        )}
        {admin && (
          <li>
            <NavLink to="/admin" className="tab">
              <span className="tab-ico"><Icon name="shield" size={22} /></span>
              {t('Админ')}
            </NavLink>
          </li>
        )}
        <li>
          <NavLink to="/settings" className="tab">
            <span className="tab-ico"><Icon name="settings" size={22} /></span>
            {t('Тохиргоо')}
          </NavLink>
        </li>
      </ul>
    </nav>
  );
}

/** Centered single-card page used by public QR pages and error screens. */
export function CenteredPage({ children, footer = t('QR Код Үүсгэгч') }: { children: React.ReactNode; footer?: string }) {
  return (
    <div className="min-h-screen flex flex-col safe-top">
      <main id="main" className="flex-1 flex flex-col justify-center items-center px-4 py-10 box-border">
        <div className="w-full max-w-[440px]">{children}</div>
      </main>
      <footer className="text-center text-[13px] text-muted px-5 pb-7">{footer}</footer>
    </div>
  );
}
