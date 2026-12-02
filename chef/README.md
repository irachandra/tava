# Tidy Chef

Recurring personal chefs for San Francisco households, with a guaranteed backup. This is the chef pivot of the Tidy cleaning pilot. It keeps Tidy's operating patterns (integer-cent pricing recomputed on the server, reserved capacity, coverage issues, optimistic versions, an event log and an in-app inbox) and replaces the cleaning domain.

The product document lives in Claude Docs ("Tidy Chef — Product Document"). This README covers running and testing the code.

## Run it

Requires Node 22.13 or newer. There are no npm dependencies; storage uses the built-in `node:sqlite`.

```sh
cd chef
npm start          # http://localhost:8787, seeds fictional data on first run
npm run reset      # wipe data/chef.db and reseed
npm test           # 26 unit, flow and HTTP tests
```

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

- **Allergies are a hard filter twice:** chefs must be trained for every household allergen to match, and a menu dish containing one is refused (HTTP 422).
- **Bookings** start at least 24 hours ahead. A plan's first four visits are checked together and saved atomically; the scheduler keeps four ahead.
- **Backup ladder** (on call-out, or when the scheduler finds no primary capacity): named backup → paid standby chef → any eligible chef with open time → household chooses groceries + prepped kit (labor refunded) or a full refund. Rungs 1–3 keep the household's price.
- **Menus** need approval. Within 24 hours of a visit without approval, the chef may cook from playbook favorites.
- **Cancellation policy (hypothesis):** free at 48 hours or more, half of labor from 24 to 48 hours, full labor under 24 hours. Groceries are refunded unless already bought.
- **Completion** needs the full checklist and, when the chef shops, at least one receipt. The grocery deposit is trued up to receipts.
- **Verified posts** are created only when a household rates a visit and consents to share.
- All prices, the 15% fee and the $20 reliability plan are pilot hypotheses.

## Not built (deployment and launch work)

- **Production identity:** real auth and email verification. Pilot sign-in is a fictional account picker.
- **Payments:** Stripe deposits, payouts, refunds and grocery true-up charges. Amounts are calculated but nothing is charged.
- **Messaging and photos:** email, SMS and push delivery (the in-app inbox works), plus photo uploads (posts are text and dish tiles).
- **Hosting:** the move to managed hosting, a hosted scheduler and backups. The SQL is plain SQLite, so it can move to Cloudflare D1 or Postgres.
- **Legal:** California AB5 classification review, insurance, food safety and allergy liability terms.
