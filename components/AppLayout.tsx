import React, { Suspense, useEffect, useRef } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useMe, useSession } from '../lib/profile';
import { Logo } from './ui/icons';
import { PageLoader } from './ui/Spinner';
import { ablative, fmtNum } from './qrMeta';

export const FOOTER_TEXT = '© 2026 QR Код Үүсгэгч. Тусламж хэрэгтэй бол байгууллагынхаа админд хандана уу.';

export function SiteFooter() {
  return (
    <footer className="border-t border-line px-6 py-5 text-center text-[13px] text-muted">{FOOTER_TEXT}</footer>
  );
}

/** Header, navigation, skip link and footer for the signed-in app. */
export function AppLayout() {
  const { me } = useMe();
  const { signOut } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const first = useRef(true);

  // Move focus to the page on client-side navigation so screen readers announce it.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    mainRef.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [location.pathname]);

  async function logout() {
    await signOut();
    navigate('/login', { replace: true });
  }

  return (
    <div className="min-h-screen flex flex-col">
      <a href="#main" className="skip-link">Үндсэн агуулга руу шилжих</a>
      <header className="sticky top-0 z-20 bg-surface border-b border-line">
        <div className="max-w-[1280px] mx-auto px-6 py-2 min-h-16 box-border flex flex-wrap items-center gap-x-6 gap-y-2">
          <Link to="/dashboard" className="flex items-center gap-2.5 no-underline text-ink font-bold text-[17px] min-h-11 hover:text-ink">
            <Logo />
            QR Код Үүсгэгч
          </Link>
          <nav aria-label="Үндсэн цэс" className="flex flex-wrap gap-1">
            <NavLink to="/dashboard" className="nav-link">Миний QR кодууд</NavLink>
            <NavLink to="/create" className="nav-link">Шинэ QR үүсгэх</NavLink>
            {me?.role === 'admin' && <NavLink to="/admin" className="nav-link">Админ</NavLink>}
          </nav>
          <div className="ml-auto flex flex-wrap items-center gap-3">
            {me && (
              <span className="text-sm text-ink-2">
                {`${ablative(me.qr_limit)} ${fmtNum(me.qr_count)} QR ашигласан`}
              </span>
            )}
            <NavLink to="/settings" className="nav-link">Тохиргоо</NavLink>
            <button type="button" className="btn btn-s" onClick={logout}>Гарах</button>
          </div>
        </div>
      </header>
      <main id="main" ref={mainRef} tabIndex={-1} className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-6 pt-6 pb-16 box-border outline-none">
        <Suspense fallback={<PageLoader />}>
          <Outlet />
        </Suspense>
      </main>
      <SiteFooter />
    </div>
  );
}

/** Centered single-card page used by public QR pages and error screens. */
export function CenteredPage({ children, footer = 'QR Код Үүсгэгч' }: { children: React.ReactNode; footer?: string }) {
  return (
    <div className="min-h-screen flex flex-col">
      <main id="main" className="flex-1 flex flex-col justify-center items-center px-4 py-10 box-border">
        <div className="w-full max-w-[440px]">{children}</div>
      </main>
      <footer className="text-center text-[13px] text-muted px-5 pb-7">{footer}</footer>
    </div>
  );
}
