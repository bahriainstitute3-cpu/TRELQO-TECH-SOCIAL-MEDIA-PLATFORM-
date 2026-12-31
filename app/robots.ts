import type { MetadataRoute } from 'next';
import { siteUrl } from '../lib/seo';

export const dynamic = 'force-static';

// Private pages par noindex laga hai; Google woh tag parh sake is liye yahan block nahi kiya.
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: '*', allow: '/' }, sitemap: `${siteUrl}/sitemap.xml` };
}
