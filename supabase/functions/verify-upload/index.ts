// Checks the real size of a Cloudinary upload against Platform Settings.
import { createClient } from 'npm:@supabase/supabase-js@2';

const CLOUD = 'vqxezmpo';
const service = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false, autoRefreshToken: false } });
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

async function sha1(text: string) {
  const hash = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const token = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: { user } } = await service.auth.getUser(token);
  if (!user) return reply({ error: 'Sign in is required.' }, 401);
  const { url } = await request.json().catch(() => ({}));
  const match = String(url ?? '').match(/^https:\/\/res\.cloudinary\.com\/([^/]+)\/(image|video)\/upload\/(?:.*\/)?([0-9a-f-]{36}\/[0-9a-f-]{36})\.\w+$/);
  if (!match || match[1] !== CLOUD || !match[3].startsWith(`${user.id}/`)) return reply({ error: 'Upload is not valid.' });
  const [, , type, publicId] = match;
  const key = Deno.env.get('CLOUDINARY_API_KEY') ?? '';
  const secret = Deno.env.get('CLOUDINARY_API_SECRET') ?? '';
  const info = await fetch(`https://api.cloudinary.com/v1_1/${CLOUD}/resources/${type}/upload/${publicId}`, { headers: { Authorization: `Basic ${btoa(`${key}:${secret}`)}` } });
  if (!info.ok) return reply({ error: 'The upload could not be verified.' });
  const { bytes } = await info.json();
  const { data: setting } = await service.from('platform_settings').select('value,enabled').eq('key', type === 'video' ? 'video_mb' : 'post_image_mb').single();
  if (setting?.enabled && bytes > setting.value * 1048576) {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = await sha1(`public_id=${publicId}&timestamp=${timestamp}${secret}`);
    await fetch(`https://api.cloudinary.com/v1_1/${CLOUD}/${type}/destroy`, { method: 'POST', body: new URLSearchParams({ public_id: publicId, timestamp, signature, api_key: key }) });
    return reply({ error: `File size limit reached: this file must be ${setting.value} MB or smaller.` });
  }
  const { error } = await service.from('verified_uploads').upsert({ public_id: publicId, user_id: user.id, bytes });
  return reply(error ? { error: 'The upload could not be recorded.' } : { ok: true });
});
