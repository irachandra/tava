# Tidy product vision and direction

Updated October 21, 2026. Tidy is a working name. The current product is a private pilot; the launch market and commercial terms are still open.

Tidy helps households and rental hosts book reliable cleaning with an upfront total and a real available arrival time. Independent cleaners and cleaning companies share one marketplace. Providers also get the tools to manage availability, assignments, coverage problems, and evidence that a visit was completed.

The product combines service discovery with the operational follow-through needed to make the booking work. A successful experience ends with a completed clean and an easy repeat booking. See the [technical README](README.md) for the implementation, local setup, verification, and detailed pilot limits.

## Who it serves

| User | Main need | Product response |
| --- | --- | --- |
| Household | Know the scope, price, and who is coming; reuse a trusted provider. | Comparable listings, clear inclusions, saved homes, visit updates, and rebooking. |
| Rental host | Finish the clean between guests and know the property is ready. | Guest windows, reusable property instructions, turnover checklist, and completion photos. |
| Independent cleaner | Receive suitable bookings without maintaining a separate scheduling system. | One cleaner profile, published availability, a visit list, and simple completion tools. |
| Cleaning company manager | Fill team capacity and resolve changes without losing track of the customer promise. | Team records, scheduling, assignments, coverage review, and visit history. |

Households and rental hosts have equal product priority. Both provider types are supported from the start. Actual acquisition should begin in one compact service area so availability and repeat demand can be tested together.

## Decisions and open choices

| Topic | Current direction |
| --- | --- |
| Booking | Show the total price and let the customer reserve eligible availability immediately. |
| Independent providers | The customer books the independent cleaner directly. |
| Company providers | The customer books the company; it assigns one cleaner per visit. Prefer continuity when capacity allows. A favorite-cleaner request is not a guarantee. |
| Services | Standard cleaning, deep cleaning, and rental turnover, with explicit add-ons and exclusions. |
| Repeat visits | The pilot reserves four weekly or biweekly visits. Indefinite recurring service and billing remain future work. |
| Geography | San Francisco or Northern Virginia remains a launch choice. Demo coverage is San Francisco and Arlington/Alexandria, not all of Northern Virginia. |
| Platform | Responsive browser app with home-screen installation support. Native iOS and Android apps are outside the current scope. |
| External services | Payments and external messages stay disabled until accounts and the associated workflows are ready. |

## Reference products and what we adapt

These are references for interaction patterns and product thinking. Tidy has its own interface and business rules; their policies, claims, and technology choices do not automatically apply here.

| Reference | Public product pattern | Application to Tidy |
| --- | --- | --- |
| [Rover](https://www.rover.com/pl/en/) | Service/location search, provider profiles and reviews, and a clear path to booking and payment. | Help customers evaluate who will enter their home and build a relationship through repeat bookings. Verification, real reviews, and payment protection require actual operations before Tidy can promise them. |
| [Taskrabbit cleaning](https://www.taskrabbit.com/services/cleaning/house-cleaning) | Describe the task, compare providers by skills/reviews/price, and communicate details. | Make cleaning scope, property details, supply expectations, and exclusions clear. Tidy's chosen flow uses an upfront total and eligible slots to reduce negotiation for supported work. |
| [Zingage platform](https://zingage.com/platform) | Home-care agency operations spanning scheduling, call-outs, communication, and staff engagement. | Give cleaning companies a useful operations workspace alongside customer acquisition. The pilot uses explicit rules and manager actions; autonomous outreach and voice agents are not implemented. |
| [Zingage coordinator timeline](https://engineering.zingage.com/the-timeline-we-owed-our-coordinators/) | Group repetitive events, reveal detail on demand, and make issue state visible. | Show who acted and when; group repeated checklist/photo activity; keep unresolved issues and the next action easy to find. |

Zingage is an operational reference for home-care agencies. Rover and Taskrabbit are marketplace references. This comparison describes product patterns, not a verified reconstruction of any company's private software stack.

## The core journeys

### Customer

1. Enter service-area ZIP, cleaning type, property size, desired date, and frequency.
2. Compare independent cleaners and companies by total price, availability, scope, and profile information.
3. Select an arrival, add property instructions or a saved property, and review the complete booking. Rental turnover must fit the guest window. A repeat plan must have capacity for every visit.
4. Follow the assignment and visit status; reschedule or cancel an individual visit when eligible; report a service issue when needed.
5. Review the checklist, photos, and activity after completion, then rebook using a fresh quote.

### Provider

1. Create a draft profile, add cleaner records and availability, then publish.
2. Review upcoming visits, today's work, and open issues.
3. Manage assignments. A call-out blocks the original availability and opens a coverage issue; the manager chooses an eligible replacement.
4. Update visit status, save the checklist, add optional completion photos, and complete the visit.
5. Resolve customer service issues explicitly. Replacing a cleaner does not by itself resolve a separate complaint about the service.

Cleaner records currently support scheduling. They are not worker accounts, and the provider owner performs these actions.

## Experience principles

- Keep the total price, reserved duration, scope, and assignment policy visible before confirmation.
- Reserve actual capacity. Never turn sample listings into fake availability or promise continuity the schedule cannot support.
- Reuse property details while preserving what was agreed for each existing visit.
- Give each role a clear next action. Customers manage their booking; providers manage dispatch and completion.
- Make interruptions recoverable: explain changed quotes, preserve valid choices when going back, and show issues until resolved.
- Use trust claims only when they are backed by real verification, reviews, support, or coverage.

## Business model and validation

The pilot calculates a customer-side fee of 10% on cleaning plus add-ons. It collects no money. The fee, cleaning estimates, durations, and repeat discounts are hypotheses to test with providers and customers, rather than validated unit economics.

The first commercial hypothesis is revenue from completed marketplace bookings. A company subscription for additional operations tools could be explored later; no subscription tier or additional provider commission is decided. Customers and providers need a reason to keep repeat work on the platform: convenient scheduling, reliable records, useful support, and eventually payment handling.

Measure the full path from a search to a completed visit and a repeat booking. Track eligible search results, booking conversion, provider acceptance of the operating model, on-time completion, cancellations, coverage failures, issue resolution time, and provider retention. Test household cleaning and rental turnover separately so one does not hide problems in the other.

For money decisions, distinguish booking value from Tidy revenue. Calculate contribution per completed visit after payment costs, refunds or credits funded by Tidy, support, incentives, and other variable costs. Then compare customer acquisition cost with contribution across repeat visits. There is no validated revenue forecast or profitability claim yet.

## What exists and what blocks launch

The private pilot includes discovery, quotes, capacity checks, reservations, four-visit plans, saved properties, provider onboarding, team scheduling, coverage review, checklists, protected photos, and visit history. It now also includes a notification inbox and tracked email queue, support ownership/priorities/history, account-scoped diagnostics, abuse limits, and an isolated multi-account rehearsal with local database/photo recovery. The [README](README.md) is the detailed inventory; [OPERATIONS.md](OPERATIONS.md) covers service configuration and recovery.

Before accepting paid public bookings, the product needs:

- Public customer identity, worker access, and appropriate company roles.
- Customer checkout, provider onboarding and payouts, payment reconciliation, refunds, and cancellation terms that match the implementation.
- Real providers with confirmed service areas, supplies, scope, pricing, capacity, and verification procedures.
- Activation and real-recipient verification of the implemented email transport, plus a verified unattended processor for reminders and retries. SMS is an optional additional channel.
- An owned support process for no-shows, quality issues, disputes, and damage, with truthful customer-facing policies.
- Address and travel validation, operator alerting, verified hosted recovery access, and operating checks using real pilot conditions. Local recovery and application diagnostics are implemented and rehearsed.

The current demonstration permits status changes ahead of a visit, uses illustrative profiles/reviews, and has no live dispatch or external support delivery. Use fictional customer details during testing.

## Technical direction

Today the UI uses HTML, CSS, and JavaScript modules, backed by a TypeScript API on Vinext and Cloudflare Workers. Managed Sites hosting supplies identity, D1 storage for application records, and R2 for protected photos. This implementation does not use Supabase or FastAPI.

A previously discussed production option is Next.js/React/TypeScript with Supabase for Postgres, authentication, and storage, plus durable background jobs. That migration has not been implemented or selected as a launch requirement. FastAPI should have a concrete Python workload before adding another service. Choose changes against product requirements, operational cost, and migration effort; similarity to a reference company's stack is not a product goal.

## Roadmap and next steps

The private pilot is implemented. The stages below are proposed next steps, not completed work or dated delivery commitments.

| Stage | Work | Completion evidence |
| --- | --- | --- |
| 1. Validate the service | Choose one initial service area and recruit real independent cleaners and companies. Validate scope, durations, prices, supplies, and assignment policy with both customer groups. | Participating providers confirm the offer and capacity; the launch area and commercial assumptions are recorded. |
| 2. Test the full workflow | Automated separate-account booking, recurrence, coverage, support, photo access, and local recovery rehearsals pass. Next, observe real participants using the journeys and instrument search-to-repeat-booking conversion. | Participants complete the core journeys; automated checks remain green; observed issues are tracked. |
| 3. Prepare paid operations | Support workflow, tracked notification queue/email adapter, diagnostics, request limits, and local recovery tests are implemented. Connect email, activate unattended processing, verify hosted recovery, and name operators. Public identity/roles and payments/payouts remain separate implementation work after commercial choices. | Real-recipient delivery, payments/refunds, access boundaries, and hosted incident recovery work end to end; support has a named operator. |
| 4. Run a controlled paid pilot | Open only the validated service area with confirmed provider capacity. Review completion reliability, repeat usage, provider retention, issues, and contribution economics. | Real bookings produce enough evidence to decide what to improve, pause, or expand; thresholds are agreed before expansion. |
| 5. Expand selectively | Consider more neighborhoods, ongoing recurring billing, deeper company tools, and automation where measured demand supports them. | Each addition has a demonstrated customer or provider need and an operating model that can support it. |

Outstanding founder choices are the launch area, the first acquisition channel, the fee structure, provider admission standards, and who owns day-to-day support. The longer-term vision can serve both customer segments while the first operating experiment stays geographically focused.
