import type { MetadataRoute } from 'next';
import { SEO, siteUrl } from '../lib/seo';

export const dynamic = 'force-static';

export default function sitemap(): MetadataRoute.Sitemap {
  if (!siteUrl) return [];
  return Object.entries(SEO).filter(([, page]) => page.index)
    .map(([path]) => ({ url: path === '/' ? `${siteUrl}/` : `${siteUrl}${path}/` }));
}
