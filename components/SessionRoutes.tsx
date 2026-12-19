import React from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { SessionProvider, useSession } from '../lib/profile';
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
  if (loading) return <PageLoader />;
  return <Navigate to={session ? '/dashboard' : '/login'} replace />;
}
