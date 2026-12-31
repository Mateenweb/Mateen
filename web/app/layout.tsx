import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { THEME_SCRIPT } from '@/lib/theme-script';

export const metadata: Metadata = {
  metadataBase: new URL('https://mateen.academy'),
  icons: { icon: '/favicon.ico' },
  manifest: '/manifest.json',
  applicationName: 'متين',
  appleWebApp: { capable: true, title: 'متين', statusBarStyle: 'black-translucent' },
  openGraph: { type: 'website', locale: 'ar_AR', siteName: 'برنامج متين العلمي' },
};
export const viewport: Viewport = { themeColor: '#1a4a2e', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <link href="/libs/tabler-icons/tabler-icons.min.css" rel="stylesheet" />
        <link href="/css/shared.css" rel="stylesheet" />
        <link href="/css/islamic.css" rel="stylesheet" />
        <link href="/css/mobile.css" rel="stylesheet" />
        <link href="/css/responsive-fix.css" rel="stylesheet" />
      </head>
      <body>{children}</body>
    </html>
  );
}
