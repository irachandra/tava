# Deploying Tava on free tiers

Stack: **Cloudflare Workers** (app + API + crons) → **Hyperdrive** (connection pooling) → **Supabase Postgres** (data) → **Resend** (sign-in and notification email).
Everything below is free to start. The one thing that costs money is a domain, and you only need it to email people other than yourself (see step 4).

Free-tier limits that matter here (checked December 2026; check the providers' pages again before you rely on them):

| Service | Free limit | What it means for Tava |
|---|---|---|
| Workers | 100,000 requests/day, **10 ms CPU per request**, 5 cron triggers per account | Measured CPU at pilot size is about 2 ms per request (see `npm run bench`). Tava uses 2 crons. |
| Hyperdrive | 100,000 queries/day, cached or not | A page load is ~5–10 queries and the crons use ~4,500/day, so roughly 10,000 page loads a day. |
| Supabase | 500 MB database, 2 active projects, **paused after 1 week of inactivity** | The every-minute cron queries the database, so the project never goes idle. No automatic backups on Free. |
| Resend | 100 emails/day, 3,000/month, sending only to your own address until a domain is verified | Notification emails are batched into one digest per person per minute. |

When you outgrow these, the first upgrade is Workers Paid ($5/month): it lifts the CPU limit to 30 seconds and Hyperdrive queries to unlimited.

## 1. Database (Supabase)

1. Create a project at supabase.com (Free). Pick the region closest to your users (for SF, `us-west`).
2. From `chef-app/`, use `npm ci`, set `DATABASE_URL` in your shell to the target database connection string, and run `npm run db:migrate`. The runner records applied versions and applies each pending migration in a transaction. It enables `btree_gist` for booking constraints and row-level security on app tables. Use staging first.
3. Do **not** run the seed in production: it creates fictional demo people.
4. Copy the **Direct connection** string from **Connect** (`postgresql://postgres:[PASSWORD]@db.[REF].supabase.co:5432/postgres`). Cloudflare recommends the direct string for Hyperdrive, which does its own pooling. If Hyperdrive can't reach it (the direct host is IPv6), use the **Session pooler** string instead (port 5432 on `*.pooler.supabase.com`).

## 2. Cloudflare

```sh
cd chef-app
npm install
npx wrangler login

# Caching MUST be off: Hyperdrive caches reads for 60 s by default, which would show stale data right after a booking.
npx wrangler hyperdrive create tava-db --connection-string="postgresql://postgres:PASSWORD@db.REF.supabase.co:5432/postgres" --caching-disabled
```

Put the printed id in `wrangler.jsonc` in place of `REPLACE_WITH_HYPERDRIVE_ID`, then:

```sh
npx wrangler secret put RESEND_API_KEY      # required for real sign-in and email
npm run deploy                              # builds and deploys; prints https://tava.<you>.workers.dev
```

Set `APP_URL` (used in email links) and `EMAIL_FROM` under `vars` in `wrangler.jsonc`, then deploy again. Leave `DEMO` as `"false"` in production: demo mode lets anyone sign in as any account.

## 3. Your operations account

Ops accounts can't be created through sign-up. In the Supabase SQL Editor:

```sql
INSERT INTO users(id, name, email, role, created_at)
VALUES (gen_random_uuid()::text, 'Your Name', 'you@example.com', 'ops', now()::text);
```

Then sign in on the site with that email. Chefs sign up themselves and you activate them from the Operations page after vetting.

## 4. Email (Resend)

1. Create a Resend account and an API key; store it with `wrangler secret put RESEND_API_KEY`.
2. Until you verify a domain, Resend only delivers to **your own** account address. That's enough to try sign-in yourself.
3. To let anyone sign in, buy a domain (Cloudflare Registrar sells at cost, typically about $10/year for `.com`), add it in Resend → Domains, add the DNS records it shows, and set `EMAIL_FROM` to an address on it (for example `Tava <hello@yourdomain.com>`).
4. Optional: attach the same domain to the Worker (Workers → your worker → Settings → Domains & Routes), then set `APP_URL` to it.

Production sign-in requires a Resend key and a verified sender. Missing configuration returns an email-unavailable error. Local demo sign-in works without email.

## 5. Check it

```sh
curl https://YOUR-APP/api/health          # {"ok":true}
npx wrangler tail                         # watch requests; every minute you should see {"event":"cron",...}
```

Sign in as ops. Once your domain is verified, have a friend sign up as a household and walk through a trial booking.

## Day-to-day

- **Schema changes:** keep `schema.sql` as version 0001 and add new numbered SQL files to the migration runner. Run `npm run db:migrate` against staging, then production before releasing the corresponding Worker. For an app rollback, roll back the Worker first. Use a separately rehearsed database restore for data loss, with explicit review of writes since the recovery point.
- **Backups:** Supabase Free has none. Before the pilot carries real bookings, schedule `pg_dump` from your machine (weekly is fine for a pilot) or move to Supabase Pro.
- **Logs:** Workers Logs is on (`observability` in `wrangler.jsonc`). Server errors are logged as JSON with a `requestId` that users also see in error messages.

## Local development

```sh
npm install
npm run db -- --fresh     # terminal 1: real Postgres (PGlite) on :54329, seeded with fictional demo data
npm run dev               # terminal 2: http://localhost:5174 (DEMO is on via .dev.vars)
npm test                  # 57 tests on PGlite;  npm run test:pg runs them through postgres.js, the production driver
npm run e2e               # browser journeys against the dev server (needs Python Playwright)
npm run cron              # run the cron jobs once against the local database
npm run bench             # CPU per request at pilot and 300-chef scale
```

`.dev.vars` (git-ignored) holds local-only settings: `DEMO=true`, and optionally `RESEND_API_KEY`.
