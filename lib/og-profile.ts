import { createClient } from '@supabase/supabase-js';
import { siteUrl } from './seo';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Server-only, login-less client: it sees exactly what Supabase allows the public to see. */
export function publicDb() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return url && key ? createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
}

export function requestOrigin(request: Request) {
  if (siteUrl) return siteUrl;
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host');
  return host ? `${request.headers.get('x-forwarded-proto') || 'https'}://${host}` : new URL(request.url).origin;
}

/** Returns null for unknown, inactive and private profiles. */
export async function publicProfile(id: string) {
  const db = publicDb();
  if (!db || !UUID.test(id)) return null;
  const { data, error } = await db.from('profiles')
    .select('name,username,bio,avatar_url,is_private,account_status')
    .eq('id', id).maybeSingle();
  if (error) console.error('[OG] profile lookup failed:', error.message);
  return data && !data.is_private && data.account_status === 'active' ? data : null;
}
