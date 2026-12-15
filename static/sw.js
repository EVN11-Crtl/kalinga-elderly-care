const CACHE = "kalinga-offline-62";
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

const ask = async path => {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 4000);
  try {
    const resp = await fetch(path, { cache: "no-store", credentials: "same-origin", signal: stop.signal });
    if (resp.ok && !resp.redirected) return await resp.json();
  } catch (e) { } finally { clearTimeout(timer); }
  return null;
};

self.addEventListener("push", event => {
  event.waitUntil((async () => {
    const info = (await ask("/notifications/latest")) || (await ask("/push/message"));
    const known = !!(info && info.title);
    const dose = !!(info && info.dose);
    const loud = dose || !info;
    const actions = info && info.dose_id
      ? [{ action: "taken", title: "Taken" }, { action: "snooze", title: "Snooze " + (info.snooze || 10) + " min" }]
      : [];
    await self.registration.showNotification(known ? info.title : "Kalinga", {
      body: known ? info.body : (info ? "You have a new update. Tap to open." : "Something needs you. Tap to open."),
      icon: "/static/icon-192.png", badge: "/static/icon-192.png",
      tag: dose ? "kalinga-dose" : "kalinga-update", renotify: true, requireInteraction: loud, silent: false,
      vibrate: loud ? [300, 150, 300, 150, 600] : [200, 100, 200],
      actions,
      data: { url: (info && info.url) || "/notifications", dose: info && info.dose_id || 0,
              csrf: info && info.csrf || "", minutes: info && info.snooze || 10 }
    });
  })());
});

const open = async target => {
  const list = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const client of list) {
    if ("focus" in client) {
      client.postMessage({ type: "ring" });
      const focused = await client.focus();
      return focused && focused.navigate ? focused.navigate(target).catch(() => focused) : focused;
    }
  }
  return self.clients.openWindow(target);
};

const answer = async (note, action) => {
  try {
    const resp = await fetch("/reminders/doses/" + note.dose + "/answer", {
      method: "POST", credentials: "same-origin", headers: { "X-Requested-With": "fetch" },
      body: new URLSearchParams({ csrf: note.csrf, action, minutes: String(note.minutes) })
    });
    if (!resp.ok || resp.redirected) return false;
    return !!(await resp.json()).ok;
  } catch (e) { return false; }
};

self.addEventListener("notificationclick", event => {
  const note = event.notification.data || {};
  const target = note.url || "/notifications";
  event.notification.close();
  if (note.dose && (event.action === "taken" || event.action === "snooze")) {
    event.waitUntil(answer(note, event.action).then(async done => {
      if (!done) return open(target);
      const list = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      list.forEach(client => client.postMessage({ type: "sync" }));
    }));
    return;
  }
  event.waitUntil(open(target));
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
