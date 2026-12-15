// Service worker for the offline show-day page only. Scope: /offline/.
// Caches exactly the four static shell files below (public, no data, no cookies) and nothing else:
//   - only same-origin GETs whose path is on the list and which carry no query string;
//   - only complete, same-origin, non-redirected 200 responses are stored;
//   - every other request (API, pages, data, other origins) is not intercepted at all.
// Bumping VERSION replaces the cache; the old one is deleted on activate.
const VERSION = "offline-shell-v1";
const SHELL = ["/offline/index.html", "/offline/app.mjs", "/offline/core.mjs", "/offline/styles.css"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k))))); self.clients.claim(); });
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== self.location.origin || u.search || !SHELL.includes(u.pathname)) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok && r.status === 200 && r.type === "basic" && !r.redirected) { const copy = r.clone(); caches.open(VERSION).then((c) => c.put(u.pathname, copy)); }
    return r;
  }).catch(() => caches.match(u.pathname).then((m) => m ?? caches.match("/offline/index.html"))));
});
