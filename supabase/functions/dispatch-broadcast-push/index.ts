// Sends one batch of browser pushes for an admin broadcast. The dashboard calls it until `more` is false.
import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2';

const url = Deno.env.get('SUPABASE_URL') ?? '';
const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false, autoRefreshToken: false } });
const appOrigin = Deno.env.get('TRELQO_APP_ORIGIN') ?? '';
const vapidPublic = Deno.env.get('WEB_PUSH_VAPID_PUBLIC_KEY') ?? '';
const vapidPrivate = Deno.env.get('WEB_PUSH_VAPID_PRIVATE_KEY') ?? '';
const vapidSubject = Deno.env.get('WEB_PUSH_VAPID_SUBJECT') ?? '';
const cors = { 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Origin': appOrigin, Vary: 'Origin' };
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const BATCH = 200;

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (request.method !== 'POST' || !appOrigin || request.headers.get('origin') !== appOrigin) return reply(403, { error: 'Request not allowed.' });
  if (!vapidPublic || !vapidPrivate || !vapidSubject) return reply(503, { error: 'Web push is not configured.' });

  // Admin check runs in the database with the caller's own token.
  const caller = createClient(url, anonKey, { global: { headers: { Authorization: request.headers.get('authorization') ?? '' } }, auth: { persistSession: false } });
  const { data: isAdmin } = await caller.rpc('is_admin');
  if (!isAdmin) return reply(403, { error: 'Administrator permission required.' });

  const { broadcast_id } = await request.json().catch(() => ({}));
  const { data: broadcast } = await service.from('admin_broadcasts').select('id,title,message').eq('id', broadcast_id).maybeSingle();
  if (!broadcast) return reply(404, { error: 'Broadcast not found.' });
  const { data: targets, error } = await service.rpc('broadcast_push_targets', { p_id: broadcast.id, p_limit: BATCH });
  if (error) return reply(500, { error: 'Push recipients could not be loaded.' });

  webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);
  let sent = 0;
  let failed = 0;
  type Target = { notification_id: string; subscription_id: string; endpoint: string; p256dh: string; auth_key: string };
  const rows = (targets ?? []) as Target[];
  for (let start = 0; start < rows.length; start += 20) {
    await Promise.all(rows.slice(start, start + 20).map(async t => {
      // the primary key makes this a once-only claim
      const { error: claimed } = await service.from('push_notification_deliveries').insert({ notification_id: t.notification_id, subscription_id: t.subscription_id });
      if (claimed) return;
      try {
        await webpush.sendNotification({ endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth_key } },
          JSON.stringify({ title: broadcast.title, body: broadcast.message.slice(0, 200), url: '/?view=%2Fnotifications', tag: `broadcast:${broadcast.id}` }));
        sent++;
      } catch (sendError) {
        failed++;
        const status = Number((sendError as { statusCode?: number }).statusCode ?? 0);
        if (status === 404 || status === 410) await service.from('push_subscriptions').delete().eq('id', t.subscription_id);
      }
    }));
  }
  await service.rpc('add_broadcast_push', { p_id: broadcast.id, p_sent: sent, p_failed: failed });
  return reply(200, { sent, failed, more: rows.length === BATCH });
});
