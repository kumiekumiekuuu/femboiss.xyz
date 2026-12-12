const CACHE = "fo-app-v4";
const SHELL = ["./", "./index.html", "./app.js", "./config.js", "./manifest.webmanifest", "./icon-192.png", "./icon-512.png", "./badge-96.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (e) => {
  if (e.data && e.data.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url);
  if (e.request.mode === "navigate" || url.pathname.endsWith("/index.html") ||
      url.pathname.endsWith("/config.js") || url.pathname.endsWith("/app.js")) {
    e.respondWith(fetch(e.request).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request)));
    return;
  }
  e.respondWith(
    caches.match(e.request).then((hit) => hit || fetch(e.request).catch(() => caches.match("./index.html")))
  );
});

// Real server push lands here once the backend is deployed.
self.addEventListener("push", (e) => {
  let data = { title: "femboy order :3", body: "something cute happened", url: "./" };
  try { if (e.data) data = Object.assign(data, e.data.json()); } catch (_) {
    try { data.body = e.data.text(); } catch (_) {}
  }
  const opts = {
    body: data.body,
    // icon = large bow thumbnail; badge = small monochrome silhouette.
    // Badge must be transparent/monochrome: Android renders only its
    // alpha mask, so the opaque full-color icon showed as a solid square.
    icon: data.icon || "https://femboiss.xyz/app/icon-192.png",
    badge: data.badge || "https://femboiss.xyz/app/badge-96.png",
    data: { url: data.url || "./" }
  };
  if (data.image) opts.image = data.image;
  e.waitUntil(self.registration.showNotification(data.title, opts));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "./";
  e.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) { if ("focus" in c) { c.navigate(url); return c.focus(); } }
      return clients.openWindow(url);
    })
  );
});
