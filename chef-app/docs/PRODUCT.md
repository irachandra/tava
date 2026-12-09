# Tava: product

Updated Dec 6, 2026. Merges the original product document (Dec 2), the UX critiques (Dec 3–4) and
the decisions made since. "Tava" is a working name (change it in `lib/domain.mjs` → `BRAND`, plus the
logo files in `public/brand/`). Next steps live in [BACKLOG.md](BACKLOG.md); the look and voice in
[DESIGN_SYSTEM.md](DESIGN_SYSTEM.md).

## Summary

Tava is the personal chef service that never leaves a household without dinner: the same chef every
week, with help finding an eligible replacement if that chef calls out.

- **Customer:** busy, affluent San Francisco residents, especially younger tech workers who are too
  busy or unsure how to cook, already use meal-delivery services, and want a step up to fresh, healthy
  meals planned around their goals and cultural needs. The original product doc also named families
  and new parents.
- **Positioning:** reliability, not price. No competitor reviewed publicly promises a replacement chef.
- **Wedge:** Noe Valley, Glen Park and Bernal Heights (adjacent, so a backup can get anywhere in time),
  supply first, run as a hand-dispatched pilot of 15–25 households before scaling.
- **Status (Dec 6, 2026):** the app works locally and is tested (71 unit tests on two databases,
  browser journeys, accessibility checks). Payments, deployment, real chefs and legal review are not
  done. See BACKLOG.md.

## Market and competitors

SF demand looks real, but the space is crowded with small apps and no clear winner. The open gap is
reliability (backups), unbundled tiers and fast matching. Prior well-funded attempts (Kitchit,
Kitchensurfing, La Belle Assiette) didn't last, which points to disintermediation and operations, not
demand, as the hard part.

- **Demand:** the SpaceX IPO plus expected OpenAI and Anthropic listings are projected to create about
  12,000 new millionaires concentrated in San Francisco
  ([Quartz](https://qz.com/tech-ipo-wealth-geographic-concentration-bay-area-071626)). OpenAI has
  pushed its listing to 2027
  ([SF Standard](https://sfstandard.com/pacific-standard-time/2026/10/14/pst-anthropic-openai-ipos-sf-wealth/)).
- **Market size:** IBISWorld puts US personal chef services at about $4.5B in 2026, roughly flat since
  2019 ([IBISWorld](https://www.ibisworld.com/united-states/industry/personal-chef-services/6363/)).
  Other estimates disagree widely; treat all as approximate.

Competitors, from public pages read Dec 2–4, 2026 (verify before relying on any of it):

| Competitor | Model | Price shown | Groceries | Allergies | Chef cancels |
| --- | --- | --- | --- | --- | --- |
| **Tava** | Chef cooks in your kitchen; trial, then weekly | Before an account: per visit and per meal, groceries estimated in | Chef shops (estimate, then receipts) or you shop | Hard filter; dishes with a listed allergen blocked; claims labeled chef-reported | Best-effort replacement at the same price on all visits |
| [Viva Chefs](https://www.vivachefs.com/faqs) | Chef cooks in your kitchen; Bay Area since 2024 | Profiles show "Starting at" per visit; its SF meal-prep page quotes after a request | You buy from an app list by default; some chefs shop for a fee | Discuss when booking | Full refund; no replacement chef stated |
| Sous | Chef cooks in your kitchen | Not confirmed | Chef shops | Not confirmed | Not confirmed |
| HeadChef | Weekly in-home meal prep | "$40/hour" ([App Store](https://apps.apple.com/us/app/headchef/id1505392879)) | Chef brings groceries | Not confirmed | Not confirmed; listing from 2023, may be inactive |
| [Take a Chef](https://helpcenter.takeachef.com/cancellation-policy-for-chefs) | Event-focused global marketplace | Per event | Chef | Customer picks restrictions; chef plans around them | Chef must arrange a substitute; support steps in after |
| [yhangry](https://www.caplight.com/company/yhangry) | UK's largest chef marketplace, events | – | – | – | Public reviews report last-minute cancellations; US launch reported Feb 2026 (unverified) |
| [Cozymeal](https://www.cozymeal.com/bay-area/personal-chefs) | Fixed-menu chef experiences, Bay Area since 2014 | Per experience | – | – | n/a (events) |
| [Factor](https://www.factor75.com/about/faq?search=1) | Prepared meals shipped weekly | ZIP code first; $12.49 (10 meals) to $10.99 (18 meals) per serving | Included | No official policy found | n/a |
| [CookUnity](https://www.cookunity.com/lp/cookunity-cost) | Chef-made meals shipped weekly | ZIP code first; per meal, 4–16 a week | Included | Labels allergens but [can't guarantee against cross-contact](https://support.cookunity.com/hc/en-us/articles/53135306074139-I-have-an-allergy-is-CookUnity-safe-to-eat) | n/a |

**Sources disagree on Sous.** The Dec 2 doc described [sous.so](https://www.sous.so) as covering SF
(including Pacific Heights and Noe Valley) at $258–$282 per meal-prep session plus groceries, paying
chefs $45–$55/hr ([Culinary Agents](https://culinaryagents.com/jobs/731350-Personal-Chef)). The Dec 4
review found a Sous app launched in Chicago in 2024
([ZipRecruiter](https://www.ziprecruiter.com/co/Sous-%7C-Chicago),
[App Store](https://apps.apple.com/us/app/-/id6476984130)). They may be different companies; check
before citing either.

What to take from them:
- **Copy:** Viva charges the card only once a chef accepts (use in payment design, BACKLOG #9). Viva
  rewards committing (10% off repeat weekly); Tava's answer is best-effort replacement coverage and continuity across visits. CookUnity's plain allergy statement (BACKLOG #33).
- **Avoid:** ZIP-code gates before any price (Factor, CookUnity) and quote-after-request (Viva's SF
  page). Tava shows prices to guests; keep it.
- **Beat:** the backup chef (no one else states it; lead with it on trial and plan screens) and price
  honesty against delivery. Tava's about $37.75 a meal for 2 (groceries included, estimate, Dec 4
  prices) is about 3.0–3.4× Factor's per-serving price before Factor's shipping. Say what the extra buys
  (fresh, cooked in your kitchen, around your goals) and show the per-meal figure people compare.

## Users and service tiers

Three roles share one app.

| Role | Main need | What the app gives them |
| --- | --- | --- |
| Household | Good food every week without managing a chef; never stranded by a cancellation | Quiz and matching with reasons, prices before an account, trial then weekly or biweekly plan, menu approval, playbook, named backup, grocery true-up |
| Chef | Steady recurring clients, less admin, paid for being on call | Schedule, availability calendar, menus from their own dishes, receipts, safety checklist, portfolio, paid standby blocks |
| Operator (you) | Keep every visit covered and every issue owned | Coverage board, backup ladder, issue queue, chef vetting, standby roster, waitlist demand, pilot funnel |

Tiers unbundle the service. **All prices are pilot hypotheses**, set in `lib/domain.mjs` (`TIERS`,
`FEE_RATE`, `RELIABILITY_FEE`). Labor is the chef's own hourly rate times the tier's hours.

| Tier | What the chef does | Hours | Grocery estimate if the chef shops | Meals per person |
| --- | --- | --- | --- | --- |
| Ingredient prep | Wash, chop, marinate and portion; household cooks | 2 | $25 per person | – |
| Weekly meal prep | Plan, cook and pack the week's meals; clean up | 4 | $45 per person | 5 |
| Meal prep + dinner | Weekly meal prep plus one served dinner | 6 | $60 per person | 6 |
| Dinner or event | Cook and serve a dinner for guests | 5 | $40 per guest | 1 |

Groceries are an add-on: the chef shops (adds 1 hour) or the household provides ingredients. Plus a 15%
platform fee on labor. Tava looks for an eligible replacement on all visits at no extra charge, based on availability.

## Core product

The promise is continuity: one chef who learns the household, a backup who already knows it, and money
handled so nobody chases receipts.

- **Matching.** Hard filters first: the chef serves the neighborhood, offers the tier, and handles every
  household allergy and diet (as the chef reports it). Then a transparent 0–10 fit score with reasons
  (cuisine overlap, dishes verified from real visits, completed visits, cancellations, rating, budget).
  Guests can take the quiz and see priced matches without an account.
- **Trial, then plan.** A one-time trial visit, then a weekly or biweekly plan. After the trial the
  household is asked to keep the same chef at the same day and time. The first four visits are checked
  against the chef's calendar and saved together; a scheduler keeps four visits booked ahead.
- **Availability calendar.** Chefs set a usual week, then tap or drag days on a month view to mark them
  off or add hours. Days with a booked visit keep their hours. A "My calendar is up to date" button
  records when they last checked.
- **Household playbook.** Favorites, things to avoid and kitchen notes, written by the household and its
  chefs. Any covering chef reads it first. Highly rated dishes become favorites automatically.
- **Menu approval.** The chef proposes dishes from their own list. A dish containing a household
  allergen is blocked outright; diet mismatches are flagged. "Other" allergies typed by the household
  must be confirmed by the chef before proposing. Changing allergies sends upcoming menus back for review.
  Inside 24 hours without approval, the chef cooks from playbook favorites.
- **Groceries.** A deposit is held at booking when the chef shops; receipts are entered during the visit
  and the difference is trued up after.
- **Portfolio and feed.** With the household's consent, rated dishes become posts on the chef's
  portfolio and the public feed. Review quotes show with consent: rating, neighborhood and month, never
  a name.
- **Backup ladder.** When a chef calls out, or a plan visit has no primary capacity, the system asks, in
  order: (1) the household's **named backup**, (2) a **standby chef** on paid standby (recurring plan visits with standby coverage), (3) any **available chef** who fits. Nobody is assigned until they accept, and the
  household's price doesn't change. (4) If no one accepts, the household chooses a full refund or "keep
  looking", and the operator gets a high-priority coverage issue.

## Decisions made

- **Allergies (Dec 5):** handled between the chef and the household, as on Take a Chef. No allergy
  certificate for the pilot; revisit if many allergy households sign up. The Terms must say Tava
  doesn't verify chefs' allergy claims.
- **Pilot replacement policy (Dec 9):** Tava looks for an eligible replacement at the original price.
  Coverage depends on availability. Trials and recurring plans have no separate backup charge.
- **Allergy-sensitive menus (Dec 9):** households can approve in-app or directly by phone, text, or
  in person. Chefs record direct approval and confirm they discussed the current allergies before advancing.
- **Pilot goal (Dec 4):** trial → weekly plan is the main measure, with booked trials alongside.
- **Brand color rule (Dec 4):** beet (deep red) is for allergy and food-safety alerts only.
- **Default household size (Dec 4):** browse prices assume 2 people until someone says otherwise.
- **Chef visit page (Dec 4):** chefs see what they earn, not the household's full breakdown.
- **Feed:** a nice-to-have, not a pilot priority.

## Go-to-market

Win by running a few neighborhoods better than anyone, not by out-building competitors citywide.

1. **Start dense.** Launch only in Noe Valley, Glen Park and Bernal Heights. Everyone else joins a
   waitlist that shows where to expand next.
2. **Win chefs first.** Pitch steady recurring clients, paid standby shifts, and tools chefs can use for
   clients they already have. Recruit from restaurant layoffs: Vine Hospitality closed its Bay Area
   restaurants in mid-2026 after closures of Shuggie's, Anomaly and Bar Brucato
   ([SFist](https://sfist.com/2026/06/22/32-year-old-restaurant-group-behind-left-bank-and-lb-steakhouse/)).
   Chefs apply at `/cook`.
3. **Run it by hand.** 15–25 households for 8–12 weeks, with you or an SF operator dispatching from the
   ops board. Measure before automating or expanding.
4. **Go where busy, wealthy people already ask for help:** AI-company employee Slack groups and parent
   resource groups, neighborhood groups, postpartum doulas and night nurses, household managers and
   building concierges, chefs' own Instagram and TikTok link-in-bio pages.
5. **Build the moat as you go:** the household playbook (switching means starting over), the local
   backup network (density takes time to copy), and chefs running their business on the tool.

Don't: launch citywide, compete on the cheapest price, build a general food social network before the
marketplace works, or ship native apps before the pilot proves retention.

## Business model

Revenue is the 15% fee on chef labor. That fee is a hypothesis. Example, computed from the current code (`quote()` in `lib/domain.mjs`): the seeded
Park-Rivera plan (4 people, weekly meal prep, chef at $52/hr, chef shops) is $260 labor + $39 fee + $180
grocery estimate = **$479 per weekly-plan visit** at the same estimated price for a trial. Tava keeps $39
of a plan visit before payment processing, standby pay and support, so contribution per visit is still
unknown.

## Pilot metrics

The app already records the events (`landing_view`, `quiz_start`, `quiz_complete`, `matches_view`,
`booking_sheet_open`, `signup_complete`, `cook_page_view`, `chef_apply_start` and others) and the ops
board shows independent activity counts, 14-day trial conversion and coverage outcomes. Track incident-level backup fill and week-eight retention manually in the first cohort. Targets are proposals to agree before the
pilot; there's no cited benchmark for a pilot this size, and small numbers swing a lot.

| Measure | How it's calculated | Proposed target / watch for |
| --- | --- | --- |
| **Trial → weekly plan** (main goal) | Completed trials that start a plan within 14 days ÷ completed trials | Drops two weeks running |
| Booked trials per week | Trial visits created per week | Falls while traffic holds |
| Quiz completion | `quiz_complete` ÷ `quiz_start` | Many start, few finish |
| Matches → booking sheet | `booking_sheet_open` ÷ `matches_view` | People see prices and leave |
| Backup fill rate | Call-outs covered by a confirmed chef ÷ call-outs | 90%+; any unfilled call-out means the promise broke |
| Week-8 retention | Plans still active 8 weeks after starting | 60%+ |
| Chef call-out rate | Call-outs ÷ visits | Under 5% (drives standby cost) |
| Households going direct | Tracked by hand | Under 10% |
| Average rating | Visit ratings | 4.5+ |
| Contribution per visit after standby pay | Tracked by hand | Positive by week 12 |
| Allergy or safety reports | Issues filed via "Report it now" | Any: read each the same day |
| Grocery disputes | Disputed overages ÷ visits where the chef shopped | Rising: require receipt photos |

Also watch the chef side: `cook_page_view` → `chef_apply_start` → chefs approved. The backup promise
needs at least two active chefs per area and service.

## Risks

| Risk | Why | Response |
| --- | --- | --- |
| California worker classification (AB5) | Chefs aren't named in the referral-agency exemption ([Labor Code § 2777](https://california.public.law/codes/labor_code_section_2777)); paid standby and dispatch look more like employment | Employment lawyer review before any paid booking (BACKLOG #1). Not legal advice. |
| Allergy and food-safety liability | A covering chef cooks for a household they haven't met | Allergen filter, menu block and "other allergy" confirmation are built; Terms, insurance and food handler cards still needed |
| Remote operations | You're in Virginia; the pilot needs in-person recruiting, tastings and dispatch | An SF operator or partner |
| Households and chefs going direct | Once a pairing works, the fee is easy to skip | Value that stays on the platform: replacement search, playbook, grocery handling, chef tools |
| Standby cost | Paying chefs to be on call before revenue covers it; now also funded from the fee on plans | Track from pilot call-out data (BACKLOG #30) |
| Competitor response | Viva Chefs is in the Bay Area with the same model | Neighborhood density and a reliability record |

Open decisions: who runs SF operations, chef pay and standby rates, the real fee and prices, the
cancellation policy, and which button leads on a match (BACKLOG #34).

## Where the code is

- Repo `irachandra/tava`, app in `chef-app/`. Run locally: `npm run db -- --fresh`, then `npm run dev`
  (see `chef-app/README.md`). Deploy guide: `chef-app/DEPLOY.md`.
- Stack: Next.js (via vinext/Vite) and React 19 on Cloudflare Workers; Postgres (Supabase) via
  Hyperdrive; PGlite locally.
- Prices and brand: `lib/domain.mjs`. Business logic: `lib/server/services.mjs`. Schema:
  `lib/server/schema.sql`.
- Tests: `npm test` (and `TEST_DRIVER=postgres npm test`), `python3 tests/e2e/journeys.py`, browser
  audit scripts in `tests/audit/`.
- The repo's top-level README, PRODUCT.md and OPERATIONS.md describe the older Tidy cleaning pilot, not
  Tava.
