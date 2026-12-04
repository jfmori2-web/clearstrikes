// ClearStrikes service worker: only shows alerts. It does not cache anything, so app updates work as before.
const ALERTS = "https://jmoney-alerts.jfmori.workers.dev/";
const LOGOS = ["TSLA", "NVDA", "SPCX"];   // tickers with a logo file in logos/ (add one there and here for a new ticker)
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("push", e => e.waitUntil((async () => {
  let items = [];
  try { const r = await fetch(ALERTS + "latest", { cache: "no-store" }); items = await r.json() } catch (err) {}
  const fresh = items.filter(x => Date.now() - x.t < 10 * 60000);
  if (!fresh.length) return self.registration.showNotification("ClearStrikes", { body: "Something on your ladder needs a look.", tag: "clearstrikes" });
  const t0 = fresh[0].t;   // everything from the same check
  for (const x of fresh.filter(x => x.t === t0).reverse()) {
    // urgency dot at the start of the title (shows everywhere, iPhone too): red = in the money, yellow = getting close
    const dot = /in the money/i.test(x.body) ? "🔴 " : /getting close/i.test(x.body) ? "🟡 " : "";
    // the ticker's logo as the icon (Android and computers; iPhone always shows the app icon)
    const sym = ((x.title || "").match(/^([A-Z.]+)\s/) || [])[1], icon = LOGOS.includes(sym) ? `logos/${sym}.png` : "clearstrikes-icon.png";
    await self.registration.showNotification(dot + x.title, { body: x.body, tag: x.id, icon, badge: "icons/badge-96.png", data: { url: "app" } });
  }
})()));
self.addEventListener("notificationclick", e => { e.notification.close(); e.waitUntil((async () => {
  const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  if (all.length) return all[0].focus();
  return self.clients.openWindow("app");
})()) });
