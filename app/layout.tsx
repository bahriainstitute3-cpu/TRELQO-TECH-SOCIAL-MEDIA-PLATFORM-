import { AccountGuard } from '../components/AccountGuard';
import QuickEditor from '../components/QuickEditor';
import type { ReactNode } from 'react';
import type { Metadata } from 'next';
import { siteName, siteUrl } from '../lib/seo';
import './style.css';
import './premium.css';
import './catalog.css';
import './badges.css';
import './settings-tiles.css';
import './profile.css';
import './messages.css';
import './reels.css';
import './mobile-app.css';
import { MobileRuntime } from '../components/MobileRuntime';
import { PWAInstallButton } from '../components/PWAInstallButton';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;

const title = 'Qlipzagram: Reels, Chat, Shopping and Jobs in One App';
const description = 'Post photos and reels, message friends, buy and sell, book local services and look for jobs. Qlipzagram keeps it all in one account.';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: { default: title, template: `%s | ${siteName}` },
  description,
  applicationName: siteName,
  manifest: '/manifest.webmanifest',
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website',
    url: '/',
    siteName,
    title,
    description,
    locale: 'en_US',
    images: [{ url: '/pwa-icon.png', width: 1254, height: 1254, alt: 'Qlipzagram logo' }],
  },
  twitter: { card: 'summary', title, description, images: ['/pwa-icon.png'] },
};

const jsonLd = {
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  name: siteName,
  url: `${siteUrl}/`,
  description,
};

const themeInitScript = `try{var t=localStorage.getItem('trelqo-theme');document.documentElement.dataset.theme=t==='light'?'light':'dark';}catch(e){document.documentElement.dataset.theme='dark';}`;

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        {supabaseUrl && <link rel="preconnect" href={supabaseUrl} crossOrigin="anonymous" />}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@700&family=Manrope:wght@400;500;600;700;800&display=swap"
          rel="stylesheet"
        />
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      </head>
      <body><MobileRuntime /><PWAInstallButton />{children}<QuickEditor /><AccountGuard /></body>
    </html>
  );
}
