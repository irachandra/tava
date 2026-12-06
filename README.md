# Tidy — Household operations

A private, operator-first pilot for businesses coordinating existing household clients and helpers across cleaning, in-home meal preparation, laundry and household resets. Tidy is a working name.

This repository also contains **Tava** (personal chefs; working name) in [`chef-app/`](chef-app/README.md): recurring personal chefs with a pre-briefed backup, for San Francisco. It is a separate app (Next.js on Cloudflare Workers, Postgres via Hyperdrive) with its own `package.json`; see [`chef-app/DEPLOY.md`](chef-app/DEPLOY.md) to run it locally or deploy it on free tiers. Tava's product, design system and backlog are in [`chef-app/docs/`](chef-app/docs/BACKLOG.md).

[PRODUCT.md](PRODUCT.md) describes the buyer, pivot, workflows and business hypotheses. [OPERATIONS.md](OPERATIONS.md) covers delivery, support and recovery.

## Request-to-reservation workflow

Operations is the default view. Create a private workspace or fictional demo, declare helper capabilities and publish availability, then open **Requests**:

1. Record a contact, address, service, first date, time budget, one/four-visit frequency, ordered tasks and instructions.
2. Review eligible helpers and all dates. Capability and capacity are checked; travel and suitability remain operator reviews.
3. Record household agreement, then reserve. Estimates/capacity are rechecked and the whole plan commits or none does.
4. Manage visits in Today/Schedule: assignments, call-outs, status, checklist, protected photos, activity and service complaints.

Open requests support edits/closure with optimistic versions. Scheduling is idempotent. A scheduled request records conversion; the visit owns subsequent cancellation/rescheduling/completion.

Managed contacts are **not customer accounts**. Matching email does not confer access. Internal bookings use `managed:<request-id>` customer IDs. No invitation, household confirmation, payment or dispatch is sent. Operators receive in-app activity; managed contacts are not opted into delivery.

Managed estimates are hourly rate × reserved hours, with zero platform booking fee, no recurring discount and no cleaning add-ons. Software subscription/usage billing is unimplemented. The legacy optional customer-booking flow retains its 10% pilot fee and cleaning estimates. Household timed services use reserved time; detailed mixed-task planning belongs in the operator flow.

## Integrity and retained functionality

- Helper capabilities are operator declarations, not verified credentials. Migration gives existing helpers cleaning capabilities only; it does not silently certify cooks. The demo explicitly gives fictional helpers all services.
- Shared eligibility applies to availability, every recurring date and replacements. SQLite guards reject incompatible assignments and removal of capabilities needed by active visits, including races.
- Managed requests require 1–12 unique bounded tasks, valid contact/email/service/date/frequency and 60–480 minutes in 30-minute increments. Tasks become the checklist; instructions and approval are snapshotted.
- Completion requires every checklist item. Partial task disposition is future work. One capacity block accepts one visit, retaining unused time as a buffer.
- Existing customer booking, saved properties, favorites, rescheduling/cancellation, recurrence, visit history and protected photos are preserved.
- Coverage and service complaints remain separate. Support ownership, priorities, history, notification inbox/outbox, abuse limits, diagnostics and local recovery rehearsal remain available.

## Architecture

- HTML/CSS/JavaScript modules in `public/`; `app.js` coordinates events/views. `requests-ui.mjs` implements intake/review/approval, `household.mjs` shares validation.
- TypeScript API on Vinext/Cloudflare Workers. `lib/tidy/requests.ts` owns request transitions and atomic conversion into the existing booking/visit infrastructure.
- D1 stores account/workspace-owned records. R2 holds protected photos. Sites supplies identity; server handlers independently check ownership. Request operations require the owning workspace.
- Shared `domain.mjs`/`rules.mjs` provide prices, recurrence and time/capability eligibility. Database triggers provide final capacity/capability guards.
- Transactional inbox/outbox, bounded retries, leases and delivery reconciliation remain disabled for live email until configured and opted in.
- PWA offline mode caches only a generic fallback. Private records, APIs, photos and authentication are never cached.

## Local development and migration

Use Node >=22.13.0; Node 24 is recommended. Install locked dependencies with `npm ci` and run `npm run dev`. Portable sign-in is `/signin-with-chatgpt?return_to=/index.html`; simulated users do not exist in production.

Apply only pending migrations in `drizzle/` in order to local `.wrangler/state`. `0005_household_operations.sql` adds `service_requests`, helper `services` and assignment/capability triggers. Drizzle metadata is included; the custom integrity triggers intentionally extend generated SQL. Do not replay applied migrations or overwrite existing state.

Local and hosted databases are separate. The hosted Site remains owner-private; this change does not publish or migrate it.

## Checks

- `npm test`: domain, SQLite integrity, request/capability validation, request limits, notification contracts, support handlers, worker recovery and diagnostics.
- `npm run check`: JavaScript syntax, TypeScript and source/dependency/asset audit.
- `npm run lint`: JavaScript unused-binding checks.
- `npm run build`: production bundle.
- `npm run test:rehearsal`: isolated local D1/R2 and separate provider/customer/stranger accounts. Tests booking races, recurrence, support, photos, notifications, request ownership/edits/approval, stale estimates, skill-aware capacity, replay and replacement. Restores local storage into a new directory and verifies records/photo protection. Live delivery is forced off; temporary state is cleaned after worker shutdown.
- `npm run test:api`: optional integration suite for an existing disposable local demo; prefer the isolated rehearsal for this pivot.

## Honest pilot boundaries

No AI/voice/SMS, live dispatch, worker logins, multi-manager roles, managed-contact invitations, background checks, verified skills, travel/routes, external calendar integration, payment collection/refunds/payouts or ongoing recurring billing. The reviewer is deterministic, and operator approval is an attestation rather than a customer signature/message. Plans stop after four visits.

Email queue/adapter code exists but remains off pending configuration, opt-in and real-recipient tests. Scheduler activation, external alerting and hosted D1/R2 recovery verification remain deployment work. See [OPERATIONS.md](OPERATIONS.md).

Use fictional details and no entry codes. Photos and sample profiles are illustrative. Do not promise screening, insurance, food-handling certification, arrival verification, automatic replacement or customer satisfaction based on this pilot. Passing software tests does not establish service demand or operational readiness.
