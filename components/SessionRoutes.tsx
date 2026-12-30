import React from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { SessionProvider, useSession } from '../lib/profile';
import { recovery } from '../lib/recovery';
import { PageLoader } from './ui/Spinner';

// Loaded only for the signed-in part of the app, so public QR pages never
// download the Supabase client.

export function SessionRoot() {
  return (
    <SessionProvider>
      <Outlet />
    </SessionProvider>
  );
}

export function HomeRedirect() {
  const { session, loading } = useSession();
  // A reset link that Supabase sent to the site's home page still ends on the reset form.
  if (recovery.get() !== 'none') return <Navigate to="/reset-password" replace />;
  if (loading) return <PageLoader />;
  return <Navigate to={session ? '/dashboard' : '/login'} replace />;
}
