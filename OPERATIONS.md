# Tidy household operations pilot and recovery

Updated October 21, 2026. Read alongside [the product roadmap](PRODUCT.md) and [the technical README](README.md). This is a working runbook for a small invited pilot, with separate customer and provider accounts. It does not certify real-world dispatch, paid bookings, or production disaster recovery.

## Household operations pivot

The operator workspace is now the primary entry point. Existing customer self-booking remains secondary. Apply pending migration `0005_household_operations.sql` before running this revision: it adds private service requests, helper service capabilities and database assignment/capability guards. Back up first; never replay applied migrations. Hosted migration/publication is separate from local checks.

For managed requests, the operator records an existing household's contact, scope, time budget and ordered tasks, reviews eligible helpers on every date, confirms household agreement outside the app and records that approval before reserving. This confirmation is an operator attestation, not a sent notification or household signature. Managed contacts have no account; matching an email does not grant booking/photo access or opt the contact into delivery. Use an agreed external channel during any staffed experiment and keep the visit record accurate.

Declared capabilities are not verified skills or background checks. Review travel, household suitability, supplies, service-specific instructions and appropriate screening before real visits. Meal preparation needs its own capability and agreed menu/ingredient/dietary arrangements; a household-reset capability is insufficient. Legacy helpers migrate with cleaning capabilities only. Demo helpers are fictional and explicitly enabled for all services.

Managed reservations use the operator's rate times reserved hours, with no marketplace fee. No payment is collected. A scheduled request records conversion into visits; manage cancellations and rescheduling on those visits. Four-visit plans expire and one capacity block accepts one visit. Completion requires every checklist item; resolve unfinished work rather than marking it falsely complete. The partial-completion workflow is not implemented.

No AI, voice/SMS outreach, live dispatch, worker logins or multi-manager access is activated by this pivot. Continue to operate the request review and follow-up explicitly. The isolated rehearsal now also checks managed-request ownership, approval, capabilities, all-date capacity, idempotency and managed-contact isolation.

## Responsibilities before accepting real visits

Name a pilot operator and a backup contact. Record their availability, the way participants can reach them when the website is unavailable, and the response time promised to participants. Each provider owner manages their household-service team and issues. Helper records are not separate worker accounts. A visible issue owner is responsible for follow-up; a software status does not assign a real person to a shift.

Before each service day, the operator checks upcoming bookings, arrival windows, provider confirmation, unresolved coverage and service issues, and notification failures. A date-based schedule warning is a request to verify a visit; it is not proof that a cleaner missed it. Do not mark a real clean completed solely to clear a warning.

For a call-out, open the visit, record the reason, inspect eligible replacement capacity, and assign a replacement. Confirm the arrangement through the agreed participant contact channel. Reassignment resolves the coverage incident; a separate customer complaint remains open until explicitly reviewed and resolved.

For a complaint, the provider owner takes ownership, starts review, sets a useful priority, and records customer-visible updates. Resolution requires a specific explanation. Reopen when follow-up is still needed. Stale issue versions are rejected rather than overwriting another update. Do not place passwords, entry codes, payment details, or confidential staff information in issue updates or completion photos.

## Notifications: current behavior and connection steps

The in-app inbox is persisted and recipient scoped. Booking confirmations, changes, call-outs, assignments, completions, and support updates produce records through database triggers. Reading a notification does not clear the other participant's copy. Reminders are derived from confirmed visits and the property's market time zone.

External email is disabled by default. The inbox displays that state, and enabling an unavailable channel returns a clear error. No SMS service or verified-phone onboarding is connected. The automated rehearsal sends no live messages.

To enable the implemented email adapter, the operator must:

1. Create a Resend account, verify the sending domain, and configure a sender.
2. Set managed deployment secrets/configuration: `RESEND_API_KEY`, `TIDY_EMAIL_FROM`, `TIDY_APP_URL` (the actual HTTPS app origin), and `TIDY_NOTIFICATIONS_ENABLED=true`. The API key needs permission to send and retrieve emails. Never commit secrets or put them in browser code.
3. Have each participant opt in from their inbox preferences. Delivery uses the authenticated account email, not an arbitrary booking-form address.
4. Provision and verify a recurring hosted invocation of the notification maintenance handler. Source includes a scheduled Worker handler, plus a fallback tick after successful API requests. A database lease coordinates processing and limits duplicate work; a worker heartbeat records its latest outcome. Request-triggered work depends on app traffic and cannot guarantee reminders while nobody is using the app. A handler in source is not evidence that the hosting scheduler is configured. The signed-in inbox can also process its own queue.
5. Send to operator-owned test accounts first. Verify acceptance, actual delivery, suppression/bounce handling, and a failed delivery that recovers after a temporary provider failure. Check actual recipient inboxes.

Sending uses a stable idempotency key, a two-minute claim lease, and up to six attempts with increasing delays. Retries stop after the safe sending window. Provider acceptance and confirmed delivery are distinct states; polling retrieves provider status. Disabling email does not silently release old messages when email is later enabled. Eligible retries require an explicit action. See the adapter and policy tests for exact bounds. [Resend send API](https://resend.com/docs/api-reference/emails/send-email), [retrieve API](https://resend.com/docs/api-reference/emails/retrieve-email).

For an overdue reminder or failed notification, first inspect the visit's current state, channel configuration, opt-in, attempts, and next attempt time. Resolve configuration or recipient problems before retrying. Do not repeatedly resend an accepted email just because it has not yet been reported delivered. Handle urgent schedule changes through the agreed contact channel while retaining the in-app record.

## Monitoring and abuse protection

The operations panel checks database and photo-storage availability and shows the current account's recent backend failures with a request reference. Stored failure records contain route labels, method, category, status, and time rather than request bodies, addresses, or photo contents. This is an application diagnostic history, not a substitute for hosted Worker logs, uptime monitoring, or an operator notification channel. Failures before application startup or during database failure may appear only in host logs.

Authenticated write limits currently allow 120 general changes per minute, 30 booking submissions per minute, five issue submissions per ten minutes, and twelve photo submissions per ten minutes. Booking limits are per account. Rejected requests return `429` and `Retry-After`; the UI should wait rather than immediately loop. Search and availability do not consume those write limits. Public discovery still needs hosting-level abuse controls for a broad public launch.

The server rejects cross-origin mutations, spoofed client identity headers in local development, malformed UTF-8/JSON, excessive JSON bodies, unsupported photos, and unauthorized account records. These controls reduce common abuse; they do not establish comprehensive penetration-test coverage.

When diagnosing an incident, capture the request reference, UTC time, affected visit identifiers, and observed result. Check the committed booking state before retrying an uncertain write. Booking request keys make a repeated original request safe; a fresh request key represents a new reservation attempt. Preserve evidence without copying customer data into public logs or GitHub issues.

## Automated rehearsal and local recovery

Run `npm run test:rehearsal` with the supported Node version. It needs permission for local loopback HTTP and the Cloudflare local runtime. It starts an additional random-port server without interrupting the normal preview on port 5173.

The runner creates its own `.wrangler/rehearsal/run-*` directory, applies every migration, and signs in distinct fictional provider, customer, and stranger accounts. Its guarded configuration disables external delivery and excludes local secret files from Worker bindings, even if live credentials are added later. The HTTP suite asserts that the email channel is disabled. Local persona sign-in exists only in loopback development middleware; hosted identity continues to come from Sites. The default local Seedy sign-in remains available.

The HTTP suite checks:

- Private saved addresses and customer/provider role boundaries.
- Competing customers reserving one slot, replayed requests, and conflict handling.
- Four weekly visits, a single-visit reschedule and cancellation, and preserved scope.
- Call-out recovery without silently closing an unrelated customer complaint.
- Checklist completion and R2 photo access for the correct two accounts only.
- Explicit support ownership, stale versions, resolution notes, and reopening.
- Recipient-scoped notifications and honest disabled-delivery states.
- Actual rate limiting, malformed request rejection, and storage health responses.

The runner then stops the worker, copies the entire isolated local D1/R2 persistence tree into a new empty restore directory, restarts against the copy, and verifies booking state, support history, read notifications, photo bytes, and photo authorization. This tests recovery of local application data. It does not invoke hosted Time Travel or prove that the managed production storage is recoverable by this account.

After a verified shutdown it removes both temporary data directories. If shutdown cannot be verified, it preserves state and prints its path instead of deleting files still in use. A separate notification suite injects temporary failures and concurrent processors into a real SQLite-backed queue with a fake transport, so it exercises retries without sending email. These automated tests should be supplemented with real provider and customer rehearsals on actual phones before real services begin.

## Hosted backups: access must be verified first

The current app is hosted through ChatGPT Sites with managed D1 and R2 bindings. The local placeholder database ID and local bucket name are not credentials or identifiers for the hosted stores. Publishing source or a new version is not a database/photo backup. Do not run destructive commands against a guessed binding.

Before a real pilot, the operator must establish how to obtain an authorized hosted D1 export, R2 object backup, and a restoration through the managed hosting provider. Direct Cloudflare commands below apply only when the operator actually controls the corresponding Cloudflare account and has verified resource identifiers. If managed hosting exposes neither export nor restore, resolve that access limitation or move to operator-controlled storage before relying on hosted recovery. This is an outstanding hosting/access dependency.

Choose and record a backup cadence, acceptable data-loss window, retention, storage location, encryption/access controls, and the person who verifies restores. Backups contain personal data and photos; keep them outside the repository and public site assets.

For a coordinated backup:

1. Pause new bookings, schedule changes, photo writes, and notification processing using the agreed maintenance process. Note the start time and deployed source revision.
2. Export the full D1 schema and records. With operator-controlled Cloudflare resources, the supported pattern is `npx wrangler d1 export VERIFIED_DATABASE --remote --output=PRIVATE_BACKUP_PATH.sql`. Record schema/migration version, table counts, file hash, and resource identity. [D1 export/import documentation](https://developers.cloudflare.com/d1/best-practices/import-export-data/).
3. Copy every referenced R2 object to a private backup destination, preserving exact object key, content type, bytes, and a checksum manifest. Match the D1 `photos.object_key` inventory to the copied objects. R2 objects and SQL metadata must be recoverable together. Restore uploads preserve those keys and metadata. [R2 upload documentation](https://developers.cloudflare.com/r2/objects/upload-objects/).
4. Resume the app only after both copies are complete. Store the manifest and log the result. Do not treat a successful file upload as a completed restore test.

For operator-controlled production D1, Time Travel provides point-in-time recovery. Confirm that the actual database supports it and record a bookmark before risky changes. A restore overwrites the database and can cancel in-flight queries; obtain the operator's explicit approval for the selected target and loss window. Keep the current bookmark and export first. D1 recovery does not restore R2 objects or retract emails already sent. [D1 Time Travel documentation](https://developers.cloudflare.com/d1/reference/time-travel/).

## Restore verification and reopening

Prefer restoring into an empty isolated staging database/bucket before any live replacement. Import the SQL using the verified target, restore object keys, and run the app revision compatible with that schema. Do not replay migration history blindly onto a restored database. Leave external sending disabled: restoring old pending deliveries can otherwise resend obsolete messages.

Check database integrity and foreign keys, table counts, active reservation uniqueness, booked snapshots and totals, team assignments, support ownership/history, notification preferences/read state, and referenced photo existence/checksums. Sign in as a real test customer, their provider owner, and an unrelated test account; verify the first two can read the visit/photo and the third cannot. Verify one new reservation and cancellation in staging.

Before reopening the real app, reconcile bookings and manual changes made after the recovery point, and reconcile every possibly accepted external email. Do not resend by clearing delivery tables or idempotency keys. Record any unavoidable lost updates, the operator's decisions, and the restored revision. Re-enable access and scheduled processing deliberately, then observe the first real booking and notification through completion.

## Remaining operator decisions and external dependencies

Real providers, prices, service areas, service agreements, participant invitations, support staffing/contact details, and paid-pilot policies require the operator. Sending-domain ownership, secret provisioning, hosted scheduling, hosted monitoring/alerts, and verified production backup/restore access require service-account or hosting access. The code and local rehearsals prepare these connections; they cannot establish them on the operator's behalf without that access.
