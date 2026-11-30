// JMONEY service worker: only shows alerts. It does not cache anything, so app updates work as before.
const ALERTS = "https://jmoney-alerts.jfmori.workers.dev/";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("push", e => e.waitUntil((async () => {
  let items = [];
  try { const r = await fetch(ALERTS + "latest", { cache: "no-store" }); items = await r.json() } catch (err) {}
  const fresh = items.filter(x => Date.now() - x.t < 10 * 60000);
  if (!fresh.length) return self.registration.showNotification("JMONEY", { body: "Something on your ladder needs a look.", tag: "jmoney" });
  const t0 = fresh[0].t;   // everything from the same check
  for (const x of fresh.filter(x => x.t === t0).reverse())
    await self.registration.showNotification(x.title, { body: x.body, tag: x.id, icon: "jmoney-icon.png", badge: "jmoney-icon.png", data: { url: "./" } });
})()));
self.addEventListener("notificationclick", e => { e.notification.close(); e.waitUntil((async () => {
  const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  if (all.length) return all[0].focus();
  return self.clients.openWindow("./");
})()) });
