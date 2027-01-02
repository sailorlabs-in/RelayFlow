import type { Viewport } from 'next';

import '@/styles/global.css';
import 'react-toastify/dist/ReactToastify.css';
import { AppToastContainer } from '@/components/AppToast';
import { MotionDirector } from '@/components/motion/MotionDirector';
import { PWARegister } from '@/components/PWARegister';
import { ThemeColorSync } from '@/components/ThemeColorSync';
import { DEFAULT_THEME_SCHEMA, THEME_SCHEMAS } from '@/constants/themeSchemas';
import { HOME_VIEW_SCRIPT } from '@/utils/homeView';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'RelayFlow',
  description:
    'A chat app for friends, communities and small teams, with messages, groups and calls together.',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    title: 'RelayFlow',
    statusBarStyle: 'black-translucent',
  },
};

// viewport-fit=cover lets the app paint under the notch and home indicator
// (content is padded back with env(safe-area-inset-*)); resizes-content
// makes the Android keyboard shrink the layout the way iOS does.
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#fffdf8' },
    { media: '(prefers-color-scheme: dark)', color: '#0d1829' },
  ],
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        {/* Google Fonts — loaded here to avoid CSS @import ordering conflicts with Tailwind v4 */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700&display=swap"
          rel="stylesheet"
        />
        {/* Inline script runs before paint to avoid FOUC on theme restore.
            A custom theme needs the saved profile, so without one the
            default is used. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `
              try {
                var t = localStorage.getItem('rf-theme') || 'system';
                document.documentElement.setAttribute('data-theme', t);
                var s = localStorage.getItem('rf-theme-schema') || '${DEFAULT_THEME_SCHEMA}';
                if (!localStorage.getItem('chat_user') && ${JSON.stringify(THEME_SCHEMAS.map((t) => t.id))}.indexOf(s) < 0) {
                  s = '${DEFAULT_THEME_SCHEMA}';
                }
                document.documentElement.setAttribute('data-theme-schema', s);
              } catch (_) {}
            `,
          }}
        />
        {/* Picks the app or the landing page for `/` before first paint */}
        <script dangerouslySetInnerHTML={{ __html: HOME_VIEW_SCRIPT }} />
      </head>
      <body className="font-sans">
        <PWARegister />
        <MotionDirector />
        <ThemeColorSync />
        {children}
        <AppToastContainer />
      </body>
    </html>
  );
}
