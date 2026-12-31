import sharp from 'sharp';
import { publicDb, publicProfile, requestOrigin } from '../../../lib/og-profile';

export const dynamic = 'force-dynamic';

// Sirf inhi hosts se bahar ki photo fetch hoti hai (avatar_url user badal sakta hai).
const EXTERNAL_HOSTS = /(^|\.)(res\.cloudinary\.com|googleusercontent\.com)$/i;

async function readAvatar(avatarUrl: string): Promise<ArrayBuffer | null> {
  const stored = avatarUrl.match(/\/storage\/v1\/object\/(?:public|sign)\/(avatars|trelqo-media)\/([^?#]+)/);
  if (stored) {
    const db = publicDb();
    if (!db) return null;
    const { data, error } = await db.storage.from(stored[1]).download(decodeURIComponent(stored[2]));
    if (error) console.error('[OG] avatar download failed (migration 105 chalayein):', error.message);
    return data ? data.arrayBuffer() : null;
  }
  const url = new URL(avatarUrl);
  if (url.protocol !== 'https:' || !EXTERNAL_HOSTS.test(url.hostname)) return null;
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(8000) });
  return response.ok ? response.arrayBuffer() : null;
}

export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get('id') ?? '';
  try {
    const profile = await publicProfile(id);
    const source = profile?.avatar_url ? await readAvatar(profile.avatar_url) : null;
    if (source) {
      const jpeg = await sharp(Buffer.from(source)).rotate()
        .resize(600, 600, { fit: 'cover' }).flatten({ background: '#05070f' })
        .jpeg({ quality: 82 }).toBuffer();
      return new Response(new Uint8Array(jpeg), {
        headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=300, s-maxage=3600' },
      });
    }
  } catch (error) {
    console.error('[OG] image failed:', error);
  }
  return Response.redirect(`${requestOrigin(request)}/og-default.jpg`, 302);
}
