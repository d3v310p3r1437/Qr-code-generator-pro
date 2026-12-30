import React, { Suspense, lazy, useEffect } from 'react';
import { Route, Routes } from 'react-router-dom';
import { ToastProvider } from './components/ui/Toast';
import { PageLoader } from './components/ui/Spinner';
import { pages } from './lib/routes';
import { bootAppMounted } from './lib/bootSplash';

// Every page is its own chunk: recharts, jspdf, the Excel readers,
// qr-code-styling and the Supabase client load only on the pages that use them.
const AuthView = lazy(pages.auth);
const ResetPasswordView = lazy(() => pages.auth().then((m) => ({ default: m.ResetPasswordView })));
const DashboardPage = lazy(pages.dashboard);
const QrDetailPage = lazy(pages.detail);
const CreatePage = lazy(() => pages.create().then((m) => ({ default: m.CreateRoute })));
const EditPage = lazy(() => pages.create().then((m) => ({ default: m.EditRoute })));
const ProfileSettings = lazy(pages.settings);
const BillingPage = lazy(pages.billing);
const AdminDashboard = lazy(pages.admin);
const NotFoundPage = lazy(pages.notFound);
const SessionRoot = lazy(() => pages.session().then((m) => ({ default: m.SessionRoot })));
const HomeRedirect = lazy(() => pages.session().then((m) => ({ default: m.HomeRedirect })));
const RequireAuth = lazy(() => pages.requireAuth().then((m) => ({ default: m.RequireAuth })));
const RequireAdmin = lazy(() => pages.requireAuth().then((m) => ({ default: m.RequireAdmin })));

// Public pages people reach by scanning a code. They never wait for the auth session.
const BioPage = lazy(pages.bio);
const FileViewer = lazy(pages.file);
const ContactPage = lazy(pages.contact);
const EventPage = lazy(pages.event);
const AppPage = lazy(pages.app);
const MenuPage = lazy(pages.menu);
const FeedbackPage = lazy(pages.feedback);
const SequencePage = lazy(pages.sequence);
const SecureQR = lazy(pages.secure);
const QrErrorPage = lazy(pages.qrError);

export default function App() {
  // The first-paint loading screen (index.html) goes once no page loader holds it.
  useEffect(() => bootAppMounted(), []);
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
          <Route path="/g/:id" element={<SequencePage />} />
          <Route path="/a/:id" element={<AppPage />} />
          <Route path="/secure/:id" element={<SecureQR />} />
          <Route path="/qr-error" element={<QrErrorPage />} />

          <Route element={<SessionRoot />}>
            <Route index element={<HomeRedirect />} />
            <Route path="/login" element={<AuthView />} />
            <Route path="/reset-password" element={<ResetPasswordView />} />
            <Route element={<RequireAuth />}>
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/create" element={<CreatePage />} />
              <Route path="/qr/:id" element={<QrDetailPage />} />
              <Route path="/qr/:id/edit" element={<EditPage />} />
              <Route path="/settings" element={<ProfileSettings />} />
              <Route path="/billing" element={<BillingPage />} />
              <Route path="/admin" element={<RequireAdmin><AdminDashboard /></RequireAdmin>} />
            </Route>
          </Route>

          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
    </ToastProvider>
  );
}
