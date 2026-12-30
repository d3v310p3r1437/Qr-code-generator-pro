/**
 * Code-split pages. App.tsx turns each into a React.lazy component, and
 * index.tsx calls the one for the current address right away, so the page's
 * code downloads at the same time as the app shell instead of after it.
 * import() is cached by the browser, so calling a loader twice is free.
 */
export const pages = {
  auth: () => import('../components/AuthView'),
  dashboard: () => import('../pages/DashboardPage'),
  detail: () => import('../pages/QrDetailPage'),
  create: () => import('../pages/CreateRoute'),
  settings: () => import('../components/ProfileSettings'),
  billing: () => import('../components/BillingPage'),
  admin: () => import('../components/AdminDashboard'),
  notFound: () => import('../pages/NotFoundPage'),
  session: () => import('../components/SessionRoutes'),
  requireAuth: () => import('../components/RequireAuth'),
  bio: () => import('../pages/public/BioPage'),
  file: () => import('../pages/public/FileViewer'),
  contact: () => import('../pages/public/ContactPage'),
  event: () => import('../pages/public/EventPage'),
  app: () => import('../pages/public/AppPage'),
  menu: () => import('../pages/public/MenuPage'),
  feedback: () => import('../pages/public/FeedbackPage'),
  sequence: () => import('../pages/public/SequencePage'),
  secure: () => import('../pages/public/SecureQR'),
  qrError: () => import('../pages/public/QrErrorPage'),
} as const;

export type PageKey = keyof typeof pages;

const PUBLIC: Record<string, PageKey> = {
  p: 'bio', view: 'file', c: 'contact', e: 'event', a: 'app', m: 'menu', f: 'feedback', g: 'sequence', secure: 'secure',
};

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const PUBLIC_RE = new RegExp(`^/(p|view|c|e|a|m|f|g|secure)/(${UUID})/?$`, 'i');

export type RouteMatch =
  | { kind: 'public'; page: PageKey; id: string }
  | { kind: 'error' }
  | { kind: 'signed-in'; pages: PageKey[]; list: boolean }
  | { kind: 'login' }
  | { kind: 'other' };

/** What the first screen for `pathname` needs. */
export function matchRoute(pathname: string): RouteMatch {
  const pub = PUBLIC_RE.exec(pathname);
  if (pub) return { kind: 'public', page: PUBLIC[pub[1].toLowerCase()], id: pub[2].toLowerCase() };
  if (pathname === '/qr-error') return { kind: 'error' };
  if (pathname === '/login' || pathname === '/reset-password') return { kind: 'login' };
  const signedIn: PageKey[] = ['session', 'requireAuth'];
  if (pathname === '/' || pathname === '/dashboard') return { kind: 'signed-in', pages: [...signedIn, 'dashboard'], list: true };
  if (pathname === '/create' || /^\/qr\/[^/]+\/edit\/?$/.test(pathname)) return { kind: 'signed-in', pages: [...signedIn, 'create'], list: false };
  if (/^\/qr\/[^/]+\/?$/.test(pathname)) return { kind: 'signed-in', pages: [...signedIn, 'detail'], list: false };
  if (pathname === '/billing') return { kind: 'signed-in', pages: [...signedIn, 'billing'], list: false };
  if (pathname === '/settings') return { kind: 'signed-in', pages: [...signedIn, 'settings'], list: false };
  if (pathname === '/admin') return { kind: 'signed-in', pages: [...signedIn, 'admin'], list: false };
  return { kind: 'other' };
}
