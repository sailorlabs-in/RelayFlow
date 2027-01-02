'use client';

import dynamic from 'next/dynamic';
import React from 'react';

import { PageLoader } from '@/components/loaders/PageLoader';

// Client-only and loaded on demand: landing page visitors never download it.
const ChatDashboard = dynamic(() => import('./ChatDashboard'), {
  ssr: false,
  loading: () => <PageLoader fullscreen />,
});

export function ChatApp(): React.JSX.Element {
  return <ChatDashboard />;
}
