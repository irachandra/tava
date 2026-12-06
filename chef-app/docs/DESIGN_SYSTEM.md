# Tava: design system

Updated Dec 6, 2026. Merges the "Tidy Chef" design system (Dec 3) with the changes since: the rename to
Tava and the round-2 UX fixes. **The code is the source of truth**: colors and spacing in
`app/styles/tokens.css`, components in `app/styles/components.css` and `components/ui.tsx`, logos in
`public/brand/`, fonts in `public/fonts/`. If this file and the code disagree, the code wins; fix this
file.

**Same chef every week. A backup when they can't.**

Tava matches San Francisco households with a vetted personal chef who comes every week, and keeps a
second, pre-briefed chef ready when the first can't make it. The brand has one job: make handing over
your kitchen, your keys and your allergies feel safe, and make dinner something to look forward to.
Food leads; the brand frames it.

"Tava" is a working name. Write it **Tava** in sentences. It lives in one constant (`BRAND` in
`lib/domain.mjs`) so it can change.

## The promise, in the product

Every screen should make one of these visible, not just claim it:

1. **Same chef.** Lead with the chef's own food and repeat households, not stock photos or slogans.
2. **A real backup.** Show who the backup is and exactly where a cover request stands. Never say
   "confirmed" before a chef accepts.
3. **Careful with allergies.** Allergens are named, checked and shown with a word and an icon, every
   time. Chefs' allergy claims are labeled "chef-reported"; only checks ops actually did get a
   verified badge.
4. **Honest money.** One price per visit, the breakdown one tap away, what any change costs said up
   front.

## Voice

Warm, plain and specific, like a good neighbor who happens to run a kitchen. Short sentences. "You" for
the household, first names for chefs, "we" for Tava.

| Do | Don't |
| --- | --- |
| Maya can't make Tuesday. We're asking your pre-briefed backup now. | Unfortunately, your booking has encountered an issue. |
| Marcus is cooking on Tuesday. Same price. | Great news! 🎉 Your backup is all set! |
| Tahini roasted carrots contains sesame. | Allergen issue detected. |
| No charge unless a chef is confirmed. | Fees may apply. |
| Start weekly plan | Submit |

- Sentence case everywhere, including buttons and headings. Uppercase only in caption badges.
- Numerals for numbers; money as `$319`, not `$319.00`, unless cents matter; times in San Francisco time
  as `9am`, `10:30am`.
- No emoji in product copy. No exclamation marks about money, safety or a missed visit.
- Allergy and safety copy is never playful, never abbreviated, and always names the dish and the
  allergen.

## Logo

Files in `public/brand/`: `tava-logo.svg` (light grounds), `tava-logo-reversed.svg` (fig and dark-theme
grounds), `tava-mark.svg` (the mark alone: avatars, favicons, spaces under 120px), `tava-app-icon.svg`
(1024px app icon). All are single-file SVGs with fixed colors.

- The mark is a plate with a smaller side plate at two o'clock: your chef, and the backup right behind
  them.
- Clear space at least the side plate's height. Minimum width 120px for the lockup, 24px for the mark.
- Never recolor, outline, rotate or add effects, and never put it on a photo without a solid band.

## Color

Values from `app/styles/tokens.css` (light / dark theme).

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `surface-100` | #fbf7f1 | #1a1714 | Page ground |
| `surface-200` | #f3ece1 | #221e1a | Sunk panels, filters, neutral photo tiles |
| `surface-300` | #ffffff | #2b2621 | Raised cards |
| `ink` | #22201d | #f3ece3 | Text; also non-allergy alerts and danger buttons |
| `ink-muted` | #655d54 | #b5aa9d | Secondary text |
| `line` / `line-strong` | #e6dccd / #8c7f6e | #3a332c / #85796c | Decorative borders / borders people must find (inputs, chips) |
| `brand` | #d9482b | #e8603f | Tomato: logo and large color blocks |
| `brand-strong` | #b53a1f | #f07a5c | Primary buttons, selected states, links, brand text under 24px (`on-brand` on top) |
| `fig` | #3e2638 | #6b4462 | Deep hero bands, app icon (`on-fig` text); `fig-text` for page titles |
| `saffron` | #f2b33d | #f2b33d | Stars and the mid fit-score band only (`on-saffron` text) |
| `basil` | #2f6b4f | #6dbb92 | Confirmed, verified, done |
| `amber-text` | #7a5100 | #f2b33d | Waiting |
| `beet` | #a3193f | #f27396 | **Allergy and food-safety alerts only** |
| `focus` | #22201d | #f3ece3 | Focus ring |

- Ground pages in `surface-100`, raise cards on `surface-300` with `shadow-card`, sink side panels into
  `surface-200`.
- One primary (brand-strong) action per view.
- Status colors mean one thing each, each paired with its `-tint` ground for banners, and every status
  also carries a word and an icon. **Beet is reserved for allergies and food safety** (decided Dec 4):
  other problems, such as an unfilled backup or a danger button, use `ink`.
- Every text pair meets 4.5:1 in both themes, and every control border and focus ring 3:1. Check any
  new pair before using it.

## Type

Fraunces (headlines) and Figtree (everything else), both variable fonts under the SIL Open Font
License, in `public/fonts/` with their licenses. Classes in `tokens.css`:

| Style | Font | Size / line | Use |
| --- | --- | --- | --- |
| `t-display-xl` | Fraunces 600, opsz 96 | 52/56, −1px | Marketing hero only, one per page |
| `t-display` | Fraunces 600, opsz 72 | 34/40, −0.5px | Page titles (h1), in `fig-text` |
| `t-title` | Fraunces 600, opsz 48 | 24/30, −0.3px | Chef names, modal and section titles |
| `t-price` | Fraunces 600, opsz 36 | 22/26 | The one headline price on a card or quote |
| `t-heading` | Figtree 700 | 17/24 | Card and group headings |
| `t-body` | Figtree 400 | 16/24 | Running text |
| `t-body-sm` | Figtree 400 | 14/20 | Secondary text |
| `t-label` | Figtree 650 | 14/20 | Form labels, buttons |
| `t-caption` | Figtree 600 | 12/16, +0.4px | Badges, small captions |
| `t-numeral` | Figtree 800 | 18/20 | Counts and stats |

Fraunces is for names, titles and the headline price, never running text or buttons. Keep each style's
optical size (`opsz`).

## Space, shape and depth

- Spacing: `space-1` 4px, `space-2` 8px, `space-3` 12px, `space-4` 16px, `space-5` 24px, `space-6`
  32px, `space-7` 48px. Cards pad `space-4` on phones and `space-5` from 760px; cards in a list sit
  `space-4` apart.
- Radius: `radius-sm` 8px (inputs), `radius-md` 14px (cards, banners, photos), `radius-lg` 24px
  (sheets, modals), `radius-pill` for buttons, chips, badges and the fit score.
- Depth is quiet: `shadow-card` on raised cards, `shadow-pop` only for modals, sheets and toasts. No
  other shadows, no gradients.
- Touch targets at least 44px on touch screens.

## Components

Class names as used in the code.

- **Button** (`tc-btn tc-btn--primary|secondary|quiet|danger|allergy`, `tc-btn--sm` in dense rows). One
  primary per view, the step that moves the booking forward ("Start weekly plan", "Approve menu").
  Secondary for the alternative ("Book one trial"). Quiet for low-stakes links inside cards. Danger (ink)
  only for actions that hurt someone else's plans (calling out, ending a plan, cancelling inside 48
  hours), always with a confirm sheet that says the consequence. Allergy (beet) only for allergy actions.
  Labels are verbs, never "Submit" or "OK".
- **Chef card.** Photos of food the chef really cooked lead (neutral tiles until they have some, never
  stock), then name, rate, neighborhood, rating, fit score, up to 2 badges, up to 3 reasons, openings
  and one per-visit price, with groceries mentioned once below it. The breakdown lives in the details
  sheet. One per row on phones, two from 760px. There is no "Best match" pill (removed in round 2); the
  brand badge only marks "The chef you picked".
- **Fit score** (`tc-fit tc-fit--high|mid|low`). One number 0–10 in a bubble with a word: 8.5+ "Great
  fit" (basil), 6.5–8.4 "Good fit" (saffron), under 6.5 "Possible" (outlined). Reasons sit beside it.
  Never shown for an ineligible chef: allergies and diets are filters, not points.
- **Trust badge** (`tc-badge`, `--neutral`, `--brand`). A short verified fact with an icon. Basil only
  for what ops checked or the platform counted (background check, tasting passed, food handler card,
  repeat households). Chef-reported allergy handling is a neutral badge: "Handles N allergies
  (chef-reported)". At most 4 on a card.
- **Slot chips** (`tc-slots` group of `tc-slot` buttons with `aria-pressed`). Weekday and time, date
  below. One pressed per chef; the first by default so booking takes one tap.
- **Backup status** (`tc-status--waiting|confirmed|unfilled`). Waiting: "Finding your backup chef".
  Confirmed only after a chef accepts: "Marcus is cooking on Tuesday". Unfilled (ink, `role="alert"`):
  "We couldn't confirm a backup chef" with exactly two actions, "Full refund" and "Keep looking". Always
  say what it costs; don't blame the chef by name.
- **Allergen chips and alert** (`tc-allergen`, `--safe`, `--conflict`; `tc-alert--allergy`). Every
  conflict has the word, the icon and the color. Name the dish and allergen. The alert blocks the action
  it's about until the cause is fixed. Non-allergy alerts use plain `tc-alert` (ink).
- **Visit progress** (`tc-steps`): Booked, Menu approved, Shopping (or Prep), Cooking, Done. Pair with
  the step in words; hide for cancelled visits.
- **Availability calendar** (`cal-grid`, `cal-day--free|partly|booked|off|past`). Month grid starting
  Monday, legend above, tap or drag to select, Enter/Space on keyboard, actions below the grid. Each day
  is a button whose name includes the full date and its hours or visits.

## Imagery

- Real food from verified visits, on the household's own counters and plates, from above or a low
  three-quarter angle in daylight. Chefs' hands at work are welcome.
- Never a household's faces, address or anything that identifies their home.
- No stock photos of chefs or families. Photos in `radius-md` frames; never text on a photo.

## Icons

Lucide, outline, `stroke-width` 1.75 at 18px (`tc-icon`) and 2 at 14px (`tc-icon-sm`), in
`currentColor`. Icons sit beside a word unless the button has an accessible name. Core set:
`shield-check` (vetted), `badge-check` (food handler card), `leaf` (allergies, chef-reported),
`repeat-2` (households rebook),
`user-round-check` (backup confirmed), `hourglass` (waiting), `triangle-alert` (conflicts), `check`
(reasons, safe), `utensils-crossed` (dish placeholder), `star` (ratings), `calendar-days` and `clock`
(scheduling).

## Motion, focus and states

- 150–200ms ease-out for state changes, 250ms for sheets. No bouncing, no confetti. Respect
  `prefers-reduced-motion`: drop every transition except opacity.
- Every interactive element shows a 2px solid `focus` ring with a 2px offset.
- Disabled controls drop to 45% opacity and say why nearby ("Pick an opening first").
- Loading uses words ("Finding chefs…"), not spinners alone. Network errors say what happened in plain
  words.

## What we borrowed, and from whom

Principles only; nothing copies another company's brand.

- **Marketplaces like Rover and Airbnb:** the brand frames the provider. Trust is shown, not claimed:
  checks as badges, verified reviews, a trial visit before committing, photo updates, repeat bookings as
  the strongest signal, and a color-coded availability calendar with a "calendar is up to date" date.
- **List-and-score apps like Beli:** one clear score in a colored bubble, a personal list as the habit
  (the household's favorite dishes in their playbook), a feed of what people nearby are eating, and very
  few tabs.
