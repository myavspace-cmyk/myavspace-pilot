// Do not store authenticated pages or API responses.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", event => {
  if (event.request.method === "GET") event.respondWith(fetch(event.request));
});

// Phone pings. A push carries no content: it only wakes this device. The worker then asks the app, over the
// signed-in person's own session, which pings are waiting (each is returned once) and shows them.
// Android masks the badge to a monochrome silhouette in the status bar.
const ICON = "/app-icons/192";
const BADGE = "/brand/notification-badge-v1.png";
const safeLink = l => (typeof l === "string" && /^\/(?![/\\])/.test(l) ? l : "/notifications");

async function showWaiting() {
  let items = [];
  try {
    const r = await fetch("/api/push", { credentials: "same-origin", cache: "no-store" });
    if (r.ok && (r.headers.get("content-type") || "").includes("application/json")) items = (await r.json()).items || [];
  } catch { /* offline or signed out: show the generic ping below */ }
  // Browsers require every push to show something; without details (signed out, already shown) show a plain one.
  if (!items.length) {
    return self.registration.showNotification("MyAVSpace", { body: "You have a new notification.", icon: ICON, badge: BADGE, tag: "mavs", data: { link: "/notifications" } });
  }
  const shown = items.slice(0, 3);
  for (const n of shown) {
    await self.registration.showNotification(n.urgent ? "MyAVSpace: urgent" : "MyAVSpace", {
      body: String(n.title || "New notification").slice(0, 240), icon: ICON, badge: BADGE,
      tag: `mavs-${n.id}`, data: { link: safeLink(n.link) }, requireInteraction: !!n.urgent,
    });
  }
  if (items.length > shown.length) {
    await self.registration.showNotification("MyAVSpace", { body: `${items.length - shown.length} more waiting`, icon: ICON, badge: BADGE, tag: "mavs-more", data: { link: "/notifications" } });
  }
}

// Tell open MyAVSpace tabs a notification arrived, so the menu's unread badge updates right away.
async function tellTabs() {
  const tabs = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const c of tabs) c.postMessage({ type: "mavs-notify" });
}

self.addEventListener("push", event => event.waitUntil(Promise.all([showWaiting(), tellTabs()])));

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const url = new URL(safeLink(event.notification.data && event.notification.data.link), self.location.origin).href;
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of open) {
      if (new URL(c.url).origin === self.location.origin && "focus" in c) { await c.focus(); if ("navigate" in c) await c.navigate(url); return; }
    }
    await self.clients.openWindow(url);
  })());
});

// The browser replaced this device's push address: register the new one for whoever is signed in here.
self.addEventListener("pushsubscriptionchange", event => {
  event.waitUntil((async () => {
    const key = event.oldSubscription && event.oldSubscription.options && event.oldSubscription.options.applicationServerKey;
    const sub = event.newSubscription || (key ? await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }) : null);
    if (!sub) return;
    await fetch("/api/push", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "subscribe", endpoint: sub.endpoint }) }).catch(() => {});
    if (event.oldSubscription) {
      await fetch("/api/push", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "unsubscribe", endpoint: event.oldSubscription.endpoint }) }).catch(() => {});
    }
  })());
});
