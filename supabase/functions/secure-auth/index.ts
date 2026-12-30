// Login lock and password-reset quota. Deploy with: supabase functions deploy secure-auth --no-verify-jwt
import { createClient } from 'npm:@supabase/supabase-js@2';

const url = Deno.env.get('SUPABASE_URL') ?? '';
const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false, autoRefreshToken: false } });
const appOrigin = Deno.env.get('TRELQO_APP_ORIGIN') ?? '';

Deno.serve(async request => {
  const origin = request.headers.get('origin') ?? '';
  const cors = { 'Access-Control-Allow-Origin': appOrigin, 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin' };
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (request.method !== 'POST' || !appOrigin || origin !== appOrigin) return reply({ error: 'Request not allowed.' }, 403);

  const body = await request.json().catch(() => ({})) as { action?: string; email?: string; password?: string; redirectTo?: string };
  const email = String(body.email ?? '').trim().toLowerCase();
  if (!email || email.length > 254 || !['login', 'reset'].includes(body.action ?? '')) return reply({ error: 'Invalid request.' }, 400);

  const { data: gate, error: gateError } = await service.rpc('auth_gate', { p_email: email, p_action: body.action });
  if (gateError) return reply({ error: 'Security check failed. Please try again.' }, 500);
  if (!gate.allowed) return reply({ error: gate.message });

  const client = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  if (body.action === 'reset') {
    const redirectTo = String(body.redirectTo ?? '').startsWith(appOrigin) ? body.redirectTo : appOrigin;
    const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo });
    return reply(error ? { error: error.message } : { ok: true });
  }

  const { data, error } = await client.auth.signInWithPassword({ email, password: String(body.password ?? '') });
  if (error) {
    if (error.code === 'invalid_credentials') await service.from('security_events').insert({ kind: 'login_failed', identifier: email });
    return reply({ error: error.message });
  }
  await service.from('security_events').insert({ kind: 'login_ok', identifier: email, user_id: data.user.id });
  return reply({ session: { access_token: data.session.access_token, refresh_token: data.session.refresh_token } });
});
