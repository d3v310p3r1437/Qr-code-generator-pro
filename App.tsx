import React, { Suspense, lazy } from 'react';
import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { SessionProvider, useSession } from './lib/profile';
import { ToastProvider } from './components/ui/Toast';
import { PageLoader } from './components/ui/Spinner';
import { RequireAdmin, RequireAuth } from './components/RequireAuth';

// Every page is its own chunk: recharts, jspdf, the Excel readers and
// qr-code-styling load only on the pages that use them.
const AuthView = lazy(() => import('./components/AuthView'));
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const QrDetailPage = lazy(() => import('./pages/QrDetailPage'));
const CreatePage = lazy(() => import('./pages/CreateRoute').then((m) => ({ default: m.CreateRoute })));
const EditPage = lazy(() => import('./pages/CreateRoute').then((m) => ({ default: m.EditRoute })));
const ProfileSettings = lazy(() => import('./components/ProfileSettings'));
const AdminDashboard = lazy(() => import('./components/AdminDashboard'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));

// Public pages people reach by scanning a code. They never wait for the auth session.
const BioPage = lazy(() => import('./pages/public/BioPage'));
const FileViewer = lazy(() => import('./pages/public/FileViewer'));
const ContactPage = lazy(() => import('./pages/public/ContactPage'));
const EventPage = lazy(() => import('./pages/public/EventPage'));
const AppPage = lazy(() => import('./pages/public/AppPage'));
const MenuPage = lazy(() => import('./pages/public/MenuPage'));
const FeedbackPage = lazy(() => import('./pages/public/FeedbackPage'));
const SecureQR = lazy(() => import('./pages/public/SecureQR'));
const QrErrorPage = lazy(() => import('./pages/public/QrErrorPage'));

function SessionRoot() {
  return (
    <SessionProvider>
      <Outlet />
    </SessionProvider>
  );
}

function HomeRedirect() {
  const { session, loading } = useSession();
  if (loading) return <PageLoader />;
  return <Navigate to={session ? '/dashboard' : '/login'} replace />;
}

export default function App() {
  return (
    <ToastProvider>
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/p/:id" element={<BioPage />} />
          <Route path="/view/:id" element={<FileViewer />} />
          <Route path="/c/:id" element={<ContactPage />} />
          <Route path="/e/:id" element={<EventPage />} />
          <Route path="/m/:id" element={<MenuPage />} />
          <Route path="/f/:id" element={<FeedbackPage />} />
          <Route path="/a/:id" element={<AppPage />} />
          <Route path="/secure/:id" element={<SecureQR />} />
          <Route path="/qr-error" element={<QrErrorPage />} />

          <Route element={<SessionRoot />}>
            <Route index element={<HomeRedirect />} />
            <Route path="/login" element={<AuthView />} />
            <Route element={<RequireAuth />}>
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/create" element={<CreatePage />} />
              <Route path="/qr/:id" element={<QrDetailPage />} />
              <Route path="/qr/:id/edit" element={<EditPage />} />
              <Route path="/settings" element={<ProfileSettings />} />
              <Route path="/admin" element={<RequireAdmin><AdminDashboard /></RequireAdmin>} />
            </Route>
          </Route>

          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
    </ToastProvider>
  );
}
