import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CLOUD = 'vqxezmpo';
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

async function sha1(text: string) {
  const hash = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!);
  const token = req.headers.get('authorization')?.replace('Bearer ', '') ?? '';
  const { data: { user } } = await db.auth.getUser(token);
  if (!user) return reply({ error: 'Unauthorized' }, 401);

  const { urls } = await req.json();
  if (!Array.isArray(urls) || urls.length > 20) return reply({ error: 'Bad request' }, 400);

  let failed = 0;
  for (const url of urls) {
    const match = String(url).match(/^https:\/\/res\.cloudinary\.com\/([^/]+)\/(image|video)\/upload\/(?:.*\/)?v\d+\/(.+)\.\w+$/);
    // sirf apne folder ki file
    if (!match || match[1] !== CLOUD || !match[3].startsWith(`${user.id}/`)) continue;
    const [, , type, publicId] = match;
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = await sha1(`invalidate=true&public_id=${publicId}&timestamp=${timestamp}${Deno.env.get('CLOUDINARY_API_SECRET')}`);
    const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUD}/${type}/destroy`, {
      method: 'POST',
      body: new URLSearchParams({ public_id: publicId, timestamp, signature, invalidate: 'true', api_key: Deno.env.get('CLOUDINARY_API_KEY')! }),
    });
    const result = await res.json().catch(() => ({}));
    if (result.result !== 'ok' && result.result !== 'not found') failed += 1;
  }
  return reply({ failed }, failed ? 502 : 200);
});
