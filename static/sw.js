

const CACHE = "kalinga-offline-60";
const KEEP = ["/static/offline.html", "/static/style.css", "/static/logo-sm.png"];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(c => c.addAll(KEEP)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil(caches.keys()
    .then(names => Promise.all(names.filter(n => n !== CACHE).map(n => caches.delete(n))))

    .then(() => self.registration.navigationPreload && self.registration.navigationPreload.enable())
    .then(() => self.clients.claim()));
});

self.addEventListener("push", event => {
  event.waitUntil((async () => {
    let dose = 0;
    try {
      const resp = await fetch("/reminders/alarms", { cache: "no-store", credentials: "same-origin" });
      if (resp.ok && !resp.redirected) dose = ((await resp.json()).alarms || []).length;
    } catch (e) {}
    const options = dose
      ? { body: "It is time to take your medicine. Tap to answer.", tag: "kalinga-dose", requireInteraction: true,
          vibrate: [300, 150, 300, 150, 600], data: { url: "/reminders" } }
      : { body: "You have a new update. Open the portal to see it.", tag: "kalinga-update",
          vibrate: [200, 100, 200], data: { url: "/notifications" } };
    await self.registration.showNotification(dose ? "Time to take your medicine" : "Kalinga",
      { ...options, icon: "/static/icon-192.png", badge: "/static/icon-192.png", renotify: true });
  })());
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || "/notifications";
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
    for (const client of list) {
      if ("focus" in client) {
        client.postMessage({ type: "ring" });
        return client.focus().then(c => (c && c.navigate ? c.navigate(target).catch(() => c) : c));
      }
    }
    return self.clients.openWindow(target);
  }));
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin) return;
  if (request.mode === "navigate") {
    event.respondWith(Promise.resolve(event.preloadResponse)
      .then(early => early || fetch(request))
      .catch(() => caches.match("/static/offline.html")));
  } else if (KEEP.includes(url.pathname)) {
    event.respondWith(fetch(request).catch(() => caches.match(url.pathname)));
  }
});
