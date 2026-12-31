self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open('qlipzagram-pwa-v1');
    await cache.add('/offline.html');
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith('qlipzagram-pwa-') && key !== 'qlipzagram-pwa-v1').map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate' || new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    try {
      return await fetch(event.request);
    } catch {
      return (await caches.match('/offline.html')) || Response.error();
    }
  })());
});

self.addEventListener('push', event => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; }
  catch { payload = { body: event.data?.text() ?? '' }; }
  const title = payload.title || 'Qlipzagram';
  event.waitUntil(self.registration.showNotification(title, {
    body: payload.body || 'You have a new Qlipzagram notification.',
    tag: payload.tag || 'trelqo-notification',
    data: { url: payload.url || '/' },
    renotify: true,
    silent: false,
    vibrate: [200, 100, 200],
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const rawUrl = event.notification.data?.url || '/';
  let target;
  try { target = new URL(rawUrl, self.location.origin); }
  catch { target = new URL('/', self.location.origin); }
  if (target.origin !== self.location.origin) target = new URL('/', self.location.origin);
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = windows.find(client => new URL(client.url).origin === self.location.origin);
    if (existing) {
      await existing.focus();
      if ('navigate' in existing) await existing.navigate(target.href);
      return;
    }
    await self.clients.openWindow(target.href);
  })());
});
