'use client';

import dynamic from 'next/dynamic';

import { PageLoader } from '@/components/loaders/PageLoader';

// Dynamically import the client-only dashboard (fully disabling server side rendering)
const ChatDashboardClient = dynamic(
  () => import('@/features/dashboard/components/ChatDashboard'),
  { ssr: false, loading: () => <PageLoader fullscreen /> },
);

export default function Page() {
  return <ChatDashboardClient />;
}
