self.addEventListener('push', event => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { payload = {}; }
  if (payload.type === 'dismiss_notice' && typeof payload.tag === 'string' && /^laborde-notice-\d+$/.test(payload.tag)) {
    event.waitUntil(self.registration.getNotifications({ tag: payload.tag }).then(notifications => {
      notifications.forEach(notification => notification.close());
    }));
    return;
  }
  const title = typeof payload.title === 'string' && payload.title ? payload.title : 'Clima de Laborde';
  const body = typeof payload.body === 'string' && payload.body ? payload.body : 'El pronóstico diario ya está disponible.';
  const link = typeof payload.link === 'string' ? payload.link : '/index.html';
  const tag = typeof payload.tag === 'string' && /^laborde-notice-\d+$/.test(payload.tag) ? payload.tag : undefined;
  event.waitUntil(self.registration.showNotification(title, {
    body,
    icon: '/assets/img/municipalidad-app-icon-192.png?v=4',
    tag,
    data: { link }
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  let target;
  try { target = new URL(event.notification.data?.link || '/index.html', self.location.origin); }
  catch { target = new URL('/index.html', self.location.origin); }
  if (target.origin !== self.location.origin) target = new URL('/index.html', self.location.origin);
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clients => {
    const existing = clients.find(client => new URL(client.url).origin === self.location.origin);
    if (existing) return existing.navigate(target.href).then(client => (client || existing).focus());
    return self.clients.openWindow(target.href);
  }));
});
