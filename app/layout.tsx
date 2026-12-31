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
import { PwaServiceWorker } from '../components/PwaServiceWorker';
import { pageMetadata } from '../lib/seo';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;

export const metadata = pageMetadata('/');

// Google sign-in ke baad bhi wahi shared link khule jo user ne khola tha.
const deepLinkScript = `try{var k='qlipzagram-deeplink',u=new URL(location.href),p=u.searchParams,s=sessionStorage.getItem(k);if(p.has('view')||p.has('post')){if(p.get('view')!=='/admin')sessionStorage.setItem(k,u.search)}else if(p.has('code')||u.hash.indexOf('access_token=')>-1){if(s){new URLSearchParams(s).forEach(function(v,n){if(['view','post','user','reel','q','product'].indexOf(n)>-1)p.set(n,v)});sessionStorage.removeItem(k);history.replaceState(history.state,'',u)}}else{sessionStorage.removeItem(k)}}catch(e){}`;

const themeInitScript = `try{var t=localStorage.getItem('trelqo-theme');document.documentElement.dataset.theme=t==='light'?'light':'dark';}catch(e){document.documentElement.dataset.theme='dark';}`;

// HTML mein hi register, taake PWABuilder jaise tools service worker foran dekh saken.
const swRegisterScript = `if('serviceWorker' in navigator){navigator.serviceWorker.register('/sw.js',{scope:'/'}).catch(function(){})}`;

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        <meta name="google-site-verification" content="WWJl5zp9zB494UgthnQ54nFblQnIQRsS1vmdPHPJU7A" />
        {supabaseUrl && <link rel="preconnect" href={supabaseUrl} crossOrigin="anonymous" />}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@700&family=Manrope:wght@400;500;600;700;800&display=swap"
          rel="stylesheet"
        />
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        <script dangerouslySetInnerHTML={{ __html: deepLinkScript }} />
        <script dangerouslySetInnerHTML={{ __html: swRegisterScript }} />
      </head>
      <body><PwaServiceWorker /><MobileRuntime />{children}<QuickEditor /><AccountGuard /></body>
    </html>
  );
}
