import type { MetadataRoute } from 'next';

export const dynamic = 'force-static';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Qlipzagram',
    short_name: 'Qlipzagram',
    description: 'Qlipzagram social app',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    display_override: ['standalone', 'minimal-ui'],
    lang: 'en',
    orientation: 'any',
    categories: ['social', 'communication'],
    prefer_related_applications: false,
    background_color: '#080b12',
    theme_color: '#080b12',
    icons: [{ src: '/pwa-icon.png', sizes: '1254x1254', type: 'image/png', purpose: 'any' }],
    screenshots: [
      { src: '/pwa-screenshots/reels-mobile.png', sizes: '390x844', type: 'image/png', form_factor: 'narrow', label: 'Qlipzagram on mobile' },
      { src: '/pwa-screenshots/reels-desktop.png', sizes: '1672x941', type: 'image/png', form_factor: 'wide', label: 'Qlipzagram on desktop' },
    ],
  };
}
