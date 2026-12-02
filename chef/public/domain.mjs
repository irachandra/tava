// Shared domain rules for Tidy Chef. Used by the server (authoritative) and the browser (previews only).
// All money is integer cents. All prices here are pilot hypotheses, not validated rates.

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
  prep: {name: 'Ingredient prep', short: 'Prep', hours: 2, groceryPerPerson: 2500,
    blurb: 'Washing, chopping, marinating and portioning. You do the cooking.'},
  meal_prep: {name: 'Weekly meal prep', short: 'Meal prep', hours: 4, groceryPerPerson: 4500,
    blurb: 'Your chef plans, cooks and packs the week’s meals, then cleans up.'},
  meal_prep_dinner: {name: 'Meal prep + dinner', short: 'Prep + dinner', hours: 6, groceryPerPerson: 6000,
    blurb: 'Weekly meal prep plus one dinner cooked and served that evening.'},
  event: {name: 'Dinner or event', short: 'Event', hours: 5, groceryPerPerson: 4000,
    blurb: 'A dinner for guests, cooked and served in your home.'},
};

export const GROCERY_MODES = {
  chef_shops: {name: 'Chef shops', blurb: 'Your chef buys groceries and submits receipts. Adds 1 hour.', shoppingHours: 1},
  household_provides: {name: 'I provide ingredients', blurb: 'You stock the kitchen from the chef’s list.', shoppingHours: 0},
};

export const DIETS = ['vegetarian', 'vegan', 'pescatarian', 'gluten-free', 'dairy-free', 'halal', 'kosher-style', 'low-carb', 'high-protein'];
export const ALLERGENS = ['peanuts', 'tree nuts', 'shellfish', 'fish', 'eggs', 'milk', 'wheat', 'soy', 'sesame'];
export const CUISINES = ['californian', 'italian', 'mexican', 'indian', 'japanese', 'chinese', 'korean', 'thai', 'mediterranean', 'middle eastern', 'french', 'american', 'west african'];

export const FEE_RATE = 0.15;            // platform fee on labor (hypothesis)
export const RELIABILITY_FEE = 2000;     // per visit, funds paid standby (hypothesis)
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

export const money = cents => new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD'}).format((cents || 0) / 100);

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
function zoneOffsetMinutes(utcMs, zone = ZONE) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {timeZone: zone, hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit'})
    .formatToParts(new Date(utcMs)).map(p => [p.type, p.value]));
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return Math.round((asUtc - utcMs) / 60000);
}
// Local SF date + minute-of-day -> UTC milliseconds (handles DST).
export function localToUtc(date, minute, zone = ZONE) {
  const [y, m, d] = date.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d, Math.floor(minute / 60), minute % 60);
  const first = guess - zoneOffsetMinutes(guess, zone) * 60000;
  return guess - zoneOffsetMinutes(first, zone) * 60000;
}
export function localToday(nowMs = Date.now(), zone = ZONE) {
  return new Intl.DateTimeFormat('en-CA', {timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date(nowMs));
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
export function quote({tier, groceryMode, people, hourlyRate, reliability}) {
  const t = TIERS[tier] || fail('Choose a service tier.');
  if (!GROCERY_MODES[groceryMode]) fail('Choose how groceries are handled.');
  const headcount = intIn(people, 1, MAX_PEOPLE, 'People');
  const rate = intIn(hourlyRate, 1000, 30000, 'Chef rate');
  const minutes = visitMinutes(tier, groceryMode);
  const labor = Math.round(rate * minutes / 60);
  const fee = Math.round(labor * FEE_RATE);
  const reliabilityFee = reliability ? RELIABILITY_FEE : 0;
  const groceryDeposit = groceryMode === 'chef_shops' ? t.groceryPerPerson * headcount : 0;
  return {tier, groceryMode, people: headcount, hourlyRate: rate, minutes, labor, fee, reliabilityFee,
    service: labor + fee + reliabilityFee, groceryDeposit, total: labor + fee + reliabilityFee + groceryDeposit};
}

// Household cancellation policy (hypothesis): >=48h free, 24-48h half the chef's labor, <24h full labor.
// Groceries are refunded unless receipts show they were already bought.
export function cancellationCharge(visit, nowMs = Date.now()) {
  const h = hoursUntil(visit.date, visit.start_min, nowMs);
  const groceries = Math.min(visit.grocery_actual || 0, visit.grocery_deposit || 0);
  if (h >= 48) return {labor: 0, groceries, policy: 'Free cancellation (48+ hours ahead).'};
  if (h >= 24) return {labor: Math.round(visit.labor / 2), groceries, policy: 'Half of the chef’s labor (24–48 hours ahead).'};
  return {labor: visit.labor, groceries, policy: 'Full chef labor (under 24 hours ahead).'};
}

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

export function scoreChef(chef, need, stats = {}) {
  const reasons = [];
  let score = 0;
  const cooked = (chef.dishes || []).filter(d => d.times_cooked > 0);
  const cuisineHits = new Set((chef.dishes || []).filter(d => (need.cuisines || []).includes(d.cuisine)).map(d => d.cuisine));
  const cookedCuisine = cooked.filter(d => (need.cuisines || []).includes(d.cuisine));
  score += cuisineHits.size * 12 + Math.min(cookedCuisine.length, 6) * 4;
  if (cuisineHits.size) reasons.push(`Cooks ${[...cuisineHits].join(', ')}`);
  if (cookedCuisine.length) reasons.push(`${cookedCuisine.length} matching dish${cookedCuisine.length > 1 ? 'es' : ''} verified from real visits`);
  const dietDishes = (chef.dishes || []).filter(d => (need.diets || []).every(x => (d.tags || []).includes(x)) && !(d.allergens || []).some(a => (need.allergies || []).includes(a)));
  if ((need.diets || []).length) { score += Math.min(dietDishes.length, 8) * 3; if (dietDishes.length) reasons.push(`${dietDishes.length} dishes fit your diet`); }
  const completed = stats.completed || 0, cancelled = stats.cancelled || 0;
  if (completed) { score += Math.min(completed, 20); reasons.push(`${completed} completed visit${completed > 1 ? 's' : ''}`); }
  const cancelRate = completed + cancelled ? cancelled / (completed + cancelled) : 0;
  score -= Math.round(cancelRate * 40);
  if (completed + cancelled >= 3 && cancelRate === 0) reasons.push('No cancellations');
  if (stats.rating) { score += Math.round((stats.rating - 3) * 6); reasons.push(`Rated ${stats.rating.toFixed(1)}`); }
  if (chef.home_neighborhood === need.neighborhood) { score += 6; reasons.push('Lives nearby'); }
  if (need.budget && need.tier) {
    const q = quote({tier: need.tier, groceryMode: need.groceryMode || 'chef_shops', people: need.people || 2, hourlyRate: chef.hourly_rate, reliability: true});
    if (q.total > need.budget) { score -= 15; reasons.push(`About ${money(q.total - need.budget)} over your weekly budget`); }
    else reasons.push('Within your budget');
  }
  return {score, reasons, cancelRate};
}
