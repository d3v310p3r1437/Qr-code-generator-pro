import React, { Suspense, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useMe, useSession } from '../lib/profile';
import { Icon, Logo } from './ui/icons';
import { PageLoader } from './ui/Spinner';
import { usageText } from './qrMeta';

export const FOOTER_TEXT = '© 2026 QR Код Үүсгэгч. Тусламж хэрэгтэй бол байгууллагынхаа админд хандана уу.';

export function SiteFooter() {
  return (
    <footer className="border-t border-line px-6 py-5 text-center text-[13px] text-muted">{FOOTER_TEXT}</footer>
  );
}

/** Small usage meter: "10-аас 3 ашигласан" with a bar that turns amber near the limit. */
export function UsageMeter({ limit, count, className = '' }: { limit: number; count: number; className?: string }) {
  const pct = limit > 0 ? Math.min(100, Math.round((count / limit) * 100)) : 0;
  const tone = pct >= 100 ? 'bg-danger' : pct >= 80 ? 'bg-[#B86E00]' : 'bg-primary';
  return (
    <span className={`flex flex-col gap-1 text-[13px] text-ink-2 ${className}`}>
      <span>
        <span className="sr-only">QR кодын хязгаар: </span>
        {usageText(limit, count)}
      </span>
      {limit > 0 && (
        <span aria-hidden="true" className="block h-1.5 w-full min-w-[120px] rounded-full bg-hover overflow-hidden">
          <span className={`block h-full rounded-full ${tone}`} style={{ width: `${Math.max(pct, 4)}%` }} />
        </span>
      )}
    </span>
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
  const [menuOpen, setMenuOpen] = useState(false);

  // Move focus to the page on client-side navigation so screen readers announce it.
  useEffect(() => {
    setMenuOpen(false);
    if (first.current) {
      first.current = false;
      return;
    }
    mainRef.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [location.pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        document.getElementById('app-menu-btn')?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  async function logout() {
    await signOut();
    navigate('/login', { replace: true });
  }

  const links = (
    <>
      <NavLink to="/dashboard" className="nav-link">Миний QR кодууд</NavLink>
      <NavLink to="/create" className="nav-link">Шинэ QR үүсгэх</NavLink>
      {me?.role === 'admin' && <NavLink to="/admin" className="nav-link">Админ</NavLink>}
    </>
  );

  return (
    <div className="min-h-screen flex flex-col">
      <a href="#main" className="skip-link">Үндсэн агуулга руу шилжих</a>
      <header className="sticky top-0 z-20 bg-surface/95 backdrop-blur border-b border-line">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 min-h-16 box-border flex items-center gap-x-6">
          <Link to="/dashboard" className="flex items-center gap-2.5 no-underline text-ink font-bold text-[17px] min-h-11 hover:text-ink">
            <Logo />
            <span>QR Код Үүсгэгч</span>
          </Link>
          <nav aria-label="Үндсэн цэс" className="hidden md:flex gap-1">{links}</nav>
          <div className="ml-auto hidden md:flex items-center gap-3">
            {me && <UsageMeter limit={me.qr_limit} count={me.qr_count} />}
            <NavLink to="/settings" className="nav-link">Тохиргоо</NavLink>
            <button type="button" className="btn btn-s" onClick={logout}>Гарах</button>
          </div>
          <div className="ml-auto flex md:hidden items-center gap-1">
            <Link to="/create" className="btn btn-p cq-icon-btn" aria-label="Шинэ QR үүсгэх">
              <Icon name="plus" strokeWidth={2.4} />
            </Link>
            <button
              id="app-menu-btn"
              type="button"
              className="btn btn-s"
              aria-expanded={menuOpen}
              aria-controls="app-menu"
              onClick={() => setMenuOpen((v) => !v)}
            >
              <Icon name={menuOpen ? 'close' : 'list'} />
              Цэс
            </button>
          </div>
        </div>
        <div id="app-menu" hidden={!menuOpen} className="md:hidden border-t border-line px-4 pt-3 pb-4">
          <nav aria-label="Үндсэн цэс" className="flex flex-col gap-1">
            {links}
            <NavLink to="/settings" className="nav-link">Тохиргоо</NavLink>
          </nav>
          <div className="flex items-center justify-between gap-4 mt-3 pt-3 border-t border-line">
            {me && <UsageMeter limit={me.qr_limit} count={me.qr_count} />}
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
