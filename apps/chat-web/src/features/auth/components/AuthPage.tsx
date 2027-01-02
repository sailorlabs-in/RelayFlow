'use client';

import React, { useEffect, useState } from 'react';

import { PageLoader } from '@/components/loaders/PageLoader';
import { useAppDispatch } from '@/store';
import { restoreSession } from '@/store/slices/authSlice';
import StoreProvider from '@/store/StoreProvider';

import type { AuthMode } from './AuthGate';
import { AuthGate } from './AuthGate';

function AuthPageContent({ mode }: { mode: AuthMode }): React.JSX.Element {
  const dispatch = useAppDispatch();
  const [isRestored, setIsRestored] = useState(false);

  // Someone already signed in goes on to their chats: AuthGate redirects to
  // `/` once the saved profile is restored.
  useEffect(() => {
    dispatch(restoreSession());
    setIsRestored(true);
  }, [dispatch]);

  return isRestored ? (
    <AuthGate initialMode={mode} />
  ) : (
    <PageLoader fullscreen />
  );
}

/** The sign-in screen on its own route (/login and /signup). */
export function AuthPage({ mode }: { mode: AuthMode }): React.JSX.Element {
  return (
    <StoreProvider>
      <AuthPageContent mode={mode} />
    </StoreProvider>
  );
}
