// Shared domain rules for the app. Used by the server (authoritative) and the browser (previews only).
// All money is integer cents. All prices here are pilot hypotheses, not validated rates.

// Brand. "Tava" is a working name: change it here (plus the logo files in public/brand/) to rename the app.
export const BRAND = {
  name: 'Tava',
  tagline: 'same chef every week',
  logo: '/brand/tava-logo.svg',
  logoReversed: '/brand/tava-logo-reversed.svg',
  mark: '/brand/tava-mark.svg',
  appIcon: '/brand/tava-app-icon.svg',
  // Shown on visit pages for urgent allergy or safety problems. Empty = no phone line shown yet (set before launch).
  supportPhone: '',
};

export const ZONE = 'America/Los_Angeles';

// Pilot launches in a small, dense set of adjacent neighborhoods so backups can reach households in time.
export const NEIGHBORHOODS = {
  'noe-valley': {name: 'Noe Valley', pilot: true},
  'glen-park': {name: 'Glen Park', pilot: true},
  'bernal-heights': {name: 'Bernal Heights', pilot: true},
  'mission': {name: 'Mission', pilot: false},
  'castro': {name: 'Castro', pilot: false},
  'pacific-heights': {name: 'Pacific Heights', pilot: false},
  'soma': {name: 'SoMa', pilot: false},
  'other': {name: 'Somewhere else in SF', pilot: false},
};
export const PILOT_NEIGHBORHOODS = Object.keys(NEIGHBORHOODS).filter(k => NEIGHBORHOODS[k].pilot);

export const TIERS = {
  // mealsPerPerson: PLACEHOLDER estimates of portions a chef leaves per person per visit, used only to show an
  // approximate price per meal. Replace with numbers your pilot chefs commit to. null = not a meals service.
  prep: {name: 'Ingredient prep', short: 'Prep', hours: 2, groceryPerPerson: 2500, mealsPerPerson: null,
    blurb: 'Washing, chopping, marinating and portioning. You do the cooking.'},
  meal_prep: {name: 'Weekly meal prep', short: 'Meal prep', hours: 4, groceryPerPerson: 4500, mealsPerPerson: 5,
    blurb: 'Your chef plans, cooks and packs the week’s meals, then cleans up.'},
  meal_prep_dinner: {name: 'Meal prep + dinner', short: 'Prep + dinner', hours: 6, groceryPerPerson: 6000, mealsPerPerson: 6,
    blurb: 'Weekly meal prep plus one dinner cooked and served that evening.'},
  event: {name: 'Dinner or event', short: 'Event', hours: 5, groceryPerPerson: 4000, mealsPerPerson: 1,
    blurb: 'A dinner for guests, cooked and served in your home.'},
};

export const GROCERY_MODES = {
  chef_shops: {name: 'Chef shops', blurb: 'Your chef buys groceries and submits receipts. Adds 1 hour.', shoppingHours: 1},
  household_provides: {name: 'I provide ingredients', blurb: 'You stock the kitchen from the chef’s list.', shoppingHours: 0},
};

export const DIETS = ['vegetarian', 'vegan', 'pescatarian', 'gluten-free', 'dairy-free', 'halal', 'kosher-style', 'low-carb', 'high-protein'];
export const ALLERGENS = ['peanuts', 'tree nuts', 'shellfish', 'fish', 'eggs', 'milk', 'wheat', 'soy', 'sesame'];
// Goals are what the household is eating for. Shown to chefs in the brief; not a hard filter.
// 'high protein' stays accepted for profiles saved before it was folded into the high-protein diet, but isn't offered.
export const GOALS = ['eat cleaner', 'high protein', 'build muscle', 'lose weight', 'more vegetables', 'balanced macros', 'home-style or heritage cooking', 'try new cuisines'];
export const GOALS_OFFERED = GOALS.filter(g => g !== 'high protein');
export const CUISINES = ['californian', 'italian', 'mexican', 'indian', 'japanese', 'chinese', 'korean', 'thai', 'mediterranean', 'middle eastern', 'french', 'american', 'west african'];

export const FEE_RATE = 0.15;            // platform fee on labor (hypothesis)
export const RELIABILITY_FEE = 2000;     // per visit, funds paid standby (hypothesis)
// Pilot perk, one switch: weekly and every-other-week plans include the backup chef guarantee at no charge.
// Trials still show it as a $20 add-on. Set to false to charge it on plans again; nothing else needs changing.
export const PLAN_BACKUP_INCLUDED = true;
export const MAX_PEOPLE = 20;
export const MENU_LOCK_HOURS = 24;       // menu must be approved this long before a visit, else playbook favorites

export const VISIT_STATES = ['scheduled', 'menu_proposed', 'menu_approved', 'shopping', 'cooking', 'completed', 'cancelled', 'uncovered'];
export const ACTIVE_STATES = ['scheduled', 'menu_proposed', 'menu_approved', 'shopping', 'cooking', 'uncovered'];
export const CHEF_FLOW = {scheduled: null, menu_proposed: null, menu_approved: 'shopping', shopping: 'cooking', cooking: 'completed'};

export const CHECKLIST = [
  {id: 'allergens', label: 'Allergens kept separate and labeled'},
  {id: 'labeled', label: 'Meals labeled with name and date'},
  {id: 'stored', label: 'Food stored safely in the fridge or freezer'},
  {id: 'kitchen', label: 'Kitchen cleaned and surfaces wiped'},
];

export class AppError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
export const fail = (message, status = 400) => { throw new AppError(message, status); };

// Brand style: whole dollars as "$319", cents only when there are some ("$284.50").
const USD0 = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD', maximumFractionDigits: 0});
const USD2 = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD'});
export const money = cents => ((cents || 0) % 100 === 0 ? USD0 : USD2).format((cents || 0) / 100);

// ---------- Validation helpers ----------
export const clean = (value, max = 200) => String(value ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
export function listOf(value, allowed, field) {
  if (value == null) return [];
  if (!Array.isArray(value)) fail(`${field} must be a list.`);
  const out = [...new Set(value.map(v => String(v).toLowerCase().trim()))];
  const bad = out.filter(v => !allowed.includes(v));
  if (bad.length) fail(`Unknown ${field}: ${bad.join(', ')}.`);
  return out;
}
export function intIn(value, min, max, field) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) fail(`${field} must be a whole number from ${min} to ${max}.`);
  return n;
}
export function isoDate(value, field = 'Date') {
  const s = String(value ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s + 'T00:00:00Z'))) fail(`${field} must be YYYY-MM-DD.`);
  const [y, m, d] = s.split('-').map(Number);
  const back = new Date(Date.UTC(y, m - 1, d));
  if (back.getUTCMonth() !== m - 1 || back.getUTCDate() !== d) fail(`${field} is not a real date.`);
  return s;
}
export const minuteOfDay = (value, field = 'Time') => intIn(value, 0, 1439, field);

// ---------- Time (San Francisco local) ----------
const FORMATTERS = new Map();
const formatter = zone => FORMATTERS.get(zone) || FORMATTERS.set(zone, new Intl.DateTimeFormat('en-US', {timeZone: zone, hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit'})).get(zone);
function zoneOffsetMinutes(utcMs, zone = ZONE) {
  const p = {};
  for (const part of formatter(zone).formatToParts(new Date(utcMs))) p[part.type] = part.value;
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return Math.round((asUtc - utcMs) / 60000);
}
// Minutes since 2000-01-01 (local calendar) for a visit's start: makes overlaps plain integer ranges in the database.
export const slotStart = (date, startMin) => Math.round((Date.parse(date + 'T00:00:00Z') - Date.UTC(2000, 0, 1)) / 864e5) * 1440 + startMin;

// Local SF date + minute-of-day -> UTC milliseconds (handles DST).
export function localToUtc(date, minute, zone = ZONE) {
  const [y, m, d] = date.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d, Math.floor(minute / 60), minute % 60);
  const first = guess - zoneOffsetMinutes(guess, zone) * 60000;
  return guess - zoneOffsetMinutes(first, zone) * 60000;
}
const DAY_FORMATTERS = new Map();
export function localToday(nowMs = Date.now(), zone = ZONE) {
  const f = DAY_FORMATTERS.get(zone) || DAY_FORMATTERS.set(zone, new Intl.DateTimeFormat('en-CA', {timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit'})).get(zone);
  return f.format(new Date(nowMs));
}
export function addDays(date, days) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
export const weekday = date => new Date(date + 'T12:00:00Z').getUTCDay();
export function nextWeekday(fromDate, day) {
  const diff = (day - weekday(fromDate) + 7) % 7;
  return addDays(fromDate, diff);
}
export const hoursUntil = (date, minute, nowMs = Date.now()) => (localToUtc(date, minute) - nowMs) / 3600000;
export const clock = minute => {
  const h = Math.floor(minute / 60), m = minute % 60, ampm = h >= 12 ? 'pm' : 'am';
  return `${((h + 11) % 12) + 1}${m ? ':' + String(m).padStart(2, '0') : ''}${ampm}`;
};
export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// ---------- Pricing ----------
export function visitMinutes(tier, groceryMode) {
  const t = TIERS[tier] || fail('Choose a service tier.');
  const g = GROCERY_MODES[groceryMode] || fail('Choose how groceries are handled.');
  return Math.round((t.hours + g.shoppingHours) * 60);
}
// Quote for one visit. Server recomputes this on every booking; the client only previews it.
export function quote({tier, groceryMode, people, hourlyRate, reliability, plan = false}) {
  const t = TIERS[tier] || fail('Choose a service tier.');
  if (!GROCERY_MODES[groceryMode]) fail('Choose how groceries are handled.');
  const headcount = intIn(people, 1, MAX_PEOPLE, 'People');
  const rate = intIn(hourlyRate, 1000, 30000, 'Chef rate');
  const minutes = visitMinutes(tier, groceryMode);
  const labor = Math.round(rate * minutes / 60);
  const fee = Math.round(labor * FEE_RATE);
  const backupIncluded = !!(plan && PLAN_BACKUP_INCLUDED);
  const reliabilityFee = reliability && !backupIncluded ? RELIABILITY_FEE : 0;
  const groceryDeposit = groceryMode === 'chef_shops' ? t.groceryPerPerson * headcount : 0;
  return {tier, groceryMode, people: headcount, hourlyRate: rate, minutes, labor, fee, reliabilityFee, backupIncluded,
    service: labor + fee + reliabilityFee, groceryDeposit, total: labor + fee + reliabilityFee + groceryDeposit};
}

// What a household sees as the price of one visit. ONE definition used on every screen:
// chef time + platform fee + estimated groceries (+ the optional backup guarantee when chosen).
// Groceries are an estimate billed at cost from receipts, so the total is "estimated".
export function visitPrice(q, {backup = false, plan = false} = {}) {
  const backupFee = backup && !(plan && PLAN_BACKUP_INCLUDED) ? (q.reliabilityFee || RELIABILITY_FEE) : 0;
  const total = q.labor + q.fee + q.groceryDeposit + backupFee;
  const meals = (TIERS[q.tier]?.mealsPerPerson || 0) * q.people;
  return {chef: q.labor, fee: q.fee, groceries: q.groceryDeposit, backup: backupFee, total, meals, perMeal: meals ? Math.round(total / meals) : null};
}

// Household cancellation policy (hypothesis): >=48h free, 24-48h half the chef's labor, <24h full labor.
// Never charged when we had no confirmed chef, or when the chef changed inside the 48-hour window.
export const GROCERY_OVERAGE = 1.2; // receipts above deposit x this need household approval
export function cancellationCharge(visit, nowMs = Date.now()) {
  const h = hoursUntil(visit.date, visit.start_min, nowMs);
  const groceries = Math.min(visit.grocery_actual || 0, visit.grocery_deposit || 0);
  if (visit.status === 'uncovered' || ['offered', 'fallback_offered'].includes(visit.coverage))
    return {labor: 0, groceries, policy: 'No charge: we hadn’t confirmed a chef for this visit.'};
  if (visit.coverage === 'covered' && visit.covered_at && hoursUntil(visit.date, visit.start_min, Date.parse(visit.covered_at)) < 48)
    return {labor: 0, groceries, policy: 'No charge: your chef changed less than 48 hours before the visit.'};
  if (h >= 48) return {labor: 0, groceries, policy: 'Free cancellation (48+ hours ahead).'};
  if (h >= 24) return {labor: Math.round(visit.labor / 2), groceries, policy: 'Half of the chef’s labor (24–48 hours ahead).'};
  return {labor: visit.labor, groceries, policy: 'Full chef labor (under 24 hours ahead).'};
}

// Groceries the household can be billed for: receipts up to the cap, or everything once they approve the overage.
export const groceryCap = deposit => Math.round((deposit || 0) * GROCERY_OVERAGE);
export const billableGroceries = v => v.grocery_approved ? (v.grocery_actual || 0) : Math.min(v.grocery_actual || 0, v.grocery_cap || groceryCap(v.grocery_deposit));
// Grocery true-up after receipts: positive = household owes, negative = household is refunded.
export const groceryTrueUp = (deposit, actual) => (actual || 0) - (deposit || 0);

// ---------- Safety ----------
// A dish conflicts if it contains any household allergen. This is a hard block, never a warning.
export function allergenConflicts(dishes, allergies) {
  const set = new Set(allergies);
  return dishes.flatMap(d => (d.allergens || []).filter(a => set.has(a)).map(a => ({dish: d.name, allergen: a})));
}
// Diet fit is a warning: a dish missing a household diet tag.
export const dietGaps = (dishes, diets) => dishes.filter(d => diets.some(x => !(d.tags || []).includes(x))).map(d => d.name);

// ---------- Matching ----------
// Hard filters first (area, tier, allergies, diets), then a transparent score with reasons.
export function eligibility(chef, need) {
  const reasons = [];
  if (chef.status !== 'active') reasons.push('not active');
  if (!chef.neighborhoods.includes(need.neighborhood)) reasons.push('does not serve this neighborhood');
  if (need.tier && !chef.tiers.includes(need.tier)) reasons.push('does not offer this service');
  const missingAllergy = (need.allergies || []).filter(a => !chef.allergy_safe.includes(a));
  if (missingAllergy.length) reasons.push('not set up for ' + missingAllergy.join(', ') + ' allergies');
  const missingDiet = (need.diets || []).filter(d => !chef.diets.includes(d));
  if (missingDiet.length) reasons.push('does not cook ' + missingDiet.join(', '));
  return {ok: reasons.length === 0, reasons};
}

// Transparent score. Evidence from real visits outweighs anything a chef declares about themselves,
// and small samples are shrunk toward a prior so one review or one call-out can't dominate.
export const RATING_PRIOR = 4.4, RATING_WEIGHT = 5;        // Bayesian average: behaves like 5 visits at 4.4
export const RELIABILITY_PRIOR = 0.04, RELIABILITY_WEIGHT = 12; // smoothed call-out rate: like 12 jobs at 4%
export function bayesRating(stats = {}) {
  const n = stats.rating_n || 0;
  return (( stats.rating_sum || 0) + RATING_PRIOR * RATING_WEIGHT) / (n + RATING_WEIGHT);
}
export function callOutRate(stats = {}) {
  const misses = (stats.call_outs || 0) + 0.5 * (stats.gaps || 0), jobs = (stats.completed || 0) + (stats.call_outs || 0);
  return (misses + RELIABILITY_PRIOR * RELIABILITY_WEIGHT) / (jobs + RELIABILITY_WEIGHT);
}
export function scoreChef(chef, need, stats = {}, {slotFit = null} = {}) {
  const reasons = [];
  let score = 0;
  const cuisines = need.cuisines || [], diets = need.diets || [], allergies = need.allergies || [];
  const dishes = chef.dishes || [];
  const verified = dishes.filter(d => d.times_cooked > 0);
  const vCuisines = new Set(verified.filter(d => cuisines.includes(d.cuisine)).map(d => d.cuisine));
  const dCuisines = new Set(dishes.filter(d => cuisines.includes(d.cuisine) && !vCuisines.has(d.cuisine)).map(d => d.cuisine));
  score += Math.min(vCuisines.size, 3) * 10 + Math.min(dCuisines.size, 3) * 3;
  const title = c => c.replace(/\b\w/g, x => x.toUpperCase());
  if (vCuisines.size) reasons.push(`Has cooked ${[...vCuisines].map(title).join(', ')} on Tava visits`);
  if (dCuisines.size) reasons.push(`Also offers ${[...dCuisines].map(title).join(', ')}`);
  if (diets.length) {
    const fits = d => diets.every(x => (d.tags || []).includes(x)) && !(d.allergens || []).some(a => allergies.includes(a));
    const vFit = verified.filter(fits).length, dFit = dishes.filter(fits).length - vFit;
    score += Math.min(vFit, 4) * 3 + Math.min(dFit, 4);
    if (vFit + dFit) reasons.push(`${vFit + dFit} dish${vFit + dFit > 1 ? 'es' : ''} fit your diet${vFit ? ` (${vFit} cooked before)` : ''}`);
  }
  const completed = stats.completed || 0;
  score += Math.min(completed, 20) * 0.5;
  if (completed) reasons.push(`${completed} completed visit${completed > 1 ? 's' : ''}`);
  if (stats.repeat_households) { score += Math.min(stats.repeat_households, 5) * 3; reasons.push(`${stats.repeat_households} household${stats.repeat_households > 1 ? 's' : ''} rebooked them 3+ times`); }
  const rating = bayesRating(stats);
  score += Math.round((rating - 4.0) * 20);
  if (stats.rating_n) reasons.push(`Rated ${(stats.rating_sum / stats.rating_n).toFixed(1)} (${stats.rating_n} review${stats.rating_n > 1 ? 's' : ''})`);
  const cancelRate = callOutRate(stats);
  score -= Math.round(cancelRate * 100);
  if (completed >= 5 && !stats.call_outs) reasons.push('No call-outs');
  if (chef.home_neighborhood === need.neighborhood) { score += 4; reasons.push('Lives nearby'); }
  if (slotFit === true) { score += 8; reasons.push('Free at your preferred times'); }
  else if (slotFit === false) { score -= 10; reasons.push('No openings at your preferred times'); }
  if (need.budget && need.tier) {
    const q = quote({tier: need.tier, groceryMode: need.groceryMode || 'chef_shops', people: need.people || 2, hourlyRate: chef.hourly_rate, reliability: true});
    const weekly = need.cadence === 'biweekly' ? q.total / 2 : q.total;
    if (weekly > need.budget) { score -= 15; reasons.push(`About ${money(weekly - need.budget)} over your weekly budget`); }
    else reasons.push('Within your budget');
  }
  return {score: Math.round(score), reasons, cancelRate, rating};
}

// 0-10 "fit" shown on chef cards. The raw match score has no fixed ceiling, so a saturating curve keeps
// the scale honest: each extra point matters less near the top. Typical strong matches (score 30-45) land 8-9.
export const fitScore = score => Math.round(100 * (1 - Math.exp(-Math.max(0, score) / 18))) / 10;
export const fitBand = fit => fit >= 8.5 ? 'high' : fit >= 6.5 ? 'mid' : 'low';
export const FIT_LABEL = {high: 'Great fit', mid: 'Good fit', low: 'Possible fit'};
