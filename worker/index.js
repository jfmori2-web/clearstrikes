// ClearStrikes site Worker: serves the static site, plus one private endpoint, POST /api/ai,
// that asks Claude about positions. The Anthropic key lives only in Cloudflare as the secret ANTHROPIC_API_KEY;
// it is never in this repo or in the browser.
// Protection: at most 5 requests a minute per visitor (AI_LIMIT), then the X-Pass header must match the
// secret AI_PASS (the same passcode the app already uses for sync). Both checks run before Claude is called.

const PROMPTS = {
  // the whole portfolio: a short recommendation
  portfolio: `You review an options trader's open positions for a small panel in their tracking app.
Write at most about 200 words, in plain English, as a short list: one line per position or strategy that deserves attention, then one closing line on the portfolio as a whole.
For each line, say where it stands (distance from the sold strike, days left, earnings before expiry) and which of hold, roll or close looks most sensible and why, in one sentence.
Use only the numbers given; if something needed is missing, say so. Don't predict prices. No headings, no bold, no tables.
This is general information for the trader to weigh, not personal financial advice.`,
  // one strategy card: explain, don't recommend
  explain: `You explain an options position to the trader who holds it, in plain English, for a small card in their tracking app.
Write about 120 to 170 words, as two short paragraphs and then a short list:
1. Where the position stands: how far the stock is from the sold strikes, the days left, the break-even, and what is already banked versus still open.
2. What would have to happen for it to go well or badly before expiry, including earnings if they fall before expiry.
3. The usual choices, as 3 short bullet lines starting with "Hold:", "Roll:" and "Close:", each saying what that choice would mean for this position (its trade-off), not whether to do it.
You explain; you do not recommend or pick one choice. Use only the numbers given; if something needed is missing, say so in one line. Don't predict prices. No headings, no bold, no tables.`,
};
const MAX_INPUT = 12000; // characters of position summary; far more than a real portfolio needs

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

async function samePass(given, want) {
  if (!given || !want) return false;
  const enc = new TextEncoder(), a = enc.encode(given), b = enc.encode(want);
  if (a.byteLength !== b.byteLength) return false;
  return crypto.subtle.timingSafeEqual(a, b);
}

async function handleAI(request, env) {
  if (request.method !== "POST") return json({ error: "Use POST." }, 405);

  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  if (env.AI_LIMIT) {
    const { success } = await env.AI_LIMIT.limit({ key: ip });
    if (!success) return json({ error: "Too many requests. Wait a minute and try again." }, 429);
  }
  if (!(await samePass(request.headers.get("x-pass"), env.AI_PASS))) return json({ error: "Passcode missing or wrong." }, 401);
  if (!env.ANTHROPIC_API_KEY) return json({ error: "The AI key isn't set up in Cloudflare yet." }, 503);

  let body;
  try { body = await request.json(); } catch { return json({ error: "Bad request." }, 400); }
  const mode = body && PROMPTS[body.mode] ? body.mode : null;
  const summary = body && typeof body.summary === "string" ? body.summary.trim() : "";
  if (!mode || !summary) return json({ error: "Bad request." }, 400);
  if (summary.length > MAX_INPUT) return json({ error: "Too much data in one request." }, 413);

  let r, j;
  try {
    r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": env.ANTHROPIC_API_KEY,
        "anthropic-version": "2026-10-21",
        "anthropic-beta": "server-side-fallback-2026-07-01",
      },
      body: JSON.stringify({
        model: "claude-opus-5-5",
        max_tokens: 2000,
        output_config: { effort: "low" },
        fallbacks: "default",
        system: PROMPTS[mode],
        messages: [{ role: "user", content: (mode === "portfolio" ? "My open positions:\n\n" : "Explain this position:\n\n") + summary }],
      }),
    });
    j = await r.json().catch(() => null);
  } catch {
    return json({ error: "Couldn't reach Claude. Try again." }, 502);
  }
  if (!r.ok) {
    // keep Anthropic's details in the Worker log, not in the answer
    console.log("anthropic error", r.status, j && j.error && j.error.type);
    return json({ error: r.status === 429 ? "Claude is busy right now. Try again in a minute." : `Claude returned an error (${r.status}).` }, 502);
  }
  if (j.stop_reason === "refusal") return json({ error: "Claude declined to answer this one." });
  const text = (j.content || []).filter((b) => b.type === "text").map((b) => b.text).join("").trim();
  if (!text) return json({ error: "No answer came back. Try again." }, 502);
  return json({ text: text + (j.stop_reason === "max_tokens" ? " …" : "") });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/ai") return handleAI(request, env);
    return env.ASSETS.fetch(request); // everything else: the static site, as before
  },
};
