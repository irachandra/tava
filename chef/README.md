# Tidy Chef

Recurring personal chefs for San Francisco households, with a guaranteed backup. This is the chef pivot of the Tidy cleaning pilot. It keeps Tidy's operating patterns (integer-cent pricing recomputed on the server, reserved capacity, coverage issues, optimistic versions, an event log and an in-app inbox) and replaces the cleaning domain.

The product document lives in Claude Docs ("Tidy Chef — Product Document"). This README covers running and testing the code.

## Run it

Requires Node 22.13 or newer. There are no npm dependencies; storage uses the built-in `node:sqlite`.

```sh
cd chef
npm start          # http://localhost:8787, seeds fictional data on first run
npm run reset      # wipe data/chef.db and reseed
npm test           # unit, flow, HTTP and regression tests
npm run bench      # matching and call-out latency at 7 / 70 / 700 chefs
npm run start:live # no account picker: sign in by one-time email link (links print to the console until email is wired up)
```

Env: `PORT`, `DB_FILE`, `RESET=1`, `DEMO=0|1` (default 1), `BASE_URL`, `TRUST_PROXY=1`, `SECURE_COOKIE=1`. Existing `data/chef.db` files from the first pilot commit are migrated automatically (schema version 1).

Pick any fictional account on the welcome screen, or create one. The seed includes:

- **Households:** Jordan Park (Noe Valley, peanut and tree nut allergies, weekly plan with a named backup), Aisha Rahman (Glen Park, vegetarian, sesame allergy), Wei Chen (Bernal Heights, a visit a few hours from now), Sam Ortiz (Pacific Heights, waitlisted).
- **Chefs:** seven active and one pending. Marcus Bell and Hana Kim hold paid standby blocks.
- **Ops:** Riley.

## What's in it

| Area | Where |
| --- | --- |
| Shared rules: tiers, pricing, cancellation policy, allergen guard, matching score, SF time zone | `public/domain.mjs` |
| Schema and data access (SQLite) | `server/db.mjs` |
| Business logic: households, playbook, chefs, dishes, availability, matching, trials, plans, scheduler, menus, visit progress, receipts, cancellations, backup ladder, fallback, ratings, posts, issues, ops | `server/services.mjs` |
| HTTP: routes, sessions, same-origin checks, body and rate limits, security headers, static files | `server/app.mjs` |
| Fictional pilot data | `server/seed.mjs` |
| Browser app (household, chef and ops views, feed) | `public/index.html`, `public/app.mjs`, `public/style.css` |

### Rules worth knowing

- **Allergies are checked at every step,** not just at menu time: matching, menu proposal, approval, and every visit transition re-check the household's *current* allergies against the dishes' *current* allergen tags and the cooking chef's training. Changing allergies clears affected menus and moves visits off chefs who aren't trained. A safety block opens an urgent ops issue.
- **Chef self-edits that widen matching** (areas, services, diets, allergy training) wait for ops approval once a chef is active. Narrowing applies immediately and re-checks their visits.
- **Backup ladder:** named backup → paid standby → any eligible chef with open time. Rungs 1–2 are only for visits with the reliability plan. **Nobody is assigned until they accept.** Offers expire after 45 minutes (15 inside 3 hours); inside 6 hours up to 3 chefs are asked at once and the first to accept gets it. Chefs who called out, declined or let an offer expire are never asked again for that visit. Call-outs inside 3 hours page ops; call-outs after the start time go straight to ops and the household. With nobody left: full refund, or "keep looking."
- **Covering chefs** start a fresh menu from their own dishes. The household's price stays the same; the difference in the chef's rate is recorded per visit as platform-absorbed.
- **Plans** lock the chef's rate and headcount. Each visit gets a backup who is actually free that day. A week the main chef can't do counts against their reliability, and two such weeks alert the household and ops.
- **Cancellation (hypothesis):** free at 48h+, half labor 24–48h, full labor under 24h. Always free if no chef is confirmed, or if the chef changed less than 48h before.
- **Groceries:** receipts while shopping/cooking and for 48h after completion. Spending above deposit × 1.2 isn't billed until the household approves it.
- **Matching** weights dishes cooked on real visits over declared ones, shrinks ratings and call-out rates toward a prior for small samples, rewards households that rebooked 3+ times, and fits the household's chosen days and time window. The roster is cached in memory and invalidated by SQLite triggers.
- All prices, the 15% fee and the $20 reliability plan are pilot hypotheses.

## Not built (deployment and launch work)

- **Email delivery:** sign-in links and notifications are generated but printed to the console; plug a provider into `createApp({mailer})`.
- **Payments:** Stripe deposits, payouts, refunds and grocery true-up charges. Amounts are calculated but nothing is charged.
- **Messaging and photos:** email, SMS and push delivery (the in-app inbox works), plus photo uploads (posts are text and dish tiles).
- **Hosting:** the move to managed hosting, a hosted scheduler and backups. The SQL is plain SQLite, so it can move to Cloudflare D1 or Postgres.
- **Legal:** California AB5 classification review, insurance, food safety and allergy liability terms.
