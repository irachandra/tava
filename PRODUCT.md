# Tidy: household operations for service businesses

Updated October 21, 2026. Tidy is a working name. An established TIDY operates in an overlapping category; choose and check a distinct launch identity before investing in the brand.

## Product decision

The primary buyer is an owner or coordinator of a business that already manages recurring household-service visits and helpers. Tidy turns an existing household's request into an agreed scope, eligible assignment, reserved capacity and traceable visit record.

Services include cleaning, in-home meal preparation, laundry and household resets. The commercial hypothesis is that operators will pay to reduce coordination time and recover more visits when staffing changes. That hypothesis is unvalidated. The current implementation is a private software pilot with operator approval, not autonomous dispatch or a staffed household-service operation.

Proposed description: **Coordinate household requests, helper assignments and visit follow-through in one place.** See [INVESTOR_REVIEW.md](INVESTOR_REVIEW.md) for the critical assessment and evidence required.

## Buyer and users

| Role | Need | Current response |
| --- | --- | --- |
| Owner/coordinator: buyer and primary user | Keep household commitments with less manual coordination. | Request queue, declared capabilities, capacity checks, assignments, completion records and issue ownership. |
| Helper | Receive suitable work, understand instructions and report exceptions. | Operator-managed scheduling record. Worker accounts, invitations and direct communication are not implemented. |
| Household | Agree on scope, estimate and helper; understand changes. | Operator records contact details and approval. Managed contacts do not have accounts or receive confirmations. Existing authenticated customer booking remains secondary. |

Recruit businesses that manage ongoing visits. A staffing agency that only places workers may have little need for dispatch software. Validate that enough reachable operators fit the workflow; the number of households does not establish a B2B software market.

Operators bring their existing workers and clients. A national worker marketplace is outside this phase. Independent providers can use a workspace, but multi-worker businesses are the first buyer hypothesis. Rental turnover and public household acquisition are no longer equal priorities; legacy functionality remains for compatibility.

## Differentiation hypothesis

Example: “Prepare the agreed meals Wednesday, clean the kitchen and prioritize laundry within three hours.” The operator records a realistic, ordered task list and required service. A request requiring cooking uses meal preparation and a helper declared capable of that service. Household-reset capability does not imply cooking competence.

The advantage to test is lower total operator time per successfully fulfilled request, compared with the buyer's current method and competing tools. Additional categories, a dashboard and an AI label do not establish that advantage.

## Implemented coordination loop

1. Operations is the default landing view. Create a private workspace, enable services and set an hourly rate. Client self-booking is optional.
2. Add helpers, declare service capabilities and publish capacity. A declaration is not an assessment, credential or background check.
3. Record a private request: household contact/address, service, first date, reserved minutes, one/four-visit frequency, ordered tasks and instructions. Open requests support version-checked edits and closure.
4. Review eligible helpers with sufficient time and capability on every date. Continuity is preferred, with eligible company fallback on later dates. Travel, screening and household suitability remain operator reviews.
5. Record household agreement to scope, estimate and assignment before reserving. This is an operator attestation, not a household signature or a sent confirmation.
6. Recheck the estimate and all capacity, then reserve the entire plan atomically. Retries replay the same scheduled request. The task list becomes the completion checklist and visit instructions are snapshotted.
7. Manage visits through assignments, call-outs, status, checklists, protected photos, activity and separate service complaints. Capabilities apply to replacements and database guards prevent incompatible assignments or removal of capabilities required by active visits.

“Scheduled” in the request queue records conversion into reservations. The visits own subsequent rescheduling, cancellation and completion. A scheduled request is not proof of fulfillment. A completion checklist is the operator's record, not independent proof of customer satisfaction.

## Service and time boundaries

| Service | Scope |
| --- | --- |
| Cleaning | Managed requests use an agreed task list and reserved duration. Legacy customer booking retains room-based estimates. |
| In-home meal preparation | Agreed dishes, ingredients, dietary instructions, storage and kitchen cleanup. Groceries are separate arrangements. No off-site food marketplace, medical dietary advice or automatic ingredient substitutions. |
| Laundry | Agreed items and care instructions within a time budget. Unfinished or special-care items require follow-up. |
| Household reset | Prioritized everyday tasks such as dishes, tidying and linen changes. Cooking requires the meal-prep service and capability. |

Childcare, personal/clinical care, repairs and hazardous work are outside this pilot. Operators must establish suitability and appropriate screening and service standards before real service. The implementation does not perform those checks.

Managed visits reserve 60–480 minutes in 30-minute increments and 1–12 unique tasks. One availability block accepts one visit and retains unused time as a conservative buffer. There is no automatic routing, cuisine/language matching or credential evaluation. Completion currently requires every checklist item; partial completion and item-level exceptions need a dedicated workflow before broad operations.

## Commercial model and distribution hypotheses

Managed estimates equal operator hourly rate × reserved hours, with no platform booking fee, automatic recurring discount or cleaning add-ons. No money is collected. These estimates are not software billing.

Test an operator-paid subscription or subscription plus usage after measuring value and cost to serve. No price or paid tier is selected or implemented. The legacy optional customer-booking path retains its 10% pilot fee; that is not the proposed B2B revenue model.

Measure staff time saved, visits preserved, repeated use and paid continuation. Include setup, support, human review, integrations and future messaging/AI costs. Distinguish service value, operator revenue and Tidy revenue. Founder-led outreach and referrals are initial distribution hypotheses; no signed partners or repeatable acquisition channel are claimed.

## Competition

Public descriptions reviewed October 21, 2026; these are not independently verified quality measurements.

- [Care.com](https://www.care.com/housekeepers): household-worker discovery and related recruiting/services.
- [TIDY provider tools](https://www.tidy.com/pros) and [operations docs](https://www.tidy.com/docs/pm/getting-started): scheduling, provider communication, property context, payments and coordination. It is not merely a directory.
- [Jobber Receptionist](https://www.getjobber.com/features/ai-receptionist/): AI call handling and booking within an operations product.
- [BookingKoala](https://www.bookingkoala.com/features/): recurring schedules, capacity, assignments and worker tools.
- [Zingage](https://zingage.com/platform): operational reference for home-care agency coordination. Its automation, clinical capabilities, results and technical stack are not claims about this product.

## Validation and expansion gates

| Stage | Work | Evidence |
| --- | --- | --- |
| Buyer discovery | Observe at least five operators and compare existing tools on real workflows. | Frequent expensive pain, reachable buyer, usable schedule data and a buying trigger. |
| Four-week pilot | Three design partners use one request-to-reservation workflow. Measure baseline and actual handling time. | Correct assignments, recurring use, clear scope and accountable exceptions. |
| Commercial test | Ask operators to continue at a meaningful cost-justified price. | At least two of three choose paid continuation. This is an experiment threshold, not product-market fit. |
| Automation | Automate one frequent action after observing manual work; retain approval and escalation. | Less human time without increased errors or support burden. |
| Expansion | Add services/regions based on retained demand. | Repeatable onboarding, retained paying accounts and sustainable contribution. |

Provisional learning goals: 30% less coordination time on comparable requests, no unauthorized reservations or double bookings, and two paid continuations. These are proposed internal targets, not industry benchmarks. Report counts and results per operator; small samples do not establish rare-event reliability.

## Current limitations and launch prerequisites

This remains a private pilot using fictional details. AI, voice/SMS, live dispatch, customer invitations, worker accounts, multi-manager roles, screening, live payments and ongoing recurring billing are not implemented. Recurrence stops at four visits. Email queue/adapter code exists but is disabled pending configuration and real delivery verification; unattended processing and hosted recovery require activation/verification.

A paid deployment needs appropriate account access, live communications and consent, operating responsibilities, service/screening/food-handling procedures where applicable, payment arrangements, named support ownership, monitoring and hosted recovery. Requirements depend on launch location and operating model.

See [README.md](README.md) for implementation/checks, [OPERATIONS.md](OPERATIONS.md) for service configuration/recovery, and [INVESTOR_REVIEW.md](INVESTOR_REVIEW.md) for the investor critique.
