import { AccountGuard } from '../components/AccountGuard';
import QuickEditor from '../components/QuickEditor';
import type { ReactNode } from 'react';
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

export const metadata = {
  title: 'Qlipzagram — Social, Marketplace & Services',
  description: 'Connect. Discover. Shop. Book. Grow on Qlipzagram.',
  manifest: '/manifest.webmanifest',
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
      </head>
      <body><MobileRuntime /><PWAInstallButton />{children}<QuickEditor /><AccountGuard /></body>
    </html>
  );
}
