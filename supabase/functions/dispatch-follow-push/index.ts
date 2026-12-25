import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2';

const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const appOrigin = Deno.env.get('TRELQO_APP_ORIGIN') ?? '';
const vapidPublic = Deno.env.get('WEB_PUSH_VAPID_PUBLIC_KEY') ?? '';
const vapidPrivate = Deno.env.get('WEB_PUSH_VAPID_PRIVATE_KEY') ?? '';
const vapidSubject = Deno.env.get('WEB_PUSH_VAPID_SUBJECT') ?? '';

const service = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const corsHeaders = {
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Origin': appOrigin,
  'Vary': 'Origin',
};

function response(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return response(405, { error: 'Method not allowed' });
  if (!appOrigin || request.headers.get('origin') !== appOrigin) return response(403, { error: 'Origin not allowed' });
  if (!supabaseUrl || !serviceKey || !anonKey || !vapidPublic || !vapidPrivate || !vapidSubject) {
    return response(503, { error: 'Web push is not configured on this project.' });
  }

  const bearer = request.headers.get('authorization') ?? '';
  const token = bearer.replace(/^Bearer\s+/i, '');
  if (!token) return response(401, { error: 'Sign in is required.' });
  const { data: authData, error: authError } = await service.auth.getUser(token);
  if (authError || !authData.user) return response(401, { error: 'Session is not valid.' });

  let body: { recipient_id?: string };
  try { body = await request.json(); }
  catch { return response(400, { error: 'Invalid request body.' }); }
  const recipientId = body.recipient_id ?? '';
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(recipientId) || recipientId === authData.user.id) {
    return response(400, { error: 'Recipient is invalid.' });
  }

  const { data: relation, error: relationError } = await service.from('follows').select('follower')
    .eq('follower', authData.user.id).eq('followed', recipientId).maybeSingle();
  if (relationError) return response(500, { error: 'Follow status could not be verified.' });
  if (!relation) return response(403, { error: 'A current follow is required to send this push.' });

  const { data: notification, error: notificationError } = await service.from('notifications')
    .select('id,title,body,created_at').eq('user_id', recipientId).eq('actor_id', authData.user.id)
    .eq('kind', 'new_follower').eq('target_id', authData.user.id).eq('is_read', false)
    .order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (notificationError) return response(500, { error: 'Follow notification could not be found.' });
  if (!notification) return response(200, { sent: 0, reason: 'No new follow notification.' });

  const [{ data: actor }, { data: subscriptions, error: subscriptionError }] = await Promise.all([
    service.from('profiles').select('username,name').eq('id', authData.user.id).maybeSingle(),
    service.from('push_subscriptions').select('id,endpoint,p256dh,auth,expiration_time').eq('user_id', recipientId),
  ]);
  if (subscriptionError) return response(500, { error: 'Push devices could not be loaded.' });
  if (!subscriptions?.length) return response(200, { sent: 0, reason: 'No enabled push devices.' });

  webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);
  const actorHandle = actor?.username ? `@${actor.username}` : actor?.name ?? 'Someone';
  const payload = JSON.stringify({
    title: 'New follower',
    body: `${actorHandle} started following you.`,
    url: `/?view=%2Fprofile&user=${encodeURIComponent(authData.user.id)}`,
    tag: `new-follower:${authData.user.id}`,
  });
  let sent = 0;
  let expired = 0;
  for (const subscription of subscriptions) {
    if (subscription.expiration_time && Number(subscription.expiration_time) <= Date.now()) {
      await service.from('push_subscriptions').delete().eq('id', subscription.id);
      expired++;
      continue;
    }
    const { error: reserveError } = await service.from('push_notification_deliveries').insert({
      notification_id: notification.id,
      subscription_id: subscription.id,
    });
    if (reserveError?.code === '23505') continue;
    if (reserveError) continue;
    try {
      await webpush.sendNotification({ endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } }, payload);
      sent++;
    } catch (error) {
      const status = Number((error as { statusCode?: number }).statusCode ?? 0);
      if (status === 404 || status === 410) {
        await service.from('push_subscriptions').delete().eq('id', subscription.id);
        expired++;
      } else {
        await service.from('push_notification_deliveries').delete()
          .eq('notification_id', notification.id).eq('subscription_id', subscription.id);
      }
    }
  }
  return response(200, { sent, expired });
});
