'use client';

import React, {
  Suspense,
  useEffect,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
} from 'react';

import { PageLoader } from '@/components/loaders/PageLoader';
import { ChatApp } from '@/features/dashboard/components/ChatApp';
import type { HomeView } from '@/utils/homeView';
import { readHomeView } from '@/utils/homeView';

const noSubscription = () => () => undefined;
const serverView = (): HomeView => 'landing';
const useIsomorphicLayoutEffect =
  typeof window === 'undefined' ? useEffect : useLayoutEffect;

/**
 * Shows the chat app or the landing page at `/` (see utils/homeView.ts).
 *
 * The server always sends the landing markup plus a hidden loader. The inline
 * script in <head> has already picked the view by the time anything paints,
 * and this component swaps in the real app when it hydrates. The landing page
 * sits in its own Suspense boundary so a signed-in visit can drop it before
 * it hydrates.
 */
export function HomeGate({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  // Decided once per visit: signing out inside the app keeps the sign-in
  // form on screen instead of jumping to the landing page.
  const [decision] = useState<HomeView>(() =>
    typeof window === 'undefined' ? 'landing' : readHomeView(),
  );
  const view = useSyncExternalStore(noSubscription, () => decision, serverView);

  useIsomorphicLayoutEffect(() => {
    const html = document.documentElement;
    if (decision === 'app') {
      html.setAttribute('data-home-view', 'app');
    } else {
      html.removeAttribute('data-home-view');
    }
  }, [decision]);

  // push-sw.js focuses an open `/` tab and leaves the navigation to the
  // dashboard. There is none here, so open the link: it leads to sign-in.
  useEffect(() => {
    if (view !== 'landing' || !('serviceWorker' in navigator)) {
      return;
    }
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type !== 'NOTIFICATION_CLICK') {
        return;
      }
      const target = new URL(
        event.data.event?.url || '/',
        window.location.origin,
      );
      window.location.assign(target.search ? target.href : '/login');
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () =>
      navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [view]);

  if (view === 'app') {
    return <ChatApp />;
  }

  return (
    <>
      <div className="home-boot">
        <PageLoader fullscreen />
      </div>
      <Suspense fallback={null}>{children}</Suspense>
    </>
  );
}
