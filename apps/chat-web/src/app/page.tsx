import type { Metadata } from 'next';
import { headers } from 'next/headers';

import { ChatApp } from '@/features/dashboard/components/ChatApp';
import { HomeGate } from '@/features/landing/components/HomeGate';
import { LandingPage } from '@/features/landing/components/LandingPage';
import { LANDING_META } from '@/features/landing/copy';
import { hasAppParams } from '@/utils/homeView';

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export async function generateMetadata(): Promise<Metadata> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get('x-forwarded-host') ?? requestHeaders.get('host');
  const protocol = requestHeaders.get('x-forwarded-proto') ?? 'http';
  const { title, description, image, imageAlt } = LANDING_META;

  return {
    // Link previews need absolute URLs, so they follow the address in use.
    metadataBase: host ? new URL(`${protocol.split(',')[0]}://${host}`) : null,
    title,
    description,
    alternates: { canonical: '/' },
    openGraph: {
      type: 'website',
      siteName: 'RelayFlow',
      url: '/',
      title,
      description,
      images: [{ url: image, width: 1200, height: 630, alt: imageAlt }],
    },
    twitter: { card: 'summary_large_image', title, description },
  };
}

export default async function Page({ searchParams }: PageProps) {
  const params = await searchParams;
  if (hasAppParams((name) => Boolean(params[name]))) {
    return <ChatApp />;
  }
  return (
    <HomeGate>
      <LandingPage />
    </HomeGate>
  );
}
