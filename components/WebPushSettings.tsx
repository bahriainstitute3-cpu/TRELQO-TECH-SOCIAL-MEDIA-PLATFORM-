'use client';

import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Bell, BellOff } from 'lucide-react';

type Props = { db: SupabaseClient; userId: string };

function applicationKey(value: string): Uint8Array {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
  return Uint8Array.from(atob(padded), character => character.charCodeAt(0));
}

function subscriptionKeys(subscription: PushSubscription) {
  const data = subscription.toJSON();
  if (!data.keys?.p256dh || !data.keys.auth) throw new Error('This browser did not provide valid push subscription keys.');
  return { p256dh: data.keys.p256dh, auth: data.keys.auth };
}

export async function removeCurrentPushSubscription(db: SupabaseClient, userId: string) {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration('/');
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  const { error } = await db.from('push_subscriptions').delete().eq('user_id', userId).eq('endpoint', subscription.endpoint);
  if (error) throw error;
  await subscription.unsubscribe();
}

export function WebPushSettings({ db, userId }: Props) {
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [supported, setSupported] = useState(false);
  const vapidPublicKey = process.env.NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY ?? '';

  useEffect(() => {
    setSupported('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window);
  }, []);

  useEffect(() => {
    let active = true;
    if (!supported || Notification.permission !== 'granted') return () => { active = false; };
    void navigator.serviceWorker.getRegistration('/').then(async registration => {
      const browserSubscription = await registration?.pushManager.getSubscription();
      if (!active || !browserSubscription) return;
      const { data } = await db.from('push_subscriptions').select('id').eq('user_id', userId).eq('endpoint', browserSubscription.endpoint).maybeSingle();
      if (active) setEnabled(Boolean(data));
    }).catch(error => { if (active) setNotice(error instanceof Error ? error.message : 'Push settings could not be read.'); });
    return () => { active = false; };
  }, [db, supported, userId]);

  async function enablePush() {
    if (!supported) { setNotice('This browser does not support Web Push.'); return; }
    if (!vapidPublicKey) { setNotice('Web Push needs NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY in the app environment.'); return; }
    setBusy(true); setNotice('');
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') throw new Error(permission === 'denied' ? 'Notifications are blocked in browser settings. Allow them there, then try again.' : 'Notification permission was not granted.');
      await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      // register() can resolve while the worker is still installing. PushManager
      // requires an active worker, so wait for the browser's activated root
      // registration before checking/creating this device's push subscription.
      const registration = await navigator.serviceWorker.ready;
      if (!registration.active) throw new Error('The notification service worker did not activate. Reload Qlipzagram and try again.');
      const subscription = await registration.pushManager.getSubscription() ?? await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: applicationKey(vapidPublicKey) as BufferSource,
      });
      const keys = subscriptionKeys(subscription);
      const { error } = await db.from('push_subscriptions').upsert({
        user_id: userId,
        endpoint: subscription.endpoint,
        p256dh: keys.p256dh,
        auth: keys.auth,
        expiration_time: subscription.expirationTime ? Math.trunc(subscription.expirationTime) : null,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'user_id,endpoint' });
      if (error) throw error;
      setEnabled(true);
      setNotice('Browser push is enabled for this device.');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Browser push could not be enabled.');
    } finally { setBusy(false); }
  }

  async function disablePush() {
    setBusy(true); setNotice('');
    try {
      const registration = await navigator.serviceWorker.getRegistration('/');
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) {
        const { error } = await db.from('push_subscriptions').delete().eq('user_id', userId).eq('endpoint', subscription.endpoint);
        if (error) throw error;
        await subscription.unsubscribe();
      }
      setEnabled(false);
      setNotice('Browser push is disabled for this device.');
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Browser push could not be disabled.'); }
    finally { setBusy(false); }
  }

  return <section className="card web-push-settings">
    <span className="web-push-icon" aria-hidden="true">{enabled ? <Bell size={19}/> : <BellOff size={19}/>}</span>
    <div className="web-push-copy"><p className="eyebrow">WEB PUSH</p><h2>Browser notifications</h2><p className="muted small">Get a push when someone follows you, even when Qlipzagram is not open. Permission is requested only when you enable it.</p>
      {notice && <p className="status-message" role="status">{notice}</p>}
    </div>
    <button type="button" className={`button ${enabled ? 'button-outline' : ''}`} disabled={busy || !supported} onClick={() => void (enabled ? disablePush() : enablePush())}>{busy ? 'Saving…' : enabled ? 'Turn off notifications' : 'Turn on notifications'}</button>
  </section>;
}
