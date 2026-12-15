// Service worker for the offline show-day page only. Scope: /offline/. Caches the static shell (no data, no
// authenticated responses) and never handles anything outside /offline/. A new VERSION replaces the old cache.
const VERSION = "offline-shell-v1";
const SHELL = ["/offline/index.html", "/offline/app.mjs", "/offline/core.mjs", "/offline/styles.css"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k))))); self.clients.claim(); });
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || !SHELL.includes(u.pathname)) return;   // everything else: untouched
  e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); } return r; })
    .catch(() => caches.match(e.request).then((m) => m ?? caches.match("/offline/index.html"))));
});
