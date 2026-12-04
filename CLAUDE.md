This is ClearStrikes, my options trading app. The app is app.html (served at /app), with demo.html as the demo copy (/demo). index.html is the bilingual EN/FR landing page at /, not the app.
Always bump the APP_VERSION number before pushing, so my devices update themselves.
Keep demo.html in sync with app.html when features change.
Never put my Finnhub key or sync passcode in any file, since this repository is public.
Ask me before pushing to GitHub.

---

# Handoff summary (as of 2026-12-04)

Written so a new Claude Code session (for example on Jeff's Mac, in ~/Documents/claude/ClearStrikes) can pick up where the earlier work left off. The rules above always win.

## What was built

1. **Rebrand JMONEY to ClearStrikes** (PR #1, merged 2026-12-03, APP_VERSION 2026-12-03.1).
   - App and demo renamed to ClearStrikes. Brand logos are in `brand/` (light, dark, icon as SVG + PNG), PWA icons in `icons/`, app icon `clearstrikes-icon.png`.
   - Old internal names kept on purpose so Jeff's data and alerts keep working: localStorage key `jeffOptionsLadder.v1` (holds the settings on each device) and the worker URLs `jmoney-sync` / `jmoney-alerts` on jfmori.workers.dev. Don't rename these without a migration plan.
4. **JMONEY cleanup** (PRs #4 and #6, merged 2026-12-04, APP_VERSION 2026-12-04.3).
   - `JMONEY_Investment.html` (an early standalone copy) and `JMONEY-User-Guide.pdf` were removed from the repo and the site.
   - Renamed: `jmoney-alerts-worker.js` to `alerts-worker.js`, demo storage `jmoneyDemo.v2` to `clearstrikesDemo.v1` (demo settings reset once), sessionStorage `jmoneyTriedVersion` to `clearstrikesTriedVersion`, notification tag to `clearstrikes`.
   - Only `main` is left on GitHub; merged branches were deleted. The repo was renamed from `jmoney` to `clearstrikes` on 2026-12-04.
2. **clearstrikes.com setup** (PR #2, merged 2026-12-04).
   - `/` = `index.html`, bilingual EN/FR landing page (forwards to the app when opened as a home-screen app or with `?v=`). `/app` = `app.html`, the real app. `/demo` = `demo.html`, the demo copy with sample data. Screenshots for the landing page are in `site/`.
   - Served by Cloudflare Workers static assets (`wrangler.jsonc`, project name `clearstrikes`, `.assetsignore` keeps non-site files out). Cloudflare Workers Builds is connected to this repo and deploys on every push to `main`.
   - GitHub Pages now serves a second copy at jfmori2-web.github.io/clearstrikes/ (the old /jmoney/ address stopped working with the repo rename). Do NOT set a custom domain in GitHub Pages: it would fight Cloudflare.
   - New domain = empty browser storage. On a new device, type the sync passcode and Finnhub key in Settings (the old "moving code" was removed on 2026-12-04 once everything moved to clearstrikes.com). Face ID passkey and push alerts must be set up again on each device.
3. **Display toggles in presentation order** (PR #3, merged 2026-12-04, APP_VERSION 2026-12-04.1).
   - Demo order, 1 to 7 OFF by default: 2%/5% bands, call strikes, put strikes, spreads, side tints, 5% steps, break-even lines.
   - 8 to 14 ON by default: legend, earnings badge, label bubble, coverage pill, status pills, open credit badge, roll history.
   - Demo resets saved Display choices once per device to these defaults. The app uses the same order for its 10 switches and the same defaults on new devices, but keeps saved choices.
   - #12 "status pills" was a guess: Jeff's list had "earnings" twice. Confirm with Jeff.

5. **AI helper through the site Worker** (APP_VERSION 2026-12-04.12, per-card takes in .13).
   - The `clearstrikes` Worker now has code: `worker/index.js` (set as `main` in `wrangler.jsonc`, kept out of the public site by `.assetsignore`). It serves the static site as before, plus `POST /api/ai`.
   - `/api/ai` checks a rate limit (binding `AI_LIMIT`, 5 per minute per visitor), then the `X-Pass` header against the secret `AI_PASS` (same value as the sync passcode), then calls Claude (`claude-opus-5-5`, low effort) with the secret `ANTHROPIC_API_KEY`. The prompts live in the Worker; only modes `plans` (one short take per strategy, as JSON via structured outputs) and `explain` are accepted.
   - Both secrets are set by Jeff in the Cloudflare dashboard: Workers & Pages → clearstrikes → Settings → **Runtime** variables and secrets (Production), "Secret" box ticked. Not the Builds variables lower down: the running Worker can't see those. Never put the key in a file or in the browser; the app never calls api.anthropic.com directly.
   - App: "Ask Claude" button on the Strategies bar writes Claude's short take into each card's Plan line (labelled "Claude's take · date", saved and synced in fields `planBy`, `planDate`; it replaces the old plan for good, no undo; editing the plan makes it the user's again). Claude is called only when Ask Claude or Explain is tapped, never on load. and "Explain" on each strategy card, shown only when the device has the sync passcode. Disclaimer in Settings and under every answer. The demo has the buttons too: it sends `demo: true` and no passcode; the Worker accepts that only from the clearstrikes.com origin, with a smaller size cap and one shared limit for all demo visitors (`DEMO_LIMIT`, 3 per minute). The Anthropic Console monthly spend limit is the final cap.

## Decisions

- **Name and company:** ClearStrikes (the company name too, replacing "JMoney Investment"). Slogan: "See your strikes in a flash".
- **Brand:** DM Sans ExtraBold, a lightning bolt replaces the S. Light theme navy #0F1B2D + orange #E8772E; dark theme white + gold #E8B931. Current logos are placeholders until a designer makes final ones.
- **Repo is named `clearstrikes`** (renamed from `jmoney` on 2026-12-04; GitHub redirects the old repo URL). The local git remote is `https://github.com/jfmori2-web/clearstrikes.git`. Devices that used the old github.io/jmoney/ address need clearstrikes.com instead: re-add the home-screen app and turn alerts on again there.
- **French is required** (Quebec): the website and any pitch materials need an FR version.
- **Goal:** pitch ClearStrikes to National Bank first, then Wealthsimple, for a consulting/design role. Pitch doc (EN/FR): https://claude.ai/artifact/K9tLD3RihgRUaQcf7oUKZA
- **Domain:** clearstrikes.com, registered at Cloudflare.

## How pushing to GitHub works

1. Before working locally, run `git pull` so you have the latest `main`.
2. Make the change. If it touches app features, update both `app.html` and `demo.html`, and bump `APP_VERSION` in both (format `YYYY-MM-DD.N`, e.g. `2026-12-04.2`). Devices compare this number with the copy on GitHub and reload when it changes.
3. Ask Jeff before pushing.
4. Commit, then either push straight to `origin main`, or push a branch and open a pull request and merge it.
5. A push to `main` deploys automatically: Cloudflare Workers Builds updates clearstrikes.com, and GitHub Pages updates the github.io copy. Check that both checks go green.
6. Never commit the Finnhub key or sync passcode.

## What's left to do

- **Rotate the Finnhub key.** An old key is still in the public git history (it was removed from `JMONEY_Investment.html` later, but history keeps it). Make a new key at Finnhub and enter it in the app's Settings, never in a file.
- **Cloudflare check:** it failed once on the PR #3 branch but passed after the merge to `main`. Keep an eye on it; if it fails again, read the build log in the Cloudflare dashboard.
- **Confirm #12** (status pills) with Jeff.
- **Check sync on the new domain:** it's unverified whether the `jmoney-sync` worker accepts requests from the clearstrikes.com origin (the alerts worker allows any origin).
- Redeploy the alerts worker (`alerts-worker.js`) so its notification text says ClearStrikes. Make a new ClearStrikes user guide if one is wanted (the JMONEY one was removed).
- Update the pitch doc (new name, clearstrikes.com demo link).
- Trademark: find an agent for CIPO (Canada) and USPTO (US) filings.
- Show it to National Bank.
- Later: consider turning GitHub Pages off once nothing uses the github.io copy.
