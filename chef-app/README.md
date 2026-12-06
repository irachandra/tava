# Tava

Same chef every week, and a backup when they can't. A San Francisco pilot (Noe Valley, Glen Park, Bernal Heights) that matches households with personal chefs (checked by tasting, food handler card and background check as each is set up) and keeps a second, pre-briefed chef ready to cover.

- **Households** set allergies, diets and cuisines once, see matched chefs with a 0–10 fit score and real openings, book a trial or start a weekly plan with a named backup, approve each week's menu and rate visits.
- **Chefs** publish work and paid standby time, keep a dish list with allergen tags, propose menus (dishes with a household allergen are blocked), log receipts and the safety checklist, and accept cover requests.
- **Operations** vets chefs, watches visits without a chef, assigns cover by hand, resolves issues and tracks fill rate, retention and revenue.

When a chef calls out, the visit goes down the backup ladder automatically: the named backup first, then standby chefs, then any free eligible chef, with offers that expire and move on. Nobody is shown as confirmed until a chef accepts, and the household pays nothing unless a chef is confirmed.

**Docs:** [docs/BACKLOG.md](docs/BACKLOG.md) (next steps, start here) · [docs/PRODUCT.md](docs/PRODUCT.md) · [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md)

## Stack

| Layer | Choice | Why |
|---|---|---|
| UI | Next.js App Router via [vinext](https://github.com/cloudflare/vinext) (Vite) + React 19 | One client app shell; data from the JSON API |
| Server | Cloudflare Workers | Free tier, global, cron triggers built in |
| Data | Postgres (Supabase) through Hyperdrive | Real transactions and row locks; the database itself rejects double bookings |
| Email | Resend over HTTP | Magic-link sign-in and per-minute notification digests |

Rules that matter for correctness live in the database, not only in code:
- **No double booking:** exclusion constraints on `visits` make it impossible for a chef to hold overlapping visits (with a 30-minute travel buffer) or for a household to have two at once, even under concurrent requests.
- **One winner per cover request:** visit rows are locked (`SELECT … FOR UPDATE`) while an offer is accepted, so two chefs accepting at once can't both get the visit.

## Layout

```
app/                 routes: [[...slug]] (the client app), api/[[...path]] (JSON API), layout + styles
components/          App shell, design-system components (ui.tsx), views per role
lib/domain.mjs       pricing, eligibility, scoring, time zones: shared by server and browser
lib/server/          schema.sql, db adapter (postgres.js / PGlite), services, HTTP API, seed, Worker runtime
worker/index.ts      Worker entry: app fetch handler + cron (expire offers, keep plans 4 weeks ahead, email digests)
tests/               node:test suites on real Postgres (PGlite) + e2e browser journeys
bench/               CPU-per-request benchmark
```

Run and deploy: see [DEPLOY.md](DEPLOY.md). Design system: tokens and components come from the Tava design system (Fraunces + Figtree, tomato/fig/saffron/basil).

"Tava" is a working name. To rename: change `BRAND` in `lib/domain.mjs`, regenerate the logo files in `public/brand/` with `scripts/logo.py`, and update `name` and `EMAIL_FROM` in `wrangler.jsonc`.
