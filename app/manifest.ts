import type { MetadataRoute } from 'next';

export const revalidate = false;

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Qlipzagram',
    short_name: 'Qlipzagram',
    description: 'Connect, discover, shop, book and grow on Qlipzagram.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#071126',
    theme_color: '#071126',
    icons: [
      { src: '/pwa-icon.png', sizes: '1254x1254', type: 'image/png', purpose: 'any' },
    ],
  };
}
