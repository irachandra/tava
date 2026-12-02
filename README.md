# Tidy — Cleaning, coordinated

A private cleaning marketplace pilot for households, rental hosts, independent cleaners, and companies. Supports San Francisco and Arlington/Alexandria in Northern Virginia. No real dispatch, payments, or external messages.

This branch also contains **Tidy Chef** in [`chef/`](chef/README.md), the personal chef pivot. It is self-contained and runs with `cd chef && npm start`.

Start with the [product vision and direction](PRODUCT.md) for target users, agreed decisions, reference apps, business assumptions, and launch priorities. The [operations runbook](OPERATIONS.md) covers support ownership, delivery configuration, rehearsals, monitoring, and recovery. This README covers the implementation and development workflow.

## Architecture

- Browser UI modules in `public/`: discovery, booking, properties, visits, and provider operations. `app.js` coordinates navigation and events; `ui.mjs` centralizes safe rendering and dialogs.
- TypeScript API on the Vinext/Cloudflare Workers starter. The route dispatches to focused modules in `lib/tidy/` for discovery, availability, reservations, visits, properties, workspaces, and database access.
- D1 stores account-owned records. R2 stores protected completion photos. Sites supplies identity; every protected API operation independently checks ownership.
- Quote and scheduling rules are shared in `public/domain.mjs` and `public/rules.mjs`. Prices use integer cents and are recalculated on the server.
- PWA home-screen manifest and generic offline page. Private records, API responses, photos, and authentication are never cached by the service worker.
- Transactional event triggers create recipient-owned inbox records and a durable email outbox. Processing uses database leases, idempotency keys, bounded batches, retries, and provider delivery reconciliation. Email is disabled until explicitly configured and opted in.
- Worker request activity opportunistically processes due notifications. A `scheduled` handler supports unattended processing; a hosted Cron Trigger still needs activation and verification. A database heartbeat reports processor status without claiming that a scheduler exists.

## Customer experience

- Search by service-area ZIP, cleaning service, property size, date, and frequency. ZIP chooses an area; addresses are not geocoded or verified.
- Results show total per-visit prices including the 10% Tidy fee, eligible arrivals, next available dates, and total-price/type/favorite filters. Sample profiles are separated and never given invented availability.
- Application-level discovery and availability support guests. The hosted Site remains owner-private, so Sites still requires authentication at its boundary. Hosting access was not widened.
- One-time reservations or four actual weekly/biweekly visits. All four dates are checked before review and again at confirmation. Database constraints make the series atomic. Company assignments prefer continuity and can use another eligible cleaner at the same arrival.
- Included work, exclusions, assignment policy, and unconfirmed supply/verification information are explicit. No insurance or service guarantee is claimed.
- Add-ons add reserved time without charging their labor twice. The price remains visible through scheduling/review. A changed server quote requires review. Going back preserves an arrival if still available.
- Unsaved booking drafts stay in memory until refresh. Personal details are not written to browser storage. Only non-personal search preferences are stored.
- Private saved homes/rentals reuse address, size, guest windows, and instructions. Editing/removing a property does not rewrite existing visits.
- Customer visit details have rescheduling, per-visit cancellation, issue reporting, assignment/status updates, completion checklists/photos, activity, and rebooking. They hide provider dispatch controls even when a demo account owns both sides.

## Provider experience

- New profiles start as drafts. Add cleaner records and future availability before listing. Independent profiles support one cleaner; company profiles support teams.
- Cleaner records are scheduling data, not worker logins or invitations. The provider owner manages assignments.
- Publish individual availability blocks, seven consecutive days, or the same weekday for eight weeks. One block reserves one cleaner for one clean; remaining time is a conservative buffer.
- Provider home emphasizes today's jobs, open issues, and arrival/progress warnings derived from property-local scheduled times. Warnings request review, not a claim that someone failed to attend.
- Schedule weeks follow the selected date. Visit counts include completed visits consistently. Workspace tabs have linked panels and keyboard navigation.
- Call-outs block original availability and create a coverage issue. Eligibility explanations use same-arrival availability and booked duration. Travel distance and skills are not evaluated.
- Assignment or cancellation resolves coverage issues. Separate service complaints remain visible until explicitly resolved, including after a visit is cancelled.
- The support queue has ownership, priorities, review/resolution/reopening, version checks, and customer-visible history. Schedule-review warnings prompt investigation rather than declaring a missed visit.
- One primary next status action per visit. Checklist changes save automatically, and completion atomically saves/validates the full checklist. Completion retires that availability block.
- Authored activity groups repeated checklist/photo events while retaining individual timestamps on expansion.
- Completion photos: JPEG/PNG/WebP, 5 MB each, up to ten per visit, visible only to the customer and provider owner.

## Run locally

Use Node >=22.13.0; the bundled desktop Node 24 runtime is compatible. Install dependencies with the Sites helper when needed, then build with its build helper or `npm run build` for standalone development.

Apply only pending migrations in `drizzle/` in order using the starter's local D1 command and `.wrangler/state`. Do not replay applied migrations. `0003_pilot_operations.sql` adds support ownership/history, notifications, diagnostics, limits, and transactional notification triggers; `0004_worker_health.sql` adds processor leases/heartbeat. For older manually migrated local databases, verify the existing schema before reconciling an empty migration journal. Local and hosted databases are separate; Sites applies hosted migrations on publication.

Run `npm run dev`. Portable loopback sign-in is `/signin-with-chatgpt?return_to=/index.html`; its simulated user is not present in production. Hosted identity is provided by Sites.

## Verification

- `node --test tests/booking.test.mjs tests/flow.test.mjs`: 14 domain/SQLite tests covering quotes, addon time, guest windows, authorization policies, races, recurring rollback/fallback, role actions, postal areas, and timezone warnings.
- `node --test tests/api.test.mjs`: 8 HTTP integration tests against the running loopback server. Creates disposable staff and bookings, then deactivates staff and closes test reservations. Covers guest discovery, protected account data/photos, cross-origin rejection, racing bookings, idempotency, atomic completion, separate service/coverage issues, complete recurring-plan checks, properties, and original-price rescheduling. Requires an existing local demo company.
- `npx tsc --noEmit`, JavaScript syntax checks, production build, and desktop/mobile browser checks.
- `npm run check` also runs the dead-code audit and rejects unused TypeScript locals/parameters. `npm run audit` checks source reachability, unused application exports/imports, unused direct dependencies, missing asset references, and unreferenced public assets. `npm run lint` checks unused JavaScript bindings.
- `npm test` includes the original domain tests plus streamed-body limits, notification fanout/retries/leases/reminders/transport contracts, production support handlers, concurrent help/photo limits, processor recovery, and account-scoped diagnostics.
- `npm run test:rehearsal` creates isolated local D1/R2 storage and separate provider/customer/stranger accounts, runs ten HTTP scenarios, then stops the worker, restores a snapshot, and verifies records and protected photo bytes. Live email is forced off; temporary state is removed after shutdown. It does not depend on or overwrite the local demo workspace.

## Diagnostics and delivery setup

Each API response has a request reference. Server failures produce structured logs and account-scoped diagnostic records without request bodies, addresses, instructions, or raw backend error messages. JSON and multipart reads are bounded by bytes; authenticated changes have durable per-account limits and `Retry-After` responses. Provider settings expose current storage health and recent account failures.

The notification inbox separates in-app updates from external delivery. Resend email requires `TIDY_NOTIFICATIONS_ENABLED=true`, `RESEND_API_KEY`, `TIDY_EMAIL_FROM`, and `TIDY_APP_URL`, plus individual opt-in. API keys belong in managed secrets, never source. A provider-accepted email is not labelled delivered until its delivery status is confirmed. Follow [OPERATIONS.md](OPERATIONS.md) to connect and rehearse the service, activate unattended processing, and verify hosted recovery access.

## Repository housekeeping

The unused component library, Tailwind layer, connector scaffolding, example endpoints, and obsolete deployment screenshots/archives have been removed. The remaining cross-platform install/build helpers are required Sites tooling; framework entry files, type declarations, icons, offline fallback, and migrations have explicit consumers. Applied migrations and local database records are preserved. Generated build output, compiler caches, dependencies, and local runtime files stay ignored; a deployment archive is temporary and removed after successful publication.

## Pilot boundaries

Stripe checkout/payouts/refunds, SMS, external calendar delivery, AI, voice, provider verification, public consumer identity, worker accounts, multi-manager roles, routing, skills, taxes, and payroll are not implemented. The email adapter and delivery queue are implemented but remain disabled pending service configuration and real delivery checks. Unattended scheduler activation, external incident alerting, and production D1/R2 recovery verification remain deployment prerequisites. A recorded issue is an in-app provider review, not a message to an external support team.

Plans stop after four reservations; they are not indefinite subscriptions. Prices and durations are pilot estimates for the selected scope. Status actions can be exercised in advance for demonstrations. Use fictional addresses and instructions; do not enter access codes. Profile photos and sample reviews are illustrative. Fonts use Google Fonts and interiors/portraits use Unsplash.
