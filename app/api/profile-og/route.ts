import { publicProfile, requestOrigin } from '../../../lib/og-profile';

export const dynamic = 'force-dynamic';

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] as string);

// Social crawlers ko (next.config.mjs rewrite ke zariye) yeh HTML milta hai. Users ko normal app.
export async function GET(request: Request) {
  // Rewrite ke baad request.url mein asal shared URL (?user=) bhi aa sakta hai.
  const params = new URL(request.url).searchParams;
  const id = params.get('id') || params.get('user') || '';
  const profile = await publicProfile(id);
  const origin = requestOrigin(request);
  const pageUrl = `${origin}/?view=/profile&user=${encodeURIComponent(id)}`;

  const name = profile?.name || 'Qlipzagram';
  const title = profile?.username ? `${name} (@${profile.username})` : name;
  const description = profile ? (profile.bio?.trim() || `View ${name}'s profile on Qlipzagram.`) : 'View a member profile on Qlipzagram.';
  // ?v= photo badalne par crawlers ka purana cache hata deta hai.
  const version = profile?.avatar_url ? encodeURIComponent(profile.avatar_url.slice(-40)) : 'default';
  const image = profile?.avatar_url
    ? `${origin}/api/og-image/?id=${encodeURIComponent(id)}&v=${version}`
    : `${origin}/og-default.jpg`;

  const meta = [
    ['property', 'og:site_name', 'Qlipzagram'],
    ['property', 'og:type', 'website'],
    ['property', 'og:title', title],
    ['property', 'og:description', description],
    ['property', 'og:url', pageUrl],
    ['property', 'og:image', image],
    ['property', 'og:image:secure_url', image],
    ['property', 'og:image:type', 'image/jpeg'],
    ['property', 'og:image:width', '600'],
    ['property', 'og:image:height', '600'],
    ['name', 'description', description],
    ['name', 'twitter:card', 'summary_large_image'],
    ['name', 'twitter:title', name],
    ['name', 'twitter:description', description],
    ['name', 'twitter:image', image],
  ].map(([attr, key, value]) => `<meta ${attr}="${key}" content="${escapeHtml(value)}">`).join('\n');

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtml(title)}</title>
${meta}
</head>
<body><a href="${escapeHtml(pageUrl)}">${escapeHtml(title)}</a></body>
</html>`;

  return new Response(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'User-Agent' },
  });
}
