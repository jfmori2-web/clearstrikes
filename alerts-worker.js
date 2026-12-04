// ClearStrikes alerts — a separate Cloudflare Worker (not part of the clearstrikes.com site). Its live address still uses the old name "jmoney-alerts".
// Checks your short strikes once a minute during market hours and sends a push to every device you turned alerts on.
// Needs: a KV namespace bound as ALERTS, and two secrets: PASS (your sync passcode) and FINNHUB (your Finnhub key).
// Cron trigger: * * * * *   (it decides by itself whether the market is open)

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS", "Access-Control-Allow-Headers": "Content-Type,X-Pass" };
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64uStr = s => b64u(new TextEncoder().encode(s));
const get = async (env, k, d) => { const v = await env.ALERTS.get(k); return v ? JSON.parse(v) : d };
const put = (env, k, v) => env.ALERTS.put(k, JSON.stringify(v));

// ---------- VAPID keys: made once by the Worker and kept in KV (never leave Cloudflare) ----------
async function vapid(env) {
  let k = await get(env, "vapid", null);
  if (!k) {
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    k = { priv: await crypto.subtle.exportKey("jwk", pair.privateKey), pub: b64u(await crypto.subtle.exportKey("raw", pair.publicKey)) };
    await put(env, "vapid", k);
  }
  return k;
}
async function sendPush(env, sub) {
  const k = await vapid(env), aud = new URL(sub.endpoint).origin;
  const head = b64uStr(JSON.stringify({ typ: "JWT", alg: "ES256" }));
  const body = b64uStr(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: "mailto:clearstrikes-alerts@example.com" }));
  const key = await crypto.subtle.importKey("jwk", k.priv, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(head + "." + body));
  const r = await fetch(sub.endpoint, { method: "POST", headers: { TTL: "900", Urgency: "high", Authorization: `vapid t=${head}.${body}.${b64u(sig)}, k=${k.pub}` }, body: "" });
  return r.status;
}
// the push carries no text; the phone asks /latest for what to show
async function notify(env, lines) {
  if (!lines.length) return;
  const latest = await get(env, "latest", []);
  const t = Date.now();
  lines.forEach((l, i) => latest.unshift({ id: t + "-" + i, t, ...l }));
  await put(env, "latest", latest.slice(0, 20));
  const subs = await get(env, "subs", []), keep = [];
  for (const s of subs) { let st = 0; try { st = await sendPush(env, s) } catch (e) { st = 0 } if (st !== 404 && st !== 410) keep.push(s) }
  if (keep.length !== subs.length) await put(env, "subs", keep);
}

// ---------- the rules ----------
const ET = d => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(d).map(x => [x.type, x.value]));
  return { day: p.weekday, date: `${p.year}-${p.month}-${p.day}`, min: (+p.hour % 24) * 60 + +p.minute } };
const addDays = (iso, n) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) };
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const sd = iso => MON[+iso.slice(5, 7) - 1] + " " + +iso.slice(8, 10);
const legName = p => `${p.strike2 ? `$${p.strike}/$${p.strike2} ${p.kind} spread` : `$${p.strike} ${p.kind}`} ×${p.qty} (${sd(p.exp)})`;
const sig = p => [p.sym, p.kind, p.strike, p.strike2 || "", p.exp].join("|");
const $ = n => "$" + n.toFixed(2);

async function check(env, now = new Date()) {
  const et = ET(now), weekday = !["Sat", "Sun"].includes(et.day);
  const data = await get(env, "data", null); if (!data) return [];
  const prefs = { near: 2, expiry: true, earnings: true, ...(data.prefs || {}) };
  const today = et.date, shorts = (data.positions || []).filter(p => p.side === "short" && p.exp >= today);
  const mem = await get(env, "mem", {}), before = JSON.stringify(mem), out = [];

  // 1) price vs the strike you sold, during market hours
  if (weekday && et.min >= 570 && et.min <= 960 && env.FINNHUB) {
    const syms = [...new Set(shorts.map(p => p.sym))], px = {};
    for (const s of syms) { try { const q = await (await fetch(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(s)}&token=${env.FINNHUB}`)).json(); if (q && q.c > 0) px[s] = q.c } catch (e) {} }
    mem.lv = mem.lv || {};
    for (const p of shorts) {
      const c = px[p.sym]; if (!c) continue;
      const d = (p.kind === "call" ? p.strike - c : c - p.strike) / c * 100;   // % the stock still has to move to reach your strike
      const k = sig(p), was = mem.lv[k] || 0;
      let lv = d <= 0 ? 2 : d <= prefs.near ? 1 : 0;
      if (lv < was) { if (was === 2 && d < 0.5) lv = 2; else if (was >= 1 && lv === 0 && d < prefs.near + 1) lv = 1 }   // no flapping around the line
      if (lv > was) out.push(lv === 2
        ? { title: `${p.sym} ${$(c)} ${p.kind === "call" ? "rose above" : "fell below"} your $${p.strike}`, body: `${legName(p)} is now in the money.` }
        : { title: `${p.sym} ${$(c)}: ${d.toFixed(1)}% from $${p.strike}`, body: `${legName(p)} is getting close.` });
      if (lv) mem.lv[k] = lv; else delete mem.lv[k];
    }
    Object.keys(mem.lv).forEach(k => { if (!shorts.some(p => sig(p) === k)) delete mem.lv[k] });
  }
  // 2) expiring next trading day: once, at 4:05 pm ET the day before
  if (prefs.expiry && weekday && et.min === 965) {
    const next = et.day === "Fri" ? addDays(today, 3) : addDays(today, 1);
    const exp = shorts.filter(p => p.exp === next);
    if (exp.length) out.push({ title: `${exp.length} position${exp.length > 1 ? "s" : ""} expire${exp.length > 1 ? "" : "s"} ${et.day === "Fri" ? "Monday" : "tomorrow"}`, body: exp.map(p => `${p.sym} ${legName(p)}`).join(", ") });
  }
  // 3) earnings before a short leg expires: once, at 9:00 am ET, within 3 days
  if (prefs.earnings && weekday && et.min === 540) {
    const ed = { ...(mem.earn || {}) };
    for (const s of [...new Set(shorts.map(p => p.sym))]) {
      let date = (data.earn || {})[s];
      if (!date && env.FINNHUB) { try { const r = await (await fetch(`https://finnhub.io/api/v1/calendar/earnings?from=${today}&to=${addDays(today, 7)}&symbol=${s}&token=${env.FINNHUB}`)).json(); date = r.earningsCalendar && r.earningsCalendar[0] && r.earningsCalendar[0].date } catch (e) {} }
      if (!date || date < today || date > addDays(today, 3) || ed[s] === date) continue;
      const after = shorts.filter(p => p.sym === s && p.exp >= date);
      if (after.length) { out.push({ title: `${s} earnings ${date === today ? "today" : sd(date)}`, body: `${after.length} short leg${after.length > 1 ? "s" : ""} expire after it: ${after.map(legName).join(", ")}` }); ed[s] = date }
    }
    mem.earn = ed;
  }

  if (JSON.stringify(mem) !== before) await put(env, "mem", mem);   // KV writes only when something changed
  return out;
}

export default {
  async scheduled(ev, env, ctx) { ctx.waitUntil((async () => notify(env, await check(env)))()) },
  async fetch(req, env) {
    const u = new URL(req.url), path = u.pathname.replace(/\/+$/, "") || "/";
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    if (path === "/vapid") return json({ key: (await vapid(env)).pub });
    if (path === "/latest") return json(await get(env, "latest", []));
    if (!env.PASS || req.headers.get("X-Pass") !== env.PASS) return json({ error: "wrong passcode" }, 401);
    const b = req.method === "GET" ? {} : await req.json().catch(() => ({}));
    if (path === "/subscribe" && b.sub && b.sub.endpoint) {
      const subs = (await get(env, "subs", [])).filter(s => s.endpoint !== b.sub.endpoint);
      subs.push({ endpoint: b.sub.endpoint, device: String(b.device || "").slice(0, 60), added: new Date().toISOString() });
      await put(env, "subs", subs); return json({ ok: true, devices: subs.length });
    }
    if (path === "/unsubscribe" && b.endpoint) { const subs = (await get(env, "subs", [])).filter(s => s.endpoint !== b.endpoint); await put(env, "subs", subs); return json({ ok: true, devices: subs.length }) }
    if (path === "/state" && Array.isArray(b.positions)) {
      const next = { positions: b.positions, prefs: b.prefs || {}, earn: b.earn || {} }, old = await env.ALERTS.get("data");
      if (old !== JSON.stringify(next)) await put(env, "data", next);
      return json({ ok: true });
    }
    if (path === "/test") { await notify(env, [{ title: "ClearStrikes alerts are on", body: "This is a test. Real alerts will look like this." }]); return json({ ok: true, devices: (await get(env, "subs", [])).length }) }
    if (path === "/status") { const subs = await get(env, "subs", []); return json({ devices: subs.map(s => s.device || "device"), finnhub: !!env.FINNHUB, hasData: !!(await env.ALERTS.get("data")) }) }
    return json({ error: "not found" }, 404);
  }
};
