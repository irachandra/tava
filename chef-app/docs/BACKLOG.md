# Tava: launch backlog

Updated Dec 6, 2026. This file is the backlog: it replaces the backlog Sheet and the UX fix lists
(every UX fix from both audits is built and in PR #2; the few UX items still open are #33–35 below).
Update the Status column here as things get done. Product context: [PRODUCT.md](PRODUCT.md). Look and
voice: [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md).

Costs and rules below were looked up Oct–Dec 2026. Prices, thresholds and laws change: re-check each
before acting on it. Nothing here is legal, tax or financial advice.

## Start here: next steps in order

| Step | Next step | Who | Details | Status |
| --- | --- | --- | --- | --- |
| 1 | Merge PR #2 into main so main has all the latest work (UX fixes, calendar, weekly-plan perk, test scripts, these docs) | You, or ask Claude | #29 | To do |
| 2 | Sign up for Cloudflare, Supabase and Resend, and buy a domain | You | I-22 | To do |
| 3 | Hire a California lawyer: how chefs are classified, Terms (including the allergy split), chef agreement, privacy policy | You + lawyer | #1, #6 | To do |
| 4 | Form the LLC, register in SF, get an EIN and a business bank account | You | #10, #23 | To do |
| 5 | Ask a CPA who owes sales tax on visits and how to report chef pay (1099s) | You + CPA | #22, #24 | To do |
| 6 | Get insurance quotes for Tava and set what chefs must carry | You + broker | #5 | To do |
| 7 | Set up chef vetting: food handler card, tasting rubric, background-check vendor | You | #2, #3, #7 | To do |
| 8 | Recruit pilot chefs (at least 2 per area) and agree real prices with them | You | #11, #15 | To do |
| 9 | Deploy: database, Hyperdrive, Worker, domain and email DNS, backups, ops account | Claude, after step 2 | I-1 to I-5, I-23 | To do |
| 10 | Build what your decisions unlock: payments, legal pages, background checks, bot protection, monitoring | Claude, after steps 3–7 | I-6 to I-10, I-24 | To do |
| 11 | Make a test copy and watch 5 target customers book on their own phones | You + Claude | I-14, #16 | To do |
| 12 | Launch with the checklist and rollback plan | You + Claude | I-29 | To do |

**To pick up in a new chat, paste:** Let's keep working on Tava, my SF personal-chef marketplace.
Repo: irachandra/tava (the app is in chef-app/). If PR #2 isn't merged yet, the latest work is on branch
ux-audit-fixes. Read chef-app/docs/BACKLOG.md (start with "Start here"), chef-app/docs/PRODUCT.md and
chef-app/README.md, then help me with the next step that isn't done.

## Business, legal and ops (what only you can do)

Format: **Priority · Who · Blocks launch? · Status**

### 1. Get a California employment lawyer to review how chefs are classified
Critical · You + lawyer · Yes · To do
California's ABC test presumes a worker is an employee unless the business proves otherwise. Tava sets
the fee, matching and cancellation rules, so have a lawyer review the chef agreement and model before
chefs take paid work. Cost: lawyer quote.
Source: [CA DIR: ABC test](https://www.dir.ca.gov/dlse/faq_independentcontractor.htm)

### 2. Choose a background-check vendor and set up consent
Critical · You + lawyer · Yes · To do
Pay-as-you-go vendors such as Checkr listed packages from $29.99 to $94.99 per report in Oct 2026.
California's ICRAA requires written notice and consent before a third-party check, and a federal
appeals court required the FCRA and ICRAA disclosures as separate forms. Decide who pays, which package
and an adverse-action process; then Claude adds the consent step to chef onboarding and links results
to the "Background checked" badge (I-8). Cost: ~$30–$95 per chef (verify).
Sources: [Checkr prices (Oct 2026)](https://www.noon.ai/blog/articles/348-checkr-pricing-2026) ·
[ICRAA rights](https://privacyrights.org/resources/know-your-rights-background-checks-california) ·
[Separate forms ruling](https://jdsupra.com/legalnews/nothing-more-nothing-less-ninth-circuit-74134)

### 3. Require a California food handler card from every chef
Critical · You · Yes · To do
SF.gov says most people who prepare or serve food at the retail level in California need one; it's an
online class with an exam. Collect each chef's card, then tick "Food handler card" in the ops vetting
screen (already built). Cost: $6.95–$15 per chef.
Source: [SF.gov food handler card](https://sf.gov/get-food-handler-card)

### 4. Confirm with SF Environmental Health that no health permit is needed
Critical · You · Yes · To do
SF's Health Code says a caterer is not a private chef who prepares food in a private home. Get written
confirmation that Tava's model fits, including meals packed for the week. Cost: free (call or email).
Source: [SF Health Code definitions](https://codelibrary.amlegal.com/codes/san_francisco/latest/sf_health/0-0-0-1475)

### 5. Insurance: chefs carry general and product liability; get a policy for Tava
Critical · You + broker · Yes · To do
One guide estimates $500–$1,200 a year for $1M of general liability for a personal chef. FLIP lists a
nut-allergy claim of $26,000 as an example. Ask a broker what covers Tava as the platform. Claude can
add an "insurance on file" check to vetting. Cost: ~$500–$1,200/yr per chef (estimate).
Sources: [TRUiC estimate](https://howtostartanllc.com/business-insurance/business-insurance-for-personal-chefs) ·
[FLIP](https://www.fliprogram.com/personal-chef-insurance)

### 6. Write Terms of Service, chef agreement, privacy policy, cancellation and allergy policy
Critical · You + lawyer · Yes · To do
Needed before strangers book and pay. Per the Dec 5 decision (#8), the Terms should say allergy
handling is agreed between the chef and the household and that Tava doesn't verify chefs' allergy
claims; the allergy policy should say what the household must tell the chef. CCPA's thresholds (e.g.
$26.625M revenue) likely don't apply at pilot size; ask the lawyer what privacy notice you need anyway.
Claude adds the pages and consent checkboxes (I-7). Cost: lawyer quote.
Source: [CCPA thresholds](https://www.cookieyes.com/blog/who-does-ccpa-apply-to/)

### 7. Define the tasting: who tastes, a scoring rubric, paid or not
Critical · You · Yes · To do
It's the one check you can honestly claim today. Write a one-page rubric (food safety, allergen
handling, taste, cleanup) so "Tasting passed" means the same for every chef. Cost: your time and
ingredients.

### 8. Decide what proves a chef can cook around an allergy
Critical · You · Yes · **Done (Dec 5)**
Decided: for the pilot, allergy handling stays between the chef and the household, the way Take a Chef
does it. No certificate is required. The app shows allergies on every visit, blocks menus containing a
listed allergen, makes chefs confirm "other" allergies before proposing a menu, and labels chefs'
allergy claims "chef-reported". Put the split of responsibility in the Terms (#6). Revisit a
certificate later (#32).
Source: [Take a Chef: allergies](https://helpcenter.takeachef.com/ensuring-your-chef-knows-your-restrictions-or-allergies)

### 9. Set up payments (Stripe Connect) and decide when cards are charged
High · You, then Claude builds (I-6) · Before charging · To do
Stripe Connect for marketplaces lists $2 per monthly active account and 0.25% + 25¢ per payout, on top
of 2.9% + 30¢ per domestic card charge; 1099 e-filing is $2.99 each. Decide: card on file at booking,
charge after the visit, grocery true-up from receipts, refunds. Consider Viva Chefs' approach of
charging only once a chef accepts. Cost: Stripe fees.
Sources: [Stripe Connect pricing](https://stripe.com/en-us/connect/pricing) ·
[Stripe pricing](https://stripe.com/pricing)

### 10. Form the business and register in San Francisco
High · You · Yes · To do
A California LLC owes the $800 annual tax from its first year; the 2021–2023 first-year waiver has
ended. SF requires a Business Registration Certificate with fees based on SF gross receipts; the First
Year Free program may waive the first fee. Cost: $800/yr LLC tax + SF fee (may be waived).
Sources: [CA FTB: LLC](https://www.ftb.ca.gov/file/business/types/limited-liability-company) ·
[SF Treasurer](https://sftreasurer.org/business/register-business) · [First Year Free](https://sf.gov/OSB)

### 11. Set real prices and meal counts
High · You + pilot chefs · Yes · To do
Every price in the app is a placeholder: chef rates (seed data), the 15% platform fee, the $20 backup
fee, grocery estimates per person and meals per visit. Agree them with your first chefs; Claude updates
them in one file. Since Dec 5, weekly plans include the backup guarantee at no charge (switch:
`PLAN_BACKUP_INCLUDED`); trials still pay $20. See #30.
Where: `chef-app/lib/domain.mjs`

### 12. Set up a support phone or text line and a response promise
High · You · Yes · To do
The "Allergy or safety problem" card shows a Call button once a number is set. Decide hours and how
fast you answer. Cost: phone line.
Where: `chef-app/lib/domain.mjs` (`BRAND.supportPhone`)

### 13. Buy a domain and verify it with Resend so sign-in emails reach everyone
High · You · Yes · To do
Resend only sends to your own address until a domain is verified, and the free tier is 100 emails a
day. Cost: ~$10/yr for a .com. Where: `chef-app/DEPLOY.md`

### 14. Turn on database backups
High · You · Before real bookings · To do
Supabase Free has no automatic backups. Schedule a weekly pg_dump or move to a paid plan. Same as I-5.

### 15. Recruit enough pilot chefs that every booking can have a backup
High · You · Yes · To do
The backup promise only works with at least two chefs per area and service (an assumption, not a
benchmark). Point applicants to the `/cook` page.

### 16. Test with 5 people from your target group on their own phones
High · You · No · To do
Watch each go from the home page to a booked trial without help; note where they hesitate. Pair with
the funnel on the ops board. Cost: gift cards (optional). Needs a test copy first (I-14).

### 17. Check the name "Tava" for trademark conflicts
Medium · You (+ lawyer) · No · To do
Search the USPTO database and app stores before spending on branding. Cost: free search; filing fees if
you register.

### 18. Get real chef and dish photos, with consent
Medium · You · No · To do
Upload is built: chefs add a profile photo and dish photos, which show on browse, matches and profiles.
Still yours: real photos and each chef's consent. Food only in portfolio posts, no clients or homes.

### 19. Decide whether written reviews can be shown publicly
Medium · You · No · In progress
Built: the rating form asks to show the review, checked by default; quotes show rating, neighborhood
and month, never a name. Still yours: confirm the default and wording with your lawyer (#6).

### 20. Let guests see their matches before creating an account
Done (Dec 4). The `/start` quiz shows priced matches without an account; booking creates the account,
saves the answers and returns to that chef.

### 21. Add analytics events for the pilot funnel
Done (Dec 4). First-party events (no personal data, no query strings) and an 8-step funnel on the ops
board. Optional: an outside tool later.

### 22. Find out who owes California sales tax on each visit; get a seller's permit if needed
Critical · You + CPA · Before charging · To do
A CDTFA tax annotation (1996) treats a private chef who works as an independent contractor as a
caterer, with all charges taxable, including grocery reimbursement. Annotations are guidance, not law,
and Tava's setup may differ: ask a CPA whether the chef or Tava is the seller, whether you need a
seller's permit, and the SF rate. The app shows no tax today; I-25 adds it. Cost: CPA fee; permit free
(verify).
Sources: [CDTFA annotation 550.0848](https://cdtfa.ca.gov/lawguides/vol2/suta/550-0848.html) ·
[CDTFA caterers guide](https://www.cdtfa.ca.gov/industry/caterers/industry-topics.htm)

### 23. Get an EIN, open a business bank account and set up bookkeeping
High · You · Before charging · To do
Keep Tava's money separate from day one: Stripe payouts, chef payments, refunds and the LLC tax all go
through the business account. A simple bookkeeping tool or an accountant is enough for the pilot.

### 24. Plan 1099 reporting for chefs
High · You + CPA · No (by Jan 2028 for 2027 pay) · To do
For payments made in 2026, the 1099-NEC threshold rose from $600 to $2,000 per payee, indexed for
inflation from 2027. The 1099-K threshold is back to $20,000 and 200 transactions. Ask your CPA which
form applies when chefs are paid through Stripe Connect, and collect each chef's W-9 at onboarding.
Sources: [Stripe: 2026 tax season](https://support.stripe.com/express/questions/whats-new-for-the-2026-tax-season) ·
[CPA Practice Advisor](https://cpapracticeadvisor.com/2025/07/30/one-big-beautiful-bill-act-changes-1099-thresholds/165863/)

### 25. Write the incident plan: allergic reaction, injury, property damage, no chef available
High · You (+ lawyer, insurer) · Yes · To do
Who the household calls first (911 for a reaction, then you), what you record, how a chef reports a
problem, who pays for damage, and what happens when the backup ladder finds no one. The app has issue
reports and the safety card; this is the human process behind them.

### 26. Set up a real support inbox on your domain
High · You · Yes · To do
Emails come from `EMAIL_FROM` (a placeholder today). People will reply, so it needs a real inbox you
check, such as hello@ your domain. Put the same address on the legal pages. Where: `chef-app/wrangler.jsonc`

### 27. Lock down every account with two-factor sign-in and a password manager
High · You · Yes · To do
GitHub, Cloudflare, Supabase, Resend, Stripe, the domain registrar and the bank. Whoever takes over any
of these can change payouts or read client addresses and allergies. Use an authenticator app, not text
messages, where offered.

### 28. Write a short data-breach plan
Medium · You + lawyer · No · To do
Tava stores home addresses, allergies and kitchen notes. Decide who you notify and how fast if data
leaks, and how you rotate keys. Your lawyer can tell you California's notice rules.

### 29. Review and merge PR #2 into main
Critical · You (Claude can merge when you ask) · Yes · To do
Branch `ux-audit-fixes` holds the round-2 UX fixes, the availability calendar, the weekly-plan perk,
the audit scripts and these docs; main has none of it yet. Merge before deploying. Checks passed Dec 5:
71/71 unit tests on both databases, the e2e journeys, 20/20 browser checks.
Link: [PR #2](https://github.com/irachandra/tava/pull/2)

### 30. Watch what standby costs now that weekly plans include the backup guarantee
High · You · No · To do
The $20 backup fee was meant to pay standby chefs (an assumption, not a measured cost). On weekly plans
it's now free, so standby pay for plan visits comes out of Tava's 15% fee ($39 per visit in the seeded
Park-Rivera plan). Track standby pay per plan visit during the pilot. To stop including it, set
`PLAN_BACKUP_INCLUDED` to false in `chef-app/lib/domain.mjs`; that adds $20 to future visits on
existing plans, so tell those households first.

### 31. Ask pilot chefs to set their usual week and keep their calendar current
Medium · You · No · To do
The calendar was built Dec 5: usual week, month view, mark days off, add hours, and a "My calendar is up
to date" button. Decide how often chefs should confirm (for example monthly) and remind them;
out-of-date calendars lead to bookings a chef can't make.

### 32. Revisit an allergy certificate if many allergy households sign up
Medium · You · No · To do
Skipped for the pilot (#8). If allergy households become a big share, consider requiring the ServSafe
Allergens certificate (online, about an hour, ~$25 in Dec 2026) only from chefs who say they handle
allergies. Check the current price and accreditation first.

### 33. Add a plain allergy statement to the site
High · You (wording, with #6) + Claude (page) · Yes · To do
From the UX critique: say plainly what Tava does (allergen filter, menu block, chef confirmation) and
doesn't guarantee (a chef cooking in a home kitchen can't promise zero cross-contact; Tava doesn't
verify chefs' claims). CookUnity's allergy page is a model of plain wording.
Source: [CookUnity allergy article](https://support.cookunity.com/hc/en-us/articles/53135306074139-I-have-an-allergy-is-CookUnity-safe-to-eat) ·
[FARE cross-contact poster](https://www.foodallergy.org/sites/default/files/2023-05/FARE_CrossContactPoster-042623.pdf)

### 34. Decide which button leads on a match card
Medium · You · No · To do
Open question from the UX critique: "Start weekly plan" is the main button today, with "Book one trial"
second. For people who've never met the chef, should the trial lead? Watch trial → plan in the pilot
and decide; switching is a small change.

### 35. Confirm the pilot targets before launch
Medium · You · No · To do
PRODUCT.md lists proposed targets (60%+ week-8 retention, 90%+ backup fill, under 5% call-outs, under
10% going direct, 4.5+ rating, positive contribution by week 12). Agree them before the first booking.

## Backend and infrastructure (I-numbers)

### I-22. Create the accounts: Cloudflare, Supabase, Resend, plus a domain
Critical · You (sign-ups and passwords); Claude configures after · Yes · To do
Nothing exists yet besides the GitHub repo. All three are free to start; the domain is about $10/yr.
You sign up and set passwords yourself; then Claude does I-1 to I-4 in the browser and confirms before
anything that costs money. Do this first.

### I-1. Create the production Supabase project and run schema.sql
Critical · You (account), Claude can guide · Yes · To do
Pick a US West region. `schema.sql` is safe to re-run (it only adds what's missing). Free tier: 500 MB,
and the project pauses after a week without activity (the every-minute cron keeps it awake).
Sources: `chef-app/DEPLOY.md` · [Supabase pricing](https://supabase.com/pricing)

### I-2. Create Hyperdrive with caching turned off and put its id in wrangler.jsonc
Critical · You (account), Claude can guide · Yes · To do
`wrangler.jsonc` still has `REPLACE_WITH_HYPERDRIVE_ID`. Caching must be off: by default Hyperdrive
caches reads for 60 seconds, which would show stale data right after a booking. Free plan: 100,000
queries a day.
Source: [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)

### I-3. Deploy the Worker with demo mode off, and set APP_URL, EMAIL_FROM and the Resend key
Critical · You (account), Claude can guide · Yes · To do
Demo mode lets anyone switch into any account and shows sign-in links on screen, so it must stay off in
production. `wrangler.jsonc` sets DEMO to false and EMAIL_FROM to a placeholder that must become your
domain. Put the Resend key in as a secret, not in the file.

### I-4. Create your ops account with SQL
Critical · You · Yes · To do
Ops accounts can't sign up through the app (by design). Run the INSERT from `DEPLOY.md` in the Supabase
SQL editor with your own email, then sign in by email link.

### I-5. Turn on backups and test a restore
Critical · You · Before real bookings · To do
Options: a weekly pg_dump (free), or Supabase Pro at $25/month with daily backups kept 7 days;
point-in-time recovery costs extra ($100/month for 7 days). Restore once to a test project to prove it
works. Same as #14.
Sources: [Supabase backups](https://supabase.com/docs/guides/platform/backups) ·
[Supabase pricing](https://supabase.com/pricing)

### I-6. Build payments: Stripe Connect onboarding, checkout, webhooks, refunds, grocery true-up
Critical · Claude, after your decisions (#9) · Before charging · To do
Chef payout onboarding, card on file at booking, charge after the visit, webhook handling for failed
payments and disputes, refunds in the ops screen. Needs a Stripe account in the business's name.

### I-7. Add legal pages and consent checkboxes
Critical · Claude, after lawyer text (#6) · Yes · To do
Pages for Terms, privacy policy, chef agreement and allergy policy; a required checkbox at sign-up and
chef onboarding; store which version each person agreed to.

### I-8. Connect the background-check vendor
Critical · Claude, after you pick a vendor (#2) · Yes · To do
Separate disclosure and consent step in chef onboarding, the check through the vendor's API, and their
webhook setting the "Background checked" badge.

### I-9. Security review before real users
Critical · Claude (first pass); a paid test later · Yes · To do
In place: sign-in links stored hashed, single-use, 15-minute expiry; rate limits; role checks; photo
uploads checked by file signature, size and owner. To do: npm audit and dependency updates, a review of
every API route's permission checks, security headers, secrets kept out of the repo. Consider a paid
penetration test once money moves.

### I-10. Set up error monitoring and alerts
High · Claude; you choose where alerts go · Yes · To do
Workers logs, alerts on spikes in server errors, and a heartbeat that emails you if the every-minute
cron stops. Without it, a failed backup-chef reminder could go unnoticed.
Source: [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)

### I-11. Check the scheduled jobs run in production
High · You + Claude · Yes · To do
Two crons are configured (every minute, and hourly at :07). After deploy, run `wrangler tail` and
confirm a cron event every minute. Free plan: 5 cron triggers per account, 10 ms CPU per run.

### I-12. Revisit the rate limit for shared networks
High · Claude · No · To do
Visitors without an account get 30 form submissions per IP per minute; people on the same office or
building Wi-Fi share an IP. Watch for 429 errors after launch. Where: `chef-app/lib/server/api.mjs`

### I-13. Run the tests automatically on every pull request (CI)
High · Claude · No · To do
A GitHub Actions workflow running `npm test` on both database drivers plus the type check. GitHub's
billing docs list about 2,000 Linux minutes a month for private repos on GitHub Free; check your
billing page.
Source: [GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions)

### I-14. Set up a test copy (staging) for user testing
Medium · You (accounts) + Claude · Before user testing · To do
A separate Worker and Supabase project with fictional data; Supabase Free allows 2 active projects.
Until the domain is verified, Resend only emails your own address, so either verify the domain first or
turn demo mode on for this copy only. Never turn demo mode on in production.

### I-15. Move to numbered migrations
Medium · Claude · No · To do
Today one `schema.sql` is re-run with "add if missing" steps. Before real data matters, switch to
numbered migration files that run once and are tracked.

### I-16. Move photos to Cloudflare R2 before volume grows
Medium · Claude · No · To do
Photos are stored in the database (max 600 KB each); at that cap about 850 photos would fill Supabase
Free's 500 MB (computed). R2's free tier is 10 GB-month, 1M writes and 10M reads a month, no egress
fees.
Source: [R2 pricing](https://developers.cloudflare.com/r2/pricing/)

### I-17. Data retention and account deletion
Medium · You decide; Claude builds · No · To do
A delete-my-account flow, how long to keep analytics events and old visits, and cleanup of replaced
photos. Ask your lawyer what the privacy policy should promise.

### I-18. Email preferences and unsubscribe
Medium · Claude · No · To do
Sign-in and booking emails are transactional; anything promotional needs an unsubscribe link (confirm
the rules with your lawyer). Per-person settings for notification digests.

### I-19. Plan the first paid upgrade
Medium · You · No · To do
Workers Free: 100,000 requests a day and 10 ms CPU per request; Hyperdrive 100,000 queries a day.
Workers Paid starts at $5/month with 10M requests and 30M CPU-ms included and unlimited Hyperdrive
queries. Upgrade when daily use nears the free limits.

### I-20. Check the production build's speed on a phone
Medium · Claude · No · To do
The audits ran on the dev server (about 146 separate files). Build for production and measure load time
and bundle size on a throttled phone connection.

### I-21. Test with a real screen reader
Medium · You or a tester · No · To do
Automated accessibility checks pass on every screen tested but can't catch everything. Try the quiz and
booking with VoiceOver (iPhone) and TalkBack (Android).

### I-23. Point the domain at the app, and set up email DNS (SPF, DKIM, DMARC)
Critical · You (registrar) + Claude · Yes · To do
Connect the domain to the Worker, set APP_URL to match, and add Resend's DNS records. Google requires
SPF or DKIM from every sender to Gmail, and all three from senders of 5,000+ messages a day;
recommended for everyone. Without them, sign-in links may land in spam.
Source: [Google sender guidelines](https://support.google.com/a/answer/81126)

### I-24. Add bot protection to sign-up, sign-in and the quiz
High · Claude · Yes · To do
Every sign-in sends an email and Resend's free tier is 100 a day, so a bot could lock real people out.
Cloudflare Turnstile is free with unlimited checks, up to 20 widgets.
Source: [Turnstile plans](https://developers.cloudflare.com/turnstile/plans)

### I-25. Show sales tax in every price once you know the rule
High · Claude, after #22 · Before charging · To do
Card, booking sheet and receipt show tax as its own line and the total includes it, so nobody sees a
bigger number at checkout.

### I-26. Receipt photos for the grocery true-up
High · Claude · Before charging · To do
Today a chef types the receipt amount and store. Require a photo (upload is built) and show it to the
household on the visit page.

### I-27. Link previews and search basics
Medium · Claude · No · To do
A share image for texts and Instagram, plus robots.txt and a sitemap so Google finds chef profiles.
Keep private pages out of search. Where: `chef-app/app/layout.tsx`

### I-28. Test every email in Gmail, Outlook and iPhone Mail
Medium · Claude; you check on your phone · No · To do
Sign-in links, booking confirmations, cover requests and digests: they arrive, avoid spam, read well on
a phone, and links open the right page.

### I-29. Write a launch checklist and rollback plan
Medium · Claude can draft · Yes · To do
Back up, run the schema, deploy, smoke-test sign-in and booking, watch logs for an hour. To undo: roll
the Worker back and restore the database from the latest backup.

### I-30. Calendar sync (iCal) for chefs
Medium · Claude · No · To do
Rover and Airbnb let people sync outside calendars to avoid double-booking. Start with an iCal feed of
each chef's Tava visits; importing their busy times can come later.

### I-31. Show "Calendar updated {date}" on public chef profiles
Medium · Claude · No · To do
The server already returns `availability_confirmed_at` with each chef's public profile; it just isn't
displayed. Where: `chef-app/lib/server/services.mjs` (`publicChef`)

### I-32. Run the saved browser checks before each release
Medium · Claude · No · To do
The Playwright + accessibility scripts from the Dec 2026 audits are in `chef-app/tests/audit` (README
there). They cover every screen in light and dark mode, the main flows, the round-2 fixes and the
calendar.

## Done (for the record)

- Dec 3–4: round-1 UX audit fixes (guest quiz without an account, photos, review quotes, analytics,
  context kept through sign-up, browse sort and next openings).
- Dec 4–5: all 27 round-2 UX fixes (allergy wording and "other allergies", beet for allergies only,
  people picker, trial → weekly invitation, undo for removed dishes, chef pay view, ops table overflow,
  and more), in PR #2.
- Dec 5: availability calendar; backup guarantee included on weekly plans; allergy decision (#8).
