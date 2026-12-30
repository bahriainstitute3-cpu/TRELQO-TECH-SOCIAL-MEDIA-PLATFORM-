// Called by a Supabase Database Webhook on every new row in public.notifications.
import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2';

const env = (name: string) => Deno.env.get(name) ?? '';
const service = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
// Every notification is pushed. push_notification_deliveries stops a second copy from the older push functions.
const pages: Record<string, string> = {
  admin_review: 'admin', business_applicant: 'business', listing: 'business', products: 'business', services_catalog: 'business',
  jobs: 'business', job_application: 'jobs', order: 'marketplace', booking: 'services', conversation: 'messages',
};

Deno.serve(async request => {
  const secret = env('BUSINESS_PUSH_SECRET');
  if (!secret || request.headers.get('x-webhook-secret') !== secret) return new Response('Forbidden', { status: 403 });
  const { record } = await request.json().catch(() => ({ record: null }));
  if (!record?.id || !record.user_id) return Response.json({ sent: 0 });

  webpush.setVapidDetails(env('WEB_PUSH_VAPID_SUBJECT'), env('WEB_PUSH_VAPID_PUBLIC_KEY'), env('WEB_PUSH_VAPID_PRIVATE_KEY'));
  const { data: subs, error } = await service.from('push_subscriptions').select('id,endpoint,p256dh,auth').eq('user_id', record.user_id);
  if (error) return new Response(error.message, { status: 500 });
  const payload = JSON.stringify({ title: record.title || 'Qlipzagram', body: record.body || 'Open Qlipzagram to see the update.', url: `/?view=%2F${pages[record.target_type] ?? 'notifications'}`, tag: `activity:${record.id}` });
  let sent = 0;
  for (const sub of subs ?? []) {
    const reserved = await service.from('push_notification_deliveries').insert({ notification_id: record.id, subscription_id: sub.id });
    if (reserved.error) continue;
    try {
      await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload, { urgency: 'high' });
      sent++;
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      console.error('Push failed', status);
      if (status === 404 || status === 410) await service.from('push_subscriptions').delete().eq('id', sub.id);
    }
  }
  return Response.json({ sent });
});
