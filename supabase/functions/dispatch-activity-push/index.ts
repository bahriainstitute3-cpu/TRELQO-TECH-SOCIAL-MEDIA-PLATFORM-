import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2';

const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const appOrigin = Deno.env.get('TRELQO_APP_ORIGIN') ?? '';
const vapidPublic = Deno.env.get('WEB_PUSH_VAPID_PUBLIC_KEY') ?? '';
const vapidPrivate = Deno.env.get('WEB_PUSH_VAPID_PRIVATE_KEY') ?? '';
const vapidSubject = Deno.env.get('WEB_PUSH_VAPID_SUBJECT') ?? '';
const service = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const corsHeaders = { 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Origin': appOrigin, Vary: 'Origin' };
function response(status: number, body: Record<string, unknown>) { return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }); }

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return response(405, { error: 'Method not allowed' });
  if (!appOrigin || request.headers.get('origin') !== appOrigin) return response(403, { error: 'Origin not allowed' });
  if (!supabaseUrl || !serviceKey || !vapidPublic || !vapidPrivate || !vapidSubject) return response(503, { error: 'Web push is not configured.' });
  const token = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: authData, error: authError } = await service.auth.getUser(token);
  if (authError || !authData.user) return response(401, { error: 'Sign in is required.' });
  let body: { kind?: string; target_type?: string; target_id?: string };
  try { body = await request.json(); } catch { return response(400, { error: 'Invalid request body.' }); }
  if (!['post_like', 'post_comment', 'comment_reply', 'message'].includes(body.kind ?? '') || !['post', 'conversation'].includes(body.target_type ?? '') || !body.target_id) return response(400, { error: 'Activity is invalid.' });

  const recentSince = new Date(Date.now() - 90_000).toISOString();
  const { data: notifications, error } = await service.from('notifications')
    .select('id,user_id,actor_id,kind,title,body,target_type,target_id,created_at')
    .eq('actor_id', authData.user.id).eq('kind', body.kind).eq('target_type', body.target_type).eq('target_id', body.target_id)
    .gte('created_at', recentSince).neq('user_id', authData.user.id).limit(25);
  if (error) return response(500, { error: 'Activity notifications could not be loaded.' });
  if (!notifications?.length) return response(200, { sent: 0 });
  webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);
  let sent = 0;
  let expired = 0;
  for (const notification of notifications) {
    const { data: subscriptions } = await service.from('push_subscriptions').select('id,endpoint,p256dh,auth,expiration_time').eq('user_id', notification.user_id);
    for (const subscription of subscriptions ?? []) {
      if (subscription.expiration_time && Number(subscription.expiration_time) <= Date.now()) {
        await service.from('push_subscriptions').delete().eq('id', subscription.id); expired++; continue;
      }
      const { error: reserveError } = await service.from('push_notification_deliveries').insert({ notification_id: notification.id, subscription_id: subscription.id });
      if (reserveError) continue;
      let url = '/?view=%2Fnotifications';
      if (notification.target_type === 'conversation') url = '/?view=%2Fmessages';
      else if (notification.target_type === 'post') url = '/?view=%2F';
      const payload = JSON.stringify({ title: notification.title || 'Qlipzagram', body: notification.body || 'You have a new notification.', url, tag: `activity:${notification.id}` });
      try { await webpush.sendNotification({ endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } }, payload); sent++; }
      catch (sendError) {
        const status = Number((sendError as { statusCode?: number }).statusCode ?? 0);
        if (status === 404 || status === 410) { await service.from('push_subscriptions').delete().eq('id', subscription.id); expired++; }
        else await service.from('push_notification_deliveries').delete().eq('notification_id', notification.id).eq('subscription_id', subscription.id);
      }
    }
  }
  return response(200, { sent, expired });
});
