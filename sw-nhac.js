/* Service worker NHẮC NHỞ — App Kanban Khoa Gây mê Hồi sức (03/12/2026)
   CHỈ nhận thông báo đẩy và mở app khi bấm vào thông báo. KHÔNG lưu đệm trang (không có fetch),
   nên không ảnh hưởng việc tải bản app mới. */
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('push', function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { noiDung: e.data ? e.data.text() : '' }; }
  var tieuDe = d.tieuDe || 'Khoa Gây mê Hồi sức';
  e.waitUntil(Promise.all([
    self.registration.showNotification(tieuDe, {
      body: d.noiDung || '', icon: 'nhac-icon-192.png', badge: 'nhac-icon-192.png',
      tag: d.tag || undefined, renotify: !!d.tag, data: { url: d.url || './#nhacnho' }, lang: 'vi'
    }),
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (ds) {
      ds.forEach(function (c) { try { c.postMessage({ nn: 'moi' }); } catch (x) {} });
    })
  ]));
});
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var url = new URL((e.notification.data && e.notification.data.url) || './#nhacnho', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (ds) {
    for (var i = 0; i < ds.length; i++) {
      if (ds[i].url.indexOf(self.registration.scope) === 0) { ds[i].postMessage({ nn: 'mo', url: url }); return ds[i].focus(); }
    }
    return self.clients.openWindow(url);
  }));
});
