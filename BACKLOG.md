# Tava backlog (copy of Dec 6, 2026)

The main backlog is the Sheet at https://claude.ai/artifact/KuE4RHPK2XcefnZka136LS. It has the
full recommendations, cost estimates and source links for every row. This file is a snapshot so the
plan also lives in the repo. If the two disagree, the Sheet wins.

## Start here: next steps in order

| Step | Next step | Who | Details |
| --- | --- | --- | --- |
| 1 | Merge PR #2 into main so main has all the latest work (UX fixes, calendar, weekly-plan perk, test scripts) | You, or ask Claude | Backlog #29 |
| 2 | Sign up for Cloudflare, Supabase and Resend, and buy a domain | You | Infra #22 |
| 3 | Hire a California lawyer: how chefs are classified, Terms (including the allergy split), chef agreement, privacy policy | You + lawyer | Backlog #1, #6 |
| 4 | Form the LLC, register in SF, get an EIN and a business bank account | You | Backlog #10, #23 |
| 5 | Ask a CPA who owes sales tax on visits and how to report chef pay (1099s) | You + CPA | Backlog #22, #24 |
| 6 | Get insurance quotes for Tava and set what chefs must carry | You + broker | Backlog #5 |
| 7 | Set up chef vetting: food handler card, tasting rubric, background-check vendor | You | Backlog #2, #3, #7 |
| 8 | Recruit pilot chefs (at least 2 per area) and agree real prices with them | You | Backlog #11, #15 |
| 9 | Deploy: database, Hyperdrive, Worker, domain and email DNS, backups, ops account | Claude, after step 2 | Infra #1-5, #23 |
| 10 | Build what your decisions unlock: payments, legal pages, background checks, bot protection, monitoring | Claude, after steps 3-7 | Infra #6-10, #24 |
| 11 | Make a test copy and watch 5 target customers book on their own phones | You + Claude | Infra #14; Backlog #16 |
| 12 | Launch with the checklist and rollback plan | You + Claude | Infra #29 |

**To pick up in a new chat, paste:** Let's keep working on Tava, my SF personal-chef marketplace.
Repo: irachandra/tava (the app is in chef-app/). If PR #2 isn't merged yet, the latest work is on
branch ux-audit-fixes. My backlog: https://claude.ai/artifact/KuE4RHPK2XcefnZka136LS (start with
the "Start here" tab). Read chef-app/README.md and chef-app/DEPLOY.md first, then help me with the
next step that isn't done.

## Decisions made (Dec 5, 2026)

- **Allergies:** handled between the chef and the household, as on Take a Chef. No allergy
  certificate for the pilot. The app shows allergies on every visit, blocks menus with a listed
  allergen, makes chefs confirm "other" allergies, and labels chefs' allergy claims "chef-reported".
  The Terms must say this (Backlog #6).
- **Weekly-plan perk:** weekly plans include the backup chef guarantee at no charge; trials still
  pay $20. Switch: `PLAN_BACKUP_INCLUDED` in `chef-app/lib/domain.mjs`. Standby pay for plan visits
  now comes out of Tava's 15% fee (Backlog #30). Turning it off adds $20 to future visits on
  existing plans.
- **Availability calendar** built: usual week, month view, mark off, add hours, "calendar is up to date".

## Backlog: what only you can do

| # | Priority | Task | Who | Blocks launch? | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | Critical | Get a California employment lawyer to review how chefs are classified | You + lawyer | Yes | To do |
| 2 | Critical | Choose a background-check vendor and set up consent | You + lawyer | Yes | To do |
| 3 | Critical | Require a California food handler card from every chef | You | Yes | To do |
| 4 | Critical | Confirm with SF Environmental Health that no health permit is needed | You | Yes | To do |
| 5 | Critical | Insurance: chefs carry general and product liability; get a policy for Tava | You + broker | Yes | To do |
| 6 | Critical | Write Terms of Service, chef agreement, privacy policy, cancellation and allergy policy | You + lawyer | Yes | To do |
| 7 | Critical | Define the tasting: who tastes, a scoring rubric, paid or not | You | Yes | To do |
| 8 | Critical | Decide what proves a chef can cook around an allergy | You | Yes | Done (see Decisions) |
| 9 | High | Set up payments (Stripe Connect) and decide when cards are charged | You, then Claude builds | Before charging | To do |
| 10 | High | Form the business and register in San Francisco | You | Yes | To do |
| 11 | High | Set real prices and meal counts | You + pilot chefs | Yes | To do |
| 12 | High | Set up a support phone or text line and a response promise | You | Yes | To do |
| 13 | High | Buy a domain and verify it with Resend so sign-in emails reach everyone | You | Yes | To do |
| 14 | High | Turn on database backups | You | Before real bookings | To do |
| 15 | High | Recruit enough pilot chefs that every booking can have a backup | You | Yes | To do |
| 16 | High | Test with 5 people from your target group on their own phones | You | No | To do |
| 17 | Medium | Check the name "Tava" for trademark conflicts | You (+ lawyer) | No | To do |
| 18 | Medium | Get real chef and dish photos, with consent | You | No | To do |
| 19 | Medium | Decide whether written reviews can be shown publicly | You | No | In progress |
| 20 | Medium | Let guests see their matches before creating an account | Claude | No | Done |
| 21 | Medium | Add analytics events for the pilot funnel | Claude | No | Done |
| 22 | Critical | Find out who owes California sales tax on each visit; get a seller's permit if needed | You + CPA | Before charging | To do |
| 23 | High | Get an EIN, open a business bank account and set up bookkeeping | You | Before charging | To do |
| 24 | High | Plan 1099 reporting for chefs | You + CPA | No | To do |
| 25 | High | Write the incident plan: allergic reaction, injury, property damage, no chef available | You (+ lawyer, insurer) | Yes | To do |
| 26 | High | Set up a real support inbox on your domain | You | Yes | To do |
| 27 | High | Lock down every account with two-factor sign-in and a password manager | You | Yes | To do |
| 28 | Medium | Write a short data-breach plan | You + lawyer | No | To do |
| 29 | Critical | Review and merge PR #2 into main | You (Claude can merge when you ask) | Yes | To do |
| 30 | High | Watch what standby costs now that weekly plans include the backup guarantee | You | No | To do |
| 31 | Medium | Ask pilot chefs to set their usual week and keep their calendar current | You | No | To do |
| 32 | Medium | Revisit an allergy certificate if many allergy households sign up | You | No | To do |

## Backend & infra

| # | Priority | Task | Who | Blocks launch? | Status |
| --- | --- | --- | --- | --- | --- |
| 22 | Critical | Create the accounts: Cloudflare, Supabase, Resend, plus a domain | You; Claude configures after | Yes | To do |
| 1 | Critical | Create the production Supabase project and run schema.sql | You (account), Claude can guide | Yes | To do |
| 2 | Critical | Create Hyperdrive with caching turned off and put its id in wrangler.jsonc | You (account), Claude can guide | Yes | To do |
| 3 | Critical | Deploy the Worker with demo mode off, and set APP_URL, EMAIL_FROM and the Resend key | You (account), Claude can guide | Yes | To do |
| 4 | Critical | Create your ops account with SQL | You | Yes | To do |
| 5 | Critical | Turn on backups and test a restore | You | Before real bookings | To do |
| 6 | Critical | Build payments: Stripe Connect onboarding, checkout, webhooks, refunds, grocery true-up | Claude, after your decisions | Before charging | To do |
| 7 | Critical | Add legal pages and consent checkboxes | Claude, after lawyer text | Yes | To do |
| 8 | Critical | Connect the background-check vendor | Claude, after you pick a vendor | Yes | To do |
| 9 | Critical | Security review before real users | Claude (first pass); a paid test later | Yes | To do |
| 10 | High | Set up error monitoring and alerts | Claude; you choose where alerts go | Yes | To do |
| 11 | High | Check the scheduled jobs run in production | You + Claude | Yes | To do |
| 12 | High | Revisit the rate limit for shared networks | Claude | No | To do |
| 13 | High | Run the tests automatically on every pull request (CI) | Claude | No | To do |
| 14 | Medium | Set up a test copy (staging) for user testing | You (accounts) + Claude | Before user testing | To do |
| 15 | Medium | Move to numbered migrations | Claude | No | To do |
| 16 | Medium | Move photos to Cloudflare R2 before volume grows | Claude | No | To do |
| 17 | Medium | Data retention and account deletion | You decide; Claude builds | No | To do |
| 18 | Medium | Email preferences and unsubscribe | Claude | No | To do |
| 19 | Medium | Plan the first paid upgrade | You | No | To do |
| 20 | Medium | Check the production build's speed on a phone | Claude | No | To do |
| 21 | Medium | Test with a real screen reader | You or a tester | No | To do |
| 23 | Critical | Point the domain at the app, and set up email DNS (SPF, DKIM, DMARC) | You (registrar) + Claude | Yes | To do |
| 24 | High | Add bot protection to sign-up, sign-in and the quiz | Claude | Yes | To do |
| 25 | High | Show sales tax in every price once you know the rule | Claude, after Backlog #22 | Before charging | To do |
| 26 | High | Receipt photos for the grocery true-up | Claude | Before charging | To do |
| 27 | Medium | Link previews and search basics | Claude | No | To do |
| 28 | Medium | Test every email in Gmail, Outlook and iPhone Mail | Claude; you check on your phone | No | To do |
| 29 | Medium | Write a launch checklist and rollback plan | Claude can draft | Yes | To do |
| 30 | Medium | Calendar sync (iCal) for chefs | Claude | No | To do |
| 31 | Medium | Show "Calendar updated {date}" on public chef profiles | Claude | No | To do |
| 32 | Medium | Run the saved browser checks before each release (chef-app/tests/audit) | Claude | No | To do |
