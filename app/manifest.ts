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
    background_color: '#080b12',
    theme_color: '#080b12',
    icons: [{ src: '/pwa-icon.png', sizes: '1254x1254', type: 'image/png', purpose: 'any' }],
  };
}
