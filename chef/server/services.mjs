// Tidy Chef business logic. Every money figure is recomputed here; the browser only previews.
import {randomUUID, randomBytes} from 'node:crypto';
import {j} from './db.mjs';
import {
  TIERS, GROCERY_MODES, NEIGHBORHOODS, PILOT_NEIGHBORHOODS, DIETS, ALLERGENS, CUISINES, CHECKLIST, ACTIVE_STATES,
  MENU_LOCK_HOURS, AppError, fail, clean, listOf, intIn, isoDate, minuteOfDay, quote, visitMinutes, cancellationCharge,
  allergenConflicts, dietGaps, eligibility, scoreChef, hoursUntil, localToday, addDays, weekday, nextWeekday, clock,
  DAY_NAMES, money, groceryTrueUp,
} from '../public/domain.mjs';

export const MIN_LEAD_HOURS = 24;      // bookings must start at least this far ahead
export const TRAVEL_BUFFER = 30;       // minutes kept free between a chef's visits
export const PLAN_HORIZON = 4;         // visits kept scheduled ahead for each plan
const SESSION_DAYS = 14;
const ACTIVE_SQL = `(${ACTIVE_STATES.map(s => `'${s}'`).join(',')})`;

const id = () => randomUUID();
const stampOf = now => new Date(now).toISOString();

// ---------- Sessions ----------
export function signIn(db, userId, now = Date.now()) {
  const user = db.get('SELECT * FROM users WHERE id=?', String(userId || ''));
  if (!user) fail('Choose an account to continue.', 404);
  const token = randomBytes(32).toString('base64url');
  db.run('INSERT INTO sessions(token,user_id,expires_at) VALUES(?,?,?)', token, user.id, stampOf(now + SESSION_DAYS * 864e5));
  return {token, user};
}
export function sessionUser(db, token, now = Date.now()) {
  if (!token) return null;
  const row = db.get('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires_at>?', token, stampOf(now));
  return row || null;
}
export const signOut = (db, token) => { if (token) db.run('DELETE FROM sessions WHERE token=?', token); };

export function createAccount(db, input, now = Date.now()) {
  const role = ['household', 'chef'].includes(input.role) ? input.role : fail('Choose household or chef.');
  const name = clean(input.name, 80) || fail('Enter your name.');
  const email = clean(input.email, 120).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail('Enter a valid email.');
  if (db.get('SELECT 1 FROM users WHERE email=?', email)) fail('That email already has an account. Choose it from the list.', 409);
  const user = {id: id(), name, email, role, created_at: stampOf(now)};
  db.run('INSERT INTO users(id,name,email,role,created_at) VALUES(?,?,?,?,?)', user.id, user.name, user.email, user.role, user.created_at);
  return user;
}
export const demoAccounts = db => db.all('SELECT id,name,role FROM users ORDER BY role, name');

const requireRole = (user, ...roles) => { if (!user) fail('Sign in to continue.', 401); if (!roles.includes(user.role)) fail('This action is not available for your account.', 403); };

// ---------- Notifications ----------
function notify(db, userId, visitId, title, body, now) {
  if (!userId) return;
  db.run('INSERT INTO notifications(id,user_id,visit_id,title,body,created_at) VALUES(?,?,?,?,?,?)', id(), userId, visitId, clean(title, 120), clean(body, 400), stampOf(now));
}
function notifyOps(db, visitId, title, body, now) {
  for (const o of db.all("SELECT id FROM users WHERE role='ops'")) notify(db, o.id, visitId, title, body, now);
}
export function notifications(db, user) {
  requireRole(user, 'household', 'chef', 'ops');
  return db.all('SELECT * FROM notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 50', user.id);
}
export function markNotificationsRead(db, user, now = Date.now()) {
  requireRole(user, 'household', 'chef', 'ops');
  db.run('UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL', stampOf(now), user.id);
  return {ok: true};
}
function event(db, visitId, user, kind, message, now) {
  db.run('INSERT INTO events(id,visit_id,actor_id,actor_name,kind,message,created_at) VALUES(?,?,?,?,?,?,?)', id(), visitId, user?.id || 'system', user?.name || 'Tidy Chef', kind, clean(message, 400), stampOf(now));
}

// ---------- Households ----------
const householdFor = (db, user) => db.get('SELECT * FROM households WHERE user_id=?', user.id);
export function myHousehold(db, user) {
  requireRole(user, 'household');
  const h = householdFor(db, user);
  if (!h) return null;
  return {...h, playbook: playbookOf(db, h.id), waitlisted: !PILOT_NEIGHBORHOODS.includes(h.neighborhood)};
}
export function saveHousehold(db, user, input, now = Date.now()) {
  requireRole(user, 'household');
  const existing = householdFor(db, user);
  if (existing && input.version != null && Number(input.version) !== existing.version) fail('Your profile changed in another tab. Refresh and try again.', 409);
  const neighborhood = NEIGHBORHOODS[input.neighborhood] ? input.neighborhood : fail('Choose your neighborhood.');
  const tier = TIERS[input.tier] ? input.tier : 'meal_prep';
  const groceryMode = GROCERY_MODES[input.grocery_mode] ? input.grocery_mode : 'chef_shops';
  const h = {
    name: clean(input.name, 80) || fail('Name your household, for example "The Park family".'),
    neighborhood, address: clean(input.address, 160), people: intIn(input.people, 1, 20, 'People'),
    diets: listOf(input.diets, DIETS, 'diets'), allergies: listOf(input.allergies, ALLERGENS, 'allergies'),
    cuisines: listOf(input.cuisines, CUISINES, 'cuisines'), dislikes: clean(input.dislikes, 300),
    kitchen_notes: clean(input.kitchen_notes, 500), access_notes: clean(input.access_notes, 300),
    budget: input.budget ? intIn(input.budget, 0, 500000, 'Weekly budget') : 0, tier, grocery_mode: groceryMode,
  };
  const t = stampOf(now);
  if (existing) {
    db.run(`UPDATE households SET name=?,neighborhood=?,address=?,people=?,diets=?,allergies=?,cuisines=?,dislikes=?,kitchen_notes=?,access_notes=?,budget=?,tier=?,grocery_mode=?,version=version+1,updated_at=? WHERE id=?`,
      h.name, h.neighborhood, h.address, h.people, j(h.diets), j(h.allergies), j(h.cuisines), h.dislikes, h.kitchen_notes, h.access_notes, h.budget, h.tier, h.grocery_mode, t, existing.id);
  } else {
    db.run(`INSERT INTO households(id,user_id,name,neighborhood,address,people,diets,allergies,cuisines,dislikes,kitchen_notes,access_notes,budget,tier,grocery_mode,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id(), user.id, h.name, h.neighborhood, h.address, h.people, j(h.diets), j(h.allergies), j(h.cuisines), h.dislikes, h.kitchen_notes, h.access_notes, h.budget, h.tier, h.grocery_mode, t, t);
  }
  if (!PILOT_NEIGHBORHOODS.includes(neighborhood)) db.run('INSERT OR IGNORE INTO waitlist(id,user_id,neighborhood,created_at) VALUES(?,?,?,?)', id(), user.id, neighborhood, t);
  return myHousehold(db, user);
}
const playbookOf = (db, householdId) => db.all('SELECT * FROM playbook WHERE household_id=? ORDER BY created_at DESC', householdId);

// Who may read a household's playbook: the household, ops, and chefs assigned (or named as backup) to its upcoming or recent visits.
function canBrief(db, user, householdId) {
  if (user.role === 'ops') return true;
  if (user.role === 'household') return householdFor(db, user)?.id === householdId;
  const chef = chefFor(db, user);
  if (!chef) return false;
  return !!db.get(`SELECT 1 FROM visits WHERE household_id=? AND (chef_id=? OR backup_chef_id=?) LIMIT 1`, householdId, chef.id, chef.id)
    || !!db.get(`SELECT 1 FROM plans WHERE household_id=? AND status='active' AND (chef_id=? OR backup_chef_id=?)`, householdId, chef.id, chef.id);
}
export function addPlaybookEntry(db, user, input, now = Date.now()) {
  requireRole(user, 'household', 'chef', 'ops');
  const householdId = user.role === 'household' ? householdFor(db, user)?.id : String(input.household_id || '');
  if (!householdId || !canBrief(db, user, householdId)) fail('You cannot edit this household’s playbook.', 403);
  const kind = ['favorite', 'avoid', 'note'].includes(input.kind) ? input.kind : fail('Choose favorite, avoid or note.');
  const text = clean(input.text, 300) || fail('Write the playbook entry.');
  db.run('INSERT INTO playbook(id,household_id,kind,text,author_id,author_name,created_at) VALUES(?,?,?,?,?,?,?)', id(), householdId, kind, text, user.id, user.name, stampOf(now));
  return playbookOf(db, householdId);
}
export function removePlaybookEntry(db, user, entryId) {
  requireRole(user, 'household', 'ops');
  const e = db.get('SELECT * FROM playbook WHERE id=?', String(entryId));
  if (!e || !canBrief(db, user, e.household_id)) fail('Entry not found.', 404);
  db.run('DELETE FROM playbook WHERE id=?', e.id);
  return playbookOf(db, e.household_id);
}

// ---------- Chefs ----------
const chefFor = (db, user) => db.get('SELECT * FROM chefs WHERE user_id=?', user.id);
const dishesOf = (db, chefId) => db.all('SELECT * FROM dishes WHERE chef_id=? AND active=1 ORDER BY times_cooked DESC, name', chefId);
export function chefStats(db, chefId) {
  const s = db.get(`SELECT
     SUM(CASE WHEN status='completed' AND chef_id=? THEN 1 ELSE 0 END) completed,
     AVG(CASE WHEN chef_id=? AND rating IS NOT NULL THEN rating END) rating
   FROM visits`, chefId, chefId);
  const callOuts = db.get(`SELECT COUNT(*) n FROM events WHERE kind='call_out' AND actor_id=(SELECT user_id FROM chefs WHERE id=?)`, chefId).n;
  return {completed: s.completed || 0, cancelled: callOuts || 0, rating: s.rating ? Number(s.rating) : null};
}
export function publicChef(db, chefId) {
  const c = db.get('SELECT * FROM chefs WHERE id=?', String(chefId));
  if (!c || c.status !== 'active') fail('Chef not found.', 404);
  return {id: c.id, name: c.name, bio: c.bio, photo: c.photo, home_neighborhood: c.home_neighborhood, neighborhoods: c.neighborhoods,
    tiers: c.tiers, diets: c.diets, allergy_safe: c.allergy_safe, hourly_rate: c.hourly_rate,
    dishes: dishesOf(db, c.id), stats: chefStats(db, c.id),
    posts: db.all('SELECT * FROM posts WHERE chef_id=? ORDER BY created_at DESC LIMIT 12', c.id)};
}
export function myChef(db, user) {
  requireRole(user, 'chef');
  const c = chefFor(db, user);
  if (!c) return null;
  return {...c, dishes: dishesOf(db, c.id), stats: chefStats(db, c.id)};
}
export function saveChef(db, user, input, now = Date.now()) {
  requireRole(user, 'chef');
  const existing = chefFor(db, user);
  if (existing && input.version != null && Number(input.version) !== existing.version) fail('Your profile changed in another tab. Refresh and try again.', 409);
  const areas = listOf(input.neighborhoods, Object.keys(NEIGHBORHOODS), 'neighborhoods');
  if (!areas.length) fail('Choose at least one neighborhood you serve.');
  const tiers = listOf(input.tiers, Object.keys(TIERS), 'services');
  if (!tiers.length) fail('Choose at least one service.');
  const c = {name: clean(input.name, 80) || fail('Enter the name clients will see.'), bio: clean(input.bio, 600),
    home_neighborhood: NEIGHBORHOODS[input.home_neighborhood] ? input.home_neighborhood : fail('Choose your home neighborhood.'),
    neighborhoods: areas, tiers, diets: listOf(input.diets, DIETS, 'diets'), allergy_safe: listOf(input.allergy_safe, ALLERGENS, 'allergy training'),
    hourly_rate: intIn(input.hourly_rate, 2500, 20000, 'Hourly rate (cents)'), photo: /^https:\/\//.test(input.photo || '') ? clean(input.photo, 400) : ''};
  const t = stampOf(now);
  if (existing) {
    db.run('UPDATE chefs SET name=?,bio=?,home_neighborhood=?,neighborhoods=?,tiers=?,diets=?,allergy_safe=?,hourly_rate=?,photo=?,version=version+1,updated_at=? WHERE id=?',
      c.name, c.bio, c.home_neighborhood, j(c.neighborhoods), j(c.tiers), j(c.diets), j(c.allergy_safe), c.hourly_rate, c.photo, t, existing.id);
  } else {
    db.run('INSERT INTO chefs(id,user_id,name,bio,home_neighborhood,neighborhoods,tiers,diets,allergy_safe,hourly_rate,photo,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
      id(), user.id, c.name, c.bio, c.home_neighborhood, j(c.neighborhoods), j(c.tiers), j(c.diets), j(c.allergy_safe), c.hourly_rate, c.photo, t, t);
  }
  return myChef(db, user);
}
export function submitChef(db, user) {
  requireRole(user, 'chef');
  const c = chefFor(db, user) || fail('Create your profile first.', 404);
  if (c.status !== 'draft') fail('Your profile is already submitted.', 409);
  if (dishesOf(db, c.id).length < 3) fail('Add at least three dishes you cook before submitting.');
  db.run("UPDATE chefs SET status='pending',version=version+1 WHERE id=?", c.id);
  return myChef(db, user);
}
export function addDish(db, user, input, now = Date.now()) {
  requireRole(user, 'chef');
  const c = chefFor(db, user) || fail('Create your profile first.', 404);
  const name = clean(input.name, 80) || fail('Name the dish.');
  const cuisine = CUISINES.includes(input.cuisine) ? input.cuisine : fail('Choose a cuisine.');
  db.run('INSERT INTO dishes(id,chef_id,name,cuisine,tags,allergens,created_at) VALUES(?,?,?,?,?,?,?)', id(), c.id, name, cuisine,
    j(listOf(input.tags, DIETS, 'diet tags')), j(listOf(input.allergens, ALLERGENS, 'allergens')), stampOf(now));
  return dishesOf(db, c.id);
}
export function removeDish(db, user, dishId) {
  requireRole(user, 'chef');
  const c = chefFor(db, user) || fail('Create your profile first.', 404);
  const r = db.run('UPDATE dishes SET active=0 WHERE id=? AND chef_id=?', String(dishId), c.id);
  if (!r.changes) fail('Dish not found.', 404);
  return dishesOf(db, c.id);
}

// ---------- Availability ----------
export function myAvailability(db, user, now = Date.now()) {
  requireRole(user, 'chef');
  const c = chefFor(db, user) || fail('Create your profile first.', 404);
  return db.all('SELECT * FROM availability WHERE chef_id=? AND active=1 AND date>=? ORDER BY date,start_min', c.id, localToday(now));
}
export function addAvailability(db, user, input, now = Date.now()) {
  requireRole(user, 'chef');
  const c = chefFor(db, user) || fail('Create your profile first.', 404);
  const date = isoDate(input.date), start = minuteOfDay(input.start_min, 'Start'), end = intIn(input.end_min, 1, 1440, 'End');
  if (end - start < 120) fail('Blocks must be at least 2 hours.');
  if (date < localToday(now)) fail('Choose today or a future date.');
  const kind = input.kind === 'standby' ? 'standby' : 'work';
  const weeks = input.repeat_weeks ? intIn(input.repeat_weeks, 1, 12, 'Repeat weeks') : 1;
  return db.tx(() => {
    for (let w = 0; w < weeks; w++) {
      const d = addDays(date, 7 * w);
      const overlap = db.get('SELECT 1 FROM availability WHERE chef_id=? AND date=? AND active=1 AND start_min<? AND end_min>?', c.id, d, end, start);
      if (overlap) fail(`You already have a block overlapping ${d}.`, 409);
      db.run('INSERT INTO availability(id,chef_id,date,start_min,end_min,kind) VALUES(?,?,?,?,?,?)', id(), c.id, d, start, end, kind);
    }
    return myAvailability(db, user, now);
  });
}
export function removeAvailability(db, user, blockId, now = Date.now()) {
  requireRole(user, 'chef');
  const c = chefFor(db, user) || fail('Create your profile first.', 404);
  const b = db.get('SELECT * FROM availability WHERE id=? AND chef_id=? AND active=1', String(blockId), c.id) || fail('Block not found.', 404);
  const booked = db.get(`SELECT 1 FROM visits WHERE chef_id=? AND date=? AND status IN ${ACTIVE_SQL} AND start_min>=? AND start_min<?`, c.id, b.date, b.start_min, b.end_min);
  if (booked) fail('A visit is booked in this block. Call out of the visit first so a backup can be found.', 409);
  db.run('UPDATE availability SET active=0 WHERE id=?', b.id);
  return myAvailability(db, user, now);
}

// Is the chef free for this window? Inside one active block (work, or standby when allowed) and clear of other visits plus travel buffer.
function freeFor(db, chefId, date, start, minutes, {allowStandby = false, ignoreVisit = null} = {}) {
  const kinds = allowStandby ? "('work','standby')" : "('work')";
  const block = db.get(`SELECT * FROM availability WHERE chef_id=? AND date=? AND active=1 AND kind IN ${kinds} AND start_min<=? AND end_min>=? ORDER BY kind='standby'`, chefId, date, start, start + minutes);
  if (!block) return null;
  const clash = db.get(`SELECT 1 FROM visits WHERE chef_id=? AND date=? AND status IN ${ACTIVE_SQL} AND id IS NOT ? AND start_min < ? AND start_min + minutes + ? > ?`,
    chefId, date, ignoreVisit, start + minutes + TRAVEL_BUFFER, TRAVEL_BUFFER, start);
  return clash ? null : block;
}
// Earliest open windows for a chef (work blocks only), for the booking screen.
function openings(db, chefId, minutes, now, limit = 6) {
  const earliest = localToday(now);
  const out = [];
  for (const b of db.all("SELECT * FROM availability WHERE chef_id=? AND active=1 AND kind='work' AND date>=? ORDER BY date,start_min LIMIT 60", chefId, earliest)) {
    for (let s = b.start_min; s + minutes <= b.end_min && out.length < limit; s += 60) {
      if (hoursUntil(b.date, s, now) < MIN_LEAD_HOURS) continue;
      if (freeFor(db, chefId, b.date, s, minutes)) { out.push({date: b.date, start_min: s}); break; }
    }
    if (out.length >= limit) break;
  }
  return out;
}

// ---------- Matching ----------
function needOf(h, overrides = {}) {
  return {neighborhood: h.neighborhood, tier: overrides.tier || h.tier, groceryMode: overrides.grocery_mode || h.grocery_mode,
    diets: h.diets, allergies: h.allergies, cuisines: h.cuisines, people: h.people, budget: h.budget};
}
function rankChefs(db, need, exclude = []) {
  return db.all("SELECT * FROM chefs WHERE status='active'").filter(c => !exclude.includes(c.id)).map(c => {
    const chef = {...c, dishes: dishesOf(db, c.id)};
    const el = eligibility(chef, need);
    if (!el.ok) return null;
    const stats = chefStats(db, c.id);
    return {chef, stats, ...scoreChef(chef, need, stats)};
  }).filter(Boolean).sort((a, b) => b.score - a.score || a.chef.hourly_rate - b.chef.hourly_rate);
}
export function matches(db, user, input = {}, now = Date.now()) {
  requireRole(user, 'household');
  const h = householdFor(db, user) || fail('Tell us about your household first.', 404);
  if (!PILOT_NEIGHBORHOODS.includes(h.neighborhood)) return {waitlisted: true, neighborhood: NEIGHBORHOODS[h.neighborhood].name, results: []};
  const tier = TIERS[input.tier] ? input.tier : h.tier, groceryMode = GROCERY_MODES[input.grocery_mode] ? input.grocery_mode : h.grocery_mode;
  const need = needOf(h, {tier, grocery_mode: groceryMode});
  const minutes = visitMinutes(tier, groceryMode);
  const ranked = rankChefs(db, need);
  const all = db.all("SELECT * FROM chefs WHERE status='active'");
  const excluded = all.length - ranked.length;
  return {waitlisted: false, tier, grocery_mode: groceryMode, excluded, results: ranked.map(r => ({
    chef: {id: r.chef.id, name: r.chef.name, bio: r.chef.bio, photo: r.chef.photo, hourly_rate: r.chef.hourly_rate, home_neighborhood: r.chef.home_neighborhood,
      dishes: r.chef.dishes.slice(0, 6), diets: r.chef.diets},
    stats: r.stats, score: r.score, reasons: r.reasons,
    quote: quote({tier, groceryMode, people: h.people, hourlyRate: r.chef.hourly_rate, reliability: true}),
    openings: openings(db, r.chef.id, minutes, now),
  }))};
}
// Suggested backup: the best other eligible chef, preferring ones who hold standby or work time that day.
function suggestBackup(db, need, primaryId, date, start, minutes) {
  const ranked = rankChefs(db, need, [primaryId]);
  const free = ranked.find(r => freeFor(db, r.chef.id, date, start, minutes, {allowStandby: true}));
  return (free || ranked[0])?.chef || null;
}

// ---------- Booking ----------
function assertBookable(date, start, now) {
  if (hoursUntil(date, start, now) < MIN_LEAD_HOURS) fail(`Book at least ${MIN_LEAD_HOURS} hours ahead so your chef can plan the menu.`);
}
function insertVisit(db, v, now) {
  const t = stampOf(now);
  db.run(`INSERT INTO visits(id,plan_id,household_id,chef_id,original_chef_id,backup_chef_id,tier,grocery_mode,people,trial,date,start_min,minutes,status,hourly_rate,labor,fee,reliability_fee,grocery_deposit,checklist,request_key,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,'scheduled',?,?,?,?,?,'{}',?,?,?)`,
    v.id, v.plan_id, v.household_id, v.chef_id, v.chef_id, v.backup_chef_id, v.tier, v.grocery_mode, v.people, v.trial ? 1 : 0, v.date, v.start_min, v.minutes,
    v.hourly_rate, v.labor, v.fee, v.reliability_fee, v.grocery_deposit, v.request_key, t, t);
}
function priced(h, chef, tier, groceryMode, reliability) {
  if (!chef.tiers.includes(tier)) fail(`${chef.name} does not offer ${TIERS[tier].name.toLowerCase()}.`);
  return quote({tier, groceryMode, people: h.people, hourlyRate: chef.hourly_rate, reliability});
}
const activeChef = (db, chefId) => {
  const c = db.get("SELECT * FROM chefs WHERE id=? AND status='active'", String(chefId || ''));
  return c || fail('That chef is not available to book.', 404);
};

export function quoteFor(db, user, input) {
  requireRole(user, 'household');
  const h = householdFor(db, user) || fail('Tell us about your household first.', 404);
  const chef = activeChef(db, input.chef_id);
  const tier = TIERS[input.tier] ? input.tier : h.tier, groceryMode = GROCERY_MODES[input.grocery_mode] ? input.grocery_mode : h.grocery_mode;
  return priced(h, chef, tier, groceryMode, input.reliability !== false);
}

// A one-time paid trial visit, the recommended first step before a weekly plan.
export function bookTrial(db, user, input, now = Date.now()) {
  requireRole(user, 'household');
  const key = clean(input.request_key, 80) || fail('Missing request key.');
  const prior = db.get('SELECT id FROM visits WHERE request_key=?', key);
  if (prior) return visitDetail(db, user, prior.id, now);
  const h = householdFor(db, user) || fail('Tell us about your household first.', 404);
  if (!PILOT_NEIGHBORHOODS.includes(h.neighborhood)) fail('We are not in your neighborhood yet. You are on the waitlist.', 409);
  const chef = activeChef(db, input.chef_id);
  const tier = TIERS[input.tier] ? input.tier : h.tier, groceryMode = GROCERY_MODES[input.grocery_mode] ? input.grocery_mode : h.grocery_mode;
  const el = eligibility({...chef}, needOf(h, {tier, grocery_mode: groceryMode}));
  if (!el.ok) fail(`${chef.name} is not a fit: ${el.reasons.join('; ')}.`);
  const date = isoDate(input.date), start = minuteOfDay(input.start_min);
  assertBookable(date, start, now);
  const q = priced(h, chef, tier, groceryMode, input.reliability !== false);
  const vid = id();
  db.tx(() => {
    if (!freeFor(db, chef.id, date, start, q.minutes)) fail('That time was just taken. Choose another opening.', 409);
    const backup = q.reliabilityFee ? suggestBackup(db, needOf(h, {tier, grocery_mode: groceryMode}), chef.id, date, start, q.minutes) : null;
    insertVisit(db, {id: vid, plan_id: null, household_id: h.id, chef_id: chef.id, backup_chef_id: backup?.id || null, tier, grocery_mode: groceryMode,
      people: h.people, trial: true, date, start_min: start, minutes: q.minutes, hourly_rate: chef.hourly_rate, labor: q.labor, fee: q.fee,
      reliability_fee: q.reliabilityFee, grocery_deposit: q.groceryDeposit, request_key: key}, now);
    event(db, vid, user, 'booked', `Trial ${TIERS[tier].name.toLowerCase()} booked with ${chef.name}.`, now);
    notify(db, chef.user_id, vid, 'New trial visit', `${h.name} booked a trial on ${date} at ${clock(start)}. Propose a menu.`, now);
  });
  return visitDetail(db, user, vid, now);
}

function planDates(firstDate, cadence, count) {
  const step = cadence === 'biweekly' ? 14 : 7;
  return Array.from({length: count}, (_, i) => addDays(firstDate, i * step));
}
// Weekly or biweekly plan with a named backup chef. All first visits are checked together and saved atomically.
export function startPlan(db, user, input, now = Date.now()) {
  requireRole(user, 'household');
  const key = clean(input.request_key, 80) || fail('Missing request key.');
  if (db.get('SELECT id FROM visits WHERE request_key=?', key + ':0')) return myPlans(db, user, now);
  const h = householdFor(db, user) || fail('Tell us about your household first.', 404);
  if (!PILOT_NEIGHBORHOODS.includes(h.neighborhood)) fail('We are not in your neighborhood yet. You are on the waitlist.', 409);
  const chef = activeChef(db, input.chef_id);
  const tier = TIERS[input.tier] ? input.tier : h.tier, groceryMode = GROCERY_MODES[input.grocery_mode] ? input.grocery_mode : h.grocery_mode;
  const need = needOf(h, {tier, grocery_mode: groceryMode});
  const el = eligibility({...chef}, need);
  if (!el.ok) fail(`${chef.name} is not a fit: ${el.reasons.join('; ')}.`);
  const cadence = input.cadence === 'biweekly' ? 'biweekly' : 'weekly';
  const first = isoDate(input.first_date, 'First visit');
  const start = minuteOfDay(input.start_min);
  assertBookable(first, start, now);
  const reliability = input.reliability !== false;
  const q = priced(h, chef, tier, groceryMode, reliability);
  if (db.get("SELECT 1 FROM plans WHERE household_id=? AND status IN ('active','paused')", h.id)) fail('You already have a plan. Pause or end it before starting another.', 409);
  const dates = planDates(first, cadence, PLAN_HORIZON);
  let backup = null;
  if (input.backup_chef_id) {
    backup = activeChef(db, input.backup_chef_id);
    if (backup.id === chef.id) fail('Choose a different chef as your backup.');
    const bel = eligibility({...backup}, need);
    if (!bel.ok) fail(`${backup.name} can't be your backup: ${bel.reasons.join('; ')}.`);
  } else if (reliability) backup = suggestBackup(db, need, chef.id, first, start, q.minutes);
  const planId = id(), t = stampOf(now);
  db.tx(() => {
    const missing = dates.filter(d => !freeFor(db, chef.id, d, start, q.minutes));
    if (missing.length) fail(`${chef.name} isn't free on ${missing.join(', ')} at ${clock(start)}. Try another time or day.`, 409);
    db.run(`INSERT INTO plans(id,household_id,chef_id,backup_chef_id,tier,grocery_mode,people,weekday,start_min,cadence,reliability,status,next_date,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,'active',?,?,?)`,
      planId, h.id, chef.id, backup?.id || null, tier, groceryMode, h.people, weekday(first), start, cadence, reliability ? 1 : 0, addDays(dates.at(-1), cadence === 'biweekly' ? 14 : 7), t, t);
    dates.forEach((d, i) => {
      const vid = id();
      insertVisit(db, {id: vid, plan_id: planId, household_id: h.id, chef_id: chef.id, backup_chef_id: backup?.id || null, tier, grocery_mode: groceryMode,
        people: h.people, trial: false, date: d, start_min: start, minutes: q.minutes, hourly_rate: chef.hourly_rate, labor: q.labor, fee: q.fee,
        reliability_fee: q.reliabilityFee, grocery_deposit: q.groceryDeposit, request_key: `${key}:${i}`}, now);
      event(db, vid, user, 'booked', `${cadence === 'weekly' ? 'Weekly' : 'Biweekly'} plan visit with ${chef.name}.`, now);
    });
    notify(db, chef.user_id, null, 'New recurring client', `${h.name} started a ${cadence} plan on ${DAY_NAMES[weekday(first)]}s at ${clock(start)}.`, now);
    if (backup) notify(db, backup.user_id, null, 'You are a named backup', `You are the backup chef for ${h.name}. Read their playbook so you are ready.`, now);
  });
  return myPlans(db, user, now);
}

export function myPlans(db, user, now = Date.now()) {
  requireRole(user, 'household');
  const h = householdFor(db, user);
  if (!h) return [];
  return db.all("SELECT p.*, c.name chef_name, b.name backup_name FROM plans p JOIN chefs c ON c.id=p.chef_id LEFT JOIN chefs b ON b.id=p.backup_chef_id WHERE p.household_id=? AND p.status!='ended' ORDER BY p.created_at DESC", h.id);
}
export function setBackup(db, user, planId, input, now = Date.now()) {
  requireRole(user, 'household');
  const h = householdFor(db, user) || fail('Household not found.', 404);
  const p = db.get("SELECT * FROM plans WHERE id=? AND household_id=? AND status!='ended'", String(planId), h.id) || fail('Plan not found.', 404);
  const backup = activeChef(db, input.backup_chef_id);
  if (backup.id === p.chef_id) fail('Choose a different chef as your backup.');
  const bel = eligibility({...backup}, needOf(h, {tier: p.tier, grocery_mode: p.grocery_mode}));
  if (!bel.ok) fail(`${backup.name} can't be your backup: ${bel.reasons.join('; ')}.`);
  db.tx(() => {
    db.run('UPDATE plans SET backup_chef_id=?,version=version+1,updated_at=? WHERE id=?', backup.id, stampOf(now), p.id);
    db.run(`UPDATE visits SET backup_chef_id=?,version=version+1 WHERE plan_id=? AND status IN ${ACTIVE_SQL}`, backup.id, p.id);
    notify(db, backup.user_id, null, 'You are a named backup', `You are now the backup chef for ${h.name}.`, now);
  });
  return myPlans(db, user, now);
}
// Pausing or ending cancels future visits under the normal cancellation policy.
export function changePlan(db, user, planId, action, now = Date.now()) {
  requireRole(user, 'household');
  const h = householdFor(db, user) || fail('Household not found.', 404);
  const p = db.get('SELECT * FROM plans WHERE id=? AND household_id=?', String(planId), h.id) || fail('Plan not found.', 404);
  if (!['pause', 'resume', 'end'].includes(action)) fail('Unknown plan action.');
  const charges = [];
  db.tx(() => {
    if (action === 'resume') {
      if (p.status !== 'paused') fail('Only a paused plan can resume.', 409);
      const next = nextWeekday(addDays(localToday(now), 2), p.weekday);
      db.run("UPDATE plans SET status='active',next_date=?,version=version+1,updated_at=? WHERE id=?", next, stampOf(now), p.id);
      extendPlan(db, {...p, status: 'active', next_date: next}, now);
      return;
    }
    if (p.status === 'ended') fail('This plan has ended.', 409);
    for (const v of db.all(`SELECT * FROM visits WHERE plan_id=? AND status IN ${ACTIVE_SQL}`, p.id)) {
      const c = cancellationCharge(v, now);
      if (c.labor > 0) continue; // inside the 48h window: the visit stays on so the chef is not left unpaid
      cancelInternal(db, v, user, `Plan ${action === 'pause' ? 'paused' : 'ended'}`, c, now);
      charges.push(v.date);
    }
    db.run('UPDATE plans SET status=?,version=version+1,updated_at=? WHERE id=?', action === 'pause' ? 'paused' : 'ended', stampOf(now), p.id);
    notify(db, db.get('SELECT user_id FROM chefs WHERE id=?', p.chef_id)?.user_id, null, `Plan ${action === 'pause' ? 'paused' : 'ended'}`, `${h.name} ${action === 'pause' ? 'paused' : 'ended'} their plan.`, now);
  });
  return {plans: myPlans(db, user, now), cancelled: charges};
}

// Keeps PLAN_HORIZON visits ahead for each active plan. Missing primary capacity goes straight to the backup ladder.
function extendPlan(db, p, now) {
  const h = db.get('SELECT * FROM households WHERE id=?', p.household_id);
  const chef = db.get('SELECT * FROM chefs WHERE id=?', p.chef_id);
  let created = 0;
  let next = p.next_date;
  while (db.get(`SELECT COUNT(*) n FROM visits WHERE plan_id=? AND date>=? AND status IN ${ACTIVE_SQL}`, p.id, localToday(now)).n < PLAN_HORIZON) {
    if (hoursUntil(next, p.start_min, now) < MIN_LEAD_HOURS) { next = addDays(next, p.cadence === 'biweekly' ? 14 : 7); continue; }
    const q = quote({tier: p.tier, groceryMode: p.grocery_mode, people: h.people, hourlyRate: chef.hourly_rate, reliability: !!p.reliability});
    const vid = id();
    insertVisit(db, {id: vid, plan_id: p.id, household_id: h.id, chef_id: chef.id, backup_chef_id: p.backup_chef_id, tier: p.tier, grocery_mode: p.grocery_mode,
      people: h.people, trial: false, date: next, start_min: p.start_min, minutes: q.minutes, hourly_rate: chef.hourly_rate, labor: q.labor, fee: q.fee,
      reliability_fee: q.reliabilityFee, grocery_deposit: q.groceryDeposit, request_key: `${p.id}:${next}:${vid}`}, now);
    event(db, vid, null, 'booked', 'Scheduled from your plan.', now);
    if (chef.status !== 'active' || !freeFor(db, chef.id, next, p.start_min, q.minutes, {ignoreVisit: vid})) {
      const v = db.get('SELECT * FROM visits WHERE id=?', vid);
      coverVisit(db, v, null, `${chef.name} has no availability that week`, now);
    }
    created++;
    next = addDays(next, p.cadence === 'biweekly' ? 14 : 7);
  }
  db.run('UPDATE plans SET next_date=? WHERE id=?', next, p.id);
  return created;
}
export function runScheduler(db, now = Date.now()) {
  let created = 0;
  db.tx(() => { for (const p of db.all("SELECT * FROM plans WHERE status='active'")) created += extendPlan(db, p, now); });
  return {created};
}

// ---------- Visit access & detail ----------
function visitAccess(db, user, v) {
  if (!user) fail('Sign in to continue.', 401);
  if (user.role === 'ops') return 'ops';
  if (user.role === 'household' && householdFor(db, user)?.id === v.household_id) return 'household';
  if (user.role === 'chef') {
    const c = chefFor(db, user);
    if (c && v.chef_id === c.id) return 'chef';
    if (c && (v.backup_chef_id === c.id || v.original_chef_id === c.id)) return 'briefing';
  }
  fail('You cannot access this visit.', 403);
}
export function visitDetail(db, user, visitId, now = Date.now()) {
  const v = db.get('SELECT * FROM visits WHERE id=?', String(visitId)) || fail('Visit not found.', 404);
  const access = visitAccess(db, user, v);
  const h = db.get('SELECT * FROM households WHERE id=?', v.household_id);
  const chef = v.chef_id ? db.get('SELECT id,name,photo,user_id FROM chefs WHERE id=?', v.chef_id) : null;
  const backup = v.backup_chef_id ? db.get('SELECT id,name FROM chefs WHERE id=?', v.backup_chef_id) : null;
  const receipts = db.all('SELECT * FROM receipts WHERE visit_id=? ORDER BY created_at', v.id);
  const showPrivate = access !== 'briefing' || ACTIVE_STATES.includes(v.status);
  return {...v, access, chef: chef && {id: chef.id, name: chef.name, photo: chef.photo}, backup,
    household: {id: h.id, name: h.name, neighborhood: h.neighborhood, people: h.people, diets: h.diets, allergies: h.allergies,
      cuisines: h.cuisines, dislikes: h.dislikes, kitchen_notes: showPrivate ? h.kitchen_notes : '',
      access_notes: showPrivate && access !== 'briefing' ? h.access_notes : '', address: access === 'household' || access === 'ops' || access === 'chef' ? h.address : ''},
    playbook: playbookOf(db, h.id), receipts, events: db.all('SELECT * FROM events WHERE visit_id=? ORDER BY created_at', v.id),
    issues: db.all('SELECT * FROM issues WHERE visit_id=? ORDER BY created_at DESC', v.id),
    chef_dishes: access === 'chef' ? dishesOf(db, v.chef_id) : [],
    grocery_true_up: v.grocery_mode === 'chef_shops' && receipts.length ? groceryTrueUp(v.grocery_deposit, v.grocery_actual) : null,
    hours_until: hoursUntil(v.date, v.start_min, now), cancellation: ACTIVE_STATES.includes(v.status) ? cancellationCharge(v, now) : null,
    checklist_items: CHECKLIST};
}
export function myVisits(db, user, now = Date.now()) {
  if (!user) fail('Sign in to continue.', 401);
  const cols = 'v.*, c.name chef_name, h.name household_name, h.neighborhood';
  const joins = 'FROM visits v JOIN households h ON h.id=v.household_id LEFT JOIN chefs c ON c.id=v.chef_id';
  if (user.role === 'household') {
    const h = householdFor(db, user);
    return h ? db.all(`SELECT ${cols} ${joins} WHERE v.household_id=? ORDER BY v.date, v.start_min`, h.id) : [];
  }
  if (user.role === 'chef') {
    const c = chefFor(db, user);
    if (!c) return [];
    return db.all(`SELECT ${cols}, CASE WHEN v.chef_id=? THEN 'assigned' WHEN v.backup_chef_id=? THEN 'backup' ELSE 'history' END relation ${joins}
      WHERE v.chef_id=? OR (v.backup_chef_id=? AND v.status IN ${ACTIVE_SQL}) OR (v.original_chef_id=? AND v.chef_id IS NOT ?) ORDER BY v.date, v.start_min`, c.id, c.id, c.id, c.id, c.id, c.id);
  }
  return db.all(`SELECT ${cols} ${joins} WHERE v.date>=? ORDER BY v.date, v.start_min LIMIT 200`, addDays(localToday(now), -14));
}

function loadForUpdate(db, user, visitId, expectedVersion, roles) {
  const v = db.get('SELECT * FROM visits WHERE id=?', String(visitId)) || fail('Visit not found.', 404);
  const access = visitAccess(db, user, v);
  if (!roles.includes(access)) fail('This action is not available for your role on this visit.', 403);
  if (expectedVersion != null && Number(expectedVersion) !== v.version) fail('This visit changed. Refresh and try again.', 409);
  return {v, access};
}
function bump(db, v, fields, now) {
  const keys = Object.keys(fields);
  const r = db.run(`UPDATE visits SET ${keys.map(k => k + '=?').join(',')},version=version+1,updated_at=? WHERE id=? AND version=?`, ...keys.map(k => fields[k]), stampOf(now), v.id, v.version);
  if (!r.changes) fail('This visit changed. Refresh and try again.', 409);
}

// ---------- Menus ----------
export function proposeMenu(db, user, visitId, input, now = Date.now()) {
  requireRole(user, 'chef');
  return db.tx(() => {
    const {v} = loadForUpdate(db, user, visitId, input.version, ['chef']);
    if (!['scheduled', 'menu_proposed', 'menu_approved'].includes(v.status)) fail('The menu can no longer change for this visit.', 409);
    const ids = Array.isArray(input.dish_ids) ? [...new Set(input.dish_ids.map(String))] : [];
    if (!ids.length || ids.length > 12) fail('Choose 1 to 12 dishes.');
    const dishes = ids.map(d => db.get('SELECT * FROM dishes WHERE id=? AND chef_id=? AND active=1', d, v.chef_id) || fail('One of those dishes is not on your list.'));
    const h = db.get('SELECT * FROM households WHERE id=?', v.household_id);
    const conflicts = allergenConflicts(dishes, h.allergies);
    if (conflicts.length) fail(`Blocked for safety: ${conflicts.map(c => `${c.dish} contains ${c.allergen}`).join('; ')}.`, 422);
    const warnings = dietGaps(dishes, h.diets);
    const menu = dishes.map(d => ({id: d.id, name: d.name, cuisine: d.cuisine, tags: d.tags, allergens: d.allergens}));
    bump(db, v, {menu: j(menu), menu_note: clean(input.note, 400), menu_feedback: '', status: 'menu_proposed'}, now);
    event(db, v.id, user, 'menu_proposed', `Menu proposed: ${menu.map(m => m.name).join(', ')}.`, now);
    notify(db, db.get('SELECT user_id FROM households WHERE id=?', v.household_id).user_id, v.id, 'Menu ready to approve', `${user.name} proposed ${menu.length} dishes for ${v.date}.`, now);
    return {visit: visitDetail(db, user, v.id, now), warnings};
  });
}
export function respondMenu(db, user, visitId, input, now = Date.now()) {
  requireRole(user, 'household');
  return db.tx(() => {
    const {v} = loadForUpdate(db, user, visitId, input.version, ['household']);
    if (v.status !== 'menu_proposed') fail('There is no menu waiting for approval.', 409);
    const chefUser = db.get('SELECT user_id FROM chefs WHERE id=?', v.chef_id)?.user_id;
    if (input.approve) {
      bump(db, v, {status: 'menu_approved'}, now);
      event(db, v.id, user, 'menu_approved', 'Menu approved.', now);
      notify(db, chefUser, v.id, 'Menu approved', `${user.name} approved the menu for ${v.date}.`, now);
    } else {
      const feedback = clean(input.feedback, 400) || fail('Tell your chef what to change.');
      bump(db, v, {status: 'scheduled', menu_feedback: feedback}, now);
      event(db, v.id, user, 'menu_changes', `Changes requested: ${feedback}`, now);
      notify(db, chefUser, v.id, 'Menu changes requested', feedback, now);
    }
    return visitDetail(db, user, v.id, now);
  });
}

// ---------- Visit progress ----------
export function advanceVisit(db, user, visitId, input, now = Date.now()) {
  requireRole(user, 'chef');
  return db.tx(() => {
    const {v} = loadForUpdate(db, user, visitId, input.version, ['chef']);
    let next;
    if (['scheduled', 'menu_proposed'].includes(v.status)) {
      if (hoursUntil(v.date, v.start_min, now) > MENU_LOCK_HOURS) fail('Get the menu approved first. Within 24 hours of the visit you can cook from the household’s playbook favorites.', 409);
      next = v.grocery_mode === 'chef_shops' ? 'shopping' : 'cooking';
      event(db, v.id, user, 'menu_fallback', 'No approved menu 24 hours ahead; cooking from playbook favorites.', now);
    } else if (v.status === 'menu_approved') {
      if (hoursUntil(v.date, v.start_min, now) > MENU_LOCK_HOURS) fail('You can start shopping within 24 hours of the visit.', 409);
      next = v.grocery_mode === 'chef_shops' ? 'shopping' : 'cooking';
    }
    else if (v.status === 'shopping') next = 'cooking';
    else if (v.status === 'cooking') next = 'completed';
    else fail('This visit cannot move forward.', 409);
    if (next === 'completed') {
      const missing = CHECKLIST.filter(c => !v.checklist[c.id]);
      if (missing.length) fail(`Finish the checklist first: ${missing.map(m => m.label).join('; ')}.`);
      if (v.grocery_mode === 'chef_shops' && !db.get('SELECT 1 FROM receipts WHERE visit_id=?', v.id)) fail('Add your grocery receipt before completing.');
      for (const m of v.menu) db.run('UPDATE dishes SET times_cooked=times_cooked+1 WHERE id=? AND chef_id=?', m.id, v.chef_id);
    }
    bump(db, v, {status: next}, now);
    const words = {shopping: 'Shopping for groceries', cooking: 'Cooking now', completed: 'Visit completed'};
    event(db, v.id, user, next, words[next] + '.', now);
    const hUser = db.get('SELECT user_id FROM households WHERE id=?', v.household_id).user_id;
    notify(db, hUser, v.id, words[next], next === 'completed' ? 'Rate the visit and check your grocery true-up.' : `${user.name}: ${words[next].toLowerCase()}.`, now);
    return visitDetail(db, user, v.id, now);
  });
}
export function saveChecklist(db, user, visitId, input, now = Date.now()) {
  requireRole(user, 'chef');
  return db.tx(() => {
    const {v} = loadForUpdate(db, user, visitId, input.version, ['chef']);
    if (!['shopping', 'cooking'].includes(v.status)) fail('The checklist opens once the visit starts.', 409);
    const items = Object.fromEntries(CHECKLIST.map(c => [c.id, !!input.items?.[c.id]]));
    bump(db, v, {checklist: JSON.stringify(items)}, now);
    return visitDetail(db, user, v.id, now);
  });
}
export function addReceipt(db, user, visitId, input, now = Date.now()) {
  requireRole(user, 'chef');
  return db.tx(() => {
    const {v} = loadForUpdate(db, user, visitId, null, ['chef']);
    if (v.grocery_mode !== 'chef_shops') fail('This household provides its own groceries.');
    if (!['shopping', 'cooking', 'completed'].includes(v.status)) fail('Add receipts once you start shopping.', 409);
    const amount = intIn(input.amount, 1, 200000, 'Receipt amount (cents)');
    const store = clean(input.store, 80) || fail('Name the store.');
    db.run('INSERT INTO receipts(id,visit_id,amount,store,created_at) VALUES(?,?,?,?,?)', id(), v.id, amount, store, stampOf(now));
    const total = db.get('SELECT SUM(amount) s FROM receipts WHERE visit_id=?', v.id).s;
    bump(db, v, {grocery_actual: total}, now);
    event(db, v.id, user, 'receipt', `Receipt from ${store}: ${money(amount)}.`, now);
    return visitDetail(db, user, v.id, now);
  });
}

// ---------- Cancellations and the backup ladder ----------
function cancelInternal(db, v, user, reason, charge, now) {
  db.run(`UPDATE visits SET status='cancelled',cancel_labor=?,cancel_reason=?,version=version+1,updated_at=? WHERE id=?`, charge.labor, clean(reason, 200), stampOf(now), v.id);
  event(db, v.id, user, 'cancelled', `Cancelled: ${reason}. ${charge.policy}`, now);
  if (v.chef_id) notify(db, db.get('SELECT user_id FROM chefs WHERE id=?', v.chef_id)?.user_id, v.id, 'Visit cancelled', `${v.date} at ${clock(v.start_min)} was cancelled.`, now);
}
export function cancelVisit(db, user, visitId, input, now = Date.now()) {
  requireRole(user, 'household');
  return db.tx(() => {
    const {v} = loadForUpdate(db, user, visitId, input.version, ['household']);
    if (!ACTIVE_STATES.includes(v.status) || ['shopping', 'cooking'].includes(v.status)) fail('This visit can no longer be cancelled here. Report an issue instead.', 409);
    const charge = cancellationCharge(v, now);
    cancelInternal(db, v, user, clean(input.reason, 200) || 'Cancelled by household', charge, now);
    return {visit: visitDetail(db, user, v.id, now), charge};
  });
}

// The ladder: 1) named backup, 2) standby chefs, 3) any eligible chef with open work time, 4) offer groceries-only fallback or a full refund.
export function coverVisit(db, v, actor, reason, now) {
  const h = db.get('SELECT * FROM households WHERE id=?', v.household_id);
  const need = needOf(h, {tier: v.tier, grocery_mode: v.grocery_mode});
  const out = [v.original_chef_id, v.chef_id].filter(Boolean);
  const candidates = [];
  if (v.backup_chef_id && !out.includes(v.backup_chef_id)) {
    const b = db.get("SELECT * FROM chefs WHERE id=? AND status='active'", v.backup_chef_id);
    if (b && eligibility({...b}, need).ok && freeFor(db, b.id, v.date, v.start_min, v.minutes, {allowStandby: true, ignoreVisit: v.id})) candidates.push({chef: b, rung: 'named backup'});
  }
  if (!candidates.length) {
    const ranked = rankChefs(db, need, out);
    const standby = ranked.find(r => { const blk = freeFor(db, r.chef.id, v.date, v.start_min, v.minutes, {allowStandby: true, ignoreVisit: v.id}); return blk?.kind === 'standby'; });
    if (standby) candidates.push({chef: standby.chef, rung: 'standby chef'});
    else {
      const open = ranked.find(r => freeFor(db, r.chef.id, v.date, v.start_min, v.minutes, {ignoreVisit: v.id}));
      if (open) candidates.push({chef: open.chef, rung: 'available chef'});
    }
  }
  const hUser = h.user_id;
  const issueId = id();
  if (candidates.length) {
    const {chef, rung} = candidates[0];
    const status = v.status === 'menu_approved' ? 'menu_approved' : 'scheduled';
    db.run(`UPDATE visits SET chef_id=?,status=?,coverage='covered',hourly_rate=hourly_rate,version=version+1,updated_at=? WHERE id=?`, chef.id, status, stampOf(now), v.id);
    event(db, v.id, actor, 'covered', `${reason}. Covered by ${chef.name} (${rung}).`, now);
    db.run(`INSERT INTO issues(id,visit_id,kind,status,priority,summary,owner_name,resolution,created_by,created_at,resolved_at) VALUES(?,?,'coverage','resolved','normal',?,'Backup ladder',?,?,?,?)`,
      issueId, v.id, `${reason}.`, `Covered automatically by ${chef.name} (${rung}).`, actor?.id || 'system', stampOf(now), stampOf(now));
    notify(db, hUser, v.id, 'Your backup chef is confirmed', `${chef.name} will cook on ${v.date} at ${clock(v.start_min)}. Your playbook${status === 'menu_approved' ? ' and approved menu' : ''} carries over. Price unchanged.`, now);
    notify(db, chef.user_id, v.id, 'You are covering a visit', `Cover ${h.name} on ${v.date} at ${clock(v.start_min)}. Read their playbook first.`, now);
    return {covered: true, chef_id: chef.id, rung};
  }
  db.run(`UPDATE visits SET chef_id=NULL,status='uncovered',coverage='fallback_offered',version=version+1,updated_at=? WHERE id=?`, stampOf(now), v.id);
  event(db, v.id, actor, 'uncovered', `${reason}. No backup chef was free; groceries-only fallback offered.`, now);
  db.run(`INSERT INTO issues(id,visit_id,kind,status,priority,summary,created_by,created_at) VALUES(?,?,'coverage','open','high',?,?,?)`,
    issueId, v.id, `${reason}. No chef free on ${v.date} at ${clock(v.start_min)}. Household offered groceries + prepped kit or a full refund.`, actor?.id || 'system', stampOf(now));
  notify(db, hUser, v.id, 'We couldn’t find a backup chef', `For ${v.date}: choose groceries and a prepped ingredient kit delivered (no labor charge), or a full refund.`, now);
  notifyOps(db, v.id, 'Uncovered visit', `${h.name} on ${v.date} has no chef.`, now);
  return {covered: false};
}
export function callOut(db, user, visitId, input, now = Date.now()) {
  requireRole(user, 'chef');
  return db.tx(() => {
    const {v} = loadForUpdate(db, user, visitId, input.version, ['chef']);
    if (!['scheduled', 'menu_proposed', 'menu_approved'].includes(v.status)) fail('You can only call out before you start shopping. Contact support for anything later.', 409);
    const reason = clean(input.reason, 200) || fail('Give a short reason so the backup chef and household understand.');
    event(db, v.id, user, 'call_out', `${user.name} called out: ${reason}`, now);
    db.run('UPDATE visits SET chef_id=NULL WHERE id=?', v.id);
    const fresh = db.get('SELECT * FROM visits WHERE id=?', v.id);
    const result = coverVisit(db, {...fresh, chef_id: v.chef_id}, user, `${user.name} called out`, now);
    return {result, visits: myVisits(db, user, now)};
  });
}
export function chooseFallback(db, user, visitId, input, now = Date.now()) {
  requireRole(user, 'household');
  return db.tx(() => {
    const {v} = loadForUpdate(db, user, visitId, input.version, ['household']);
    if (v.coverage !== 'fallback_offered') fail('There is no fallback choice for this visit.', 409);
    if (input.choice === 'groceries') {
      bump(db, v, {coverage: 'fallback_accepted', labor: 0, fee: 0, reliability_fee: 0}, now);
      event(db, v.id, user, 'fallback_accepted', 'Household chose groceries + prepped kit delivery. Labor and fees refunded.', now);
      notifyOps(db, v.id, 'Fallback accepted', 'Arrange grocery and prep-kit delivery.', now);
    } else if (input.choice === 'refund') {
      db.run(`UPDATE visits SET status='cancelled',coverage='refunded',labor=0,fee=0,reliability_fee=0,cancel_labor=0,cancel_reason='No chef available',version=version+1,updated_at=? WHERE id=?`, stampOf(now), v.id);
      event(db, v.id, user, 'refunded', 'Household chose a full refund.', now);
      db.run(`UPDATE issues SET status='resolved',resolution='Full refund issued.',resolved_at=?,version=version+1 WHERE visit_id=? AND kind='coverage' AND status='open'`, stampOf(now), v.id);
    } else fail('Choose groceries or refund.');
    return visitDetail(db, user, v.id, now);
  });
}
export function rateVisit(db, user, visitId, input, now = Date.now()) {
  requireRole(user, 'household');
  return db.tx(() => {
    const {v} = loadForUpdate(db, user, visitId, input.version, ['household']);
    if (v.status !== 'completed' || !v.chef_id) fail('Rate a visit after it is completed.', 409);
    if (v.rating) fail('You already rated this visit.', 409);
    const rating = intIn(input.rating, 1, 5, 'Rating');
    const share = !!input.share_consent;
    bump(db, v, {rating, review: clean(input.review, 500), share_consent: share ? 1 : 0}, now);
    if (share) for (const m of v.menu) db.run('INSERT INTO posts(id,chef_id,visit_id,dish_id,caption,verified,created_at) VALUES(?,?,?,?,?,1,?)', id(), v.chef_id, v.id, m.id, `${m.name}, cooked for a ${NEIGHBORHOODS[db.get('SELECT neighborhood FROM households WHERE id=?', v.household_id).neighborhood].name} household`, stampOf(now));
    if (rating >= 4) for (const m of v.menu.slice(0, 2)) db.run('INSERT INTO playbook(id,household_id,kind,text,author_id,author_name,created_at) VALUES(?,?,?,?,?,?,?)', id(), v.household_id, 'favorite', m.name, user.id, user.name, stampOf(now));
    event(db, v.id, user, 'rated', `Rated ${rating}/5.`, now);
    return visitDetail(db, user, v.id, now);
  });
}

// ---------- Issues ----------
export function reportIssue(db, user, visitId, input, now = Date.now()) {
  requireRole(user, 'household', 'chef');
  return db.tx(() => {
    const {v} = loadForUpdate(db, user, visitId, null, ['household', 'chef']);
    const kind = ['quality', 'allergy', 'other'].includes(input.kind) ? input.kind : fail('Choose an issue type.');
    const summary = clean(input.summary, 500) || fail('Describe what happened.');
    db.run(`INSERT INTO issues(id,visit_id,kind,status,priority,summary,created_by,created_at) VALUES(?,?,?,'open',?,?,?,?)`, id(), v.id, kind, kind === 'allergy' ? 'urgent' : 'normal', summary, user.id, stampOf(now));
    event(db, v.id, user, 'issue', `Issue reported (${kind}).`, now);
    notifyOps(db, v.id, kind === 'allergy' ? 'URGENT allergy report' : 'New issue', summary, now);
    return visitDetail(db, user, v.id, now);
  });
}

// ---------- Posts (verified portfolio feed) ----------
export function feed(db, input = {}) {
  const cuisine = CUISINES.includes(input.cuisine) ? input.cuisine : null;
  const diet = DIETS.includes(input.diet) ? input.diet : null;
  return db.all(`SELECT p.*, c.name chef_name, c.photo chef_photo, c.home_neighborhood, d.name dish_name, d.cuisine, d.tags
    FROM posts p JOIN chefs c ON c.id=p.chef_id AND c.status='active' LEFT JOIN dishes d ON d.id=p.dish_id
    ORDER BY p.verified DESC, p.created_at DESC LIMIT 60`).filter(p => (!cuisine || p.cuisine === cuisine) && (!diet || (p.tags || []).includes(diet)));
}
export function createPost(db, user, input, now = Date.now()) {
  requireRole(user, 'chef');
  const c = chefFor(db, user) || fail('Create your profile first.', 404);
  const dish = input.dish_id ? db.get('SELECT * FROM dishes WHERE id=? AND chef_id=? AND active=1', String(input.dish_id), c.id) || fail('Dish not found.', 404) : null;
  const caption = clean(input.caption, 280) || fail('Write a caption.');
  const photo = /^https:\/\//.test(input.photo || '') ? clean(input.photo, 400) : '';
  db.run('INSERT INTO posts(id,chef_id,dish_id,caption,photo,verified,created_at) VALUES(?,?,?,?,?,0,?)', id(), c.id, dish?.id || null, caption, photo, stampOf(now));
  return db.all('SELECT * FROM posts WHERE chef_id=? ORDER BY created_at DESC', c.id);
}

// ---------- Operations ----------
export function opsBoard(db, user, now = Date.now()) {
  requireRole(user, 'ops');
  const today = localToday(now);
  return {
    issues: db.all(`SELECT i.*, v.date, v.start_min, h.name household_name FROM issues i JOIN visits v ON v.id=i.visit_id JOIN households h ON h.id=v.household_id
      WHERE i.status='open' ORDER BY CASE i.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 ELSE 2 END, i.created_at`),
    uncovered: db.all(`SELECT v.*, h.name household_name, h.neighborhood FROM visits v JOIN households h ON h.id=v.household_id WHERE v.status='uncovered' ORDER BY v.date, v.start_min`),
    today: db.all(`SELECT v.*, h.name household_name, c.name chef_name FROM visits v JOIN households h ON h.id=v.household_id LEFT JOIN chefs c ON c.id=v.chef_id WHERE v.date=? AND v.status!='cancelled' ORDER BY v.start_min`, today),
    chefs: db.all('SELECT * FROM chefs ORDER BY CASE status WHEN \'pending\' THEN 0 WHEN \'draft\' THEN 1 ELSE 2 END, name').map(c => ({...c, stats: chefStats(db, c.id), dish_count: dishesOf(db, c.id).length})),
    standby: db.all(`SELECT a.*, c.name chef_name FROM availability a JOIN chefs c ON c.id=a.chef_id WHERE a.kind='standby' AND a.active=1 AND a.date>=? AND a.date<=? ORDER BY a.date, a.start_min`, today, addDays(today, 14)),
    waitlist: db.all('SELECT neighborhood, COUNT(*) n FROM waitlist GROUP BY neighborhood ORDER BY n DESC'),
    metrics: metrics(db, now),
  };
}
export function metrics(db, now = Date.now()) {
  const today = localToday(now);
  const callOuts = db.get("SELECT COUNT(*) n FROM events WHERE kind='call_out'").n;
  const autoCovered = db.get("SELECT COUNT(*) n FROM events WHERE kind='covered'").n;
  const coverageNeeded = db.get("SELECT COUNT(DISTINCT visit_id) n FROM events WHERE kind IN ('covered','uncovered')").n;
  const done = db.get("SELECT COUNT(*) n, SUM(fee+reliability_fee) revenue, SUM(labor+fee+reliability_fee) gbv, AVG(rating) rating FROM visits WHERE status='completed'");
  const firstVisits = db.all(`SELECT household_id, MIN(date) first FROM visits WHERE status IN ('completed') GROUP BY household_id`);
  const cohort = firstVisits.filter(f => f.first <= addDays(today, -56));
  const retained = cohort.filter(f => db.get(`SELECT 1 FROM visits WHERE household_id=? AND date>=? AND status!='cancelled'`, f.household_id, addDays(today, -7)));
  const trueUps = db.all("SELECT grocery_deposit, grocery_actual FROM visits WHERE status='completed' AND grocery_mode='chef_shops' AND grocery_actual>0");
  return {
    active_plans: db.get("SELECT COUNT(*) n FROM plans WHERE status='active'").n,
    completed_visits: done.n || 0, gross_booking_value: done.gbv || 0, platform_revenue: done.revenue || 0,
    avg_rating: done.rating ? Number(done.rating) : null,
    call_outs: callOuts, coverage_events: coverageNeeded, auto_covered: autoCovered,
    backup_fill_rate: coverageNeeded ? autoCovered / coverageNeeded : null,
    fallbacks: db.get("SELECT COUNT(*) n FROM visits WHERE coverage IN ('fallback_offered','fallback_accepted','refunded')").n,
    week8_cohort: cohort.length, week8_retained: retained.length, week8_retention: cohort.length ? retained.length / cohort.length : null,
    grocery_owed: trueUps.reduce((s, r) => s + Math.max(0, groceryTrueUp(r.grocery_deposit, r.grocery_actual)), 0),
    grocery_refunds: trueUps.reduce((s, r) => s + Math.max(0, -groceryTrueUp(r.grocery_deposit, r.grocery_actual)), 0),
  };
}
export function vetChef(db, user, chefId, input, now = Date.now()) {
  requireRole(user, 'ops');
  const c = db.get('SELECT * FROM chefs WHERE id=?', String(chefId)) || fail('Chef not found.', 404);
  const bg = ['pending', 'clear', 'failed'].includes(input.background_check) ? input.background_check : c.background_check;
  const tasting = input.tasting_passed != null ? (input.tasting_passed ? 1 : 0) : c.tasting_passed;
  const food = input.food_handler != null ? (input.food_handler ? 1 : 0) : c.food_handler;
  let status = ['active', 'paused', 'pending'].includes(input.status) ? input.status : c.status;
  if (status === 'active' && !(bg === 'clear' && tasting && food)) fail('Activate only after the background check clears, the tasting passes, and the food handler card is on file.');
  db.run('UPDATE chefs SET background_check=?,tasting_passed=?,food_handler=?,status=?,version=version+1,updated_at=? WHERE id=?', bg, tasting, food, status, stampOf(now), c.id);
  if (status !== c.status) notify(db, c.user_id, null, status === 'active' ? 'You are live' : `Profile ${status}`, status === 'active' ? 'Households in your neighborhoods can now book you.' : 'Your profile status changed.', now);
  return opsBoard(db, user, now);
}
export function assignChef(db, user, visitId, input, now = Date.now()) {
  requireRole(user, 'ops');
  return db.tx(() => {
    const v = db.get('SELECT * FROM visits WHERE id=?', String(visitId)) || fail('Visit not found.', 404);
    if (!['uncovered', 'scheduled', 'menu_proposed', 'menu_approved'].includes(v.status)) fail('This visit cannot be reassigned.', 409);
    const chef = activeChef(db, input.chef_id);
    const h = db.get('SELECT * FROM households WHERE id=?', v.household_id);
    const el = eligibility({...chef}, needOf(h, {tier: v.tier, grocery_mode: v.grocery_mode}));
    if (!el.ok) fail(`${chef.name} is not a fit: ${el.reasons.join('; ')}.`);
    if (!freeFor(db, chef.id, v.date, v.start_min, v.minutes, {allowStandby: true, ignoreVisit: v.id})) fail(`${chef.name} isn't free then.`, 409);
    db.run(`UPDATE visits SET chef_id=?,status=?,coverage=CASE WHEN coverage='none' THEN 'none' ELSE 'covered' END,labor=CASE WHEN coverage='fallback_accepted' THEN 0 ELSE labor END,version=version+1,updated_at=? WHERE id=?`,
      chef.id, v.status === 'uncovered' ? 'scheduled' : v.status, stampOf(now), v.id);
    if (v.status === 'uncovered' && v.coverage === 'fallback_offered') {
      db.run(`UPDATE visits SET coverage='covered' WHERE id=?`, v.id);
      db.run(`UPDATE issues SET status='resolved',resolution=?,owner_name=?,resolved_at=?,version=version+1 WHERE visit_id=? AND kind='coverage' AND status='open'`, `Assigned ${chef.name} manually.`, user.name, stampOf(now), v.id);
    }
    event(db, v.id, user, 'assigned', `${user.name} assigned ${chef.name}.`, now);
    notify(db, chef.user_id, v.id, 'New visit assigned', `${h.name} on ${v.date} at ${clock(v.start_min)}.`, now);
    notify(db, h.user_id, v.id, 'Chef confirmed', `${chef.name} will cook on ${v.date}.`, now);
    return visitDetail(db, user, v.id, now);
  });
}
export function eligibleFor(db, user, visitId) {
  requireRole(user, 'ops');
  const v = db.get('SELECT * FROM visits WHERE id=?', String(visitId)) || fail('Visit not found.', 404);
  const h = db.get('SELECT * FROM households WHERE id=?', v.household_id);
  return rankChefs(db, needOf(h, {tier: v.tier, grocery_mode: v.grocery_mode}), [v.original_chef_id]).map(r => ({
    id: r.chef.id, name: r.chef.name, score: r.score,
    free: !!freeFor(db, r.chef.id, v.date, v.start_min, v.minutes, {allowStandby: true, ignoreVisit: v.id}),
  }));
}
export function resolveIssue(db, user, issueId, input, now = Date.now()) {
  requireRole(user, 'ops');
  return db.tx(() => {
    const i = db.get('SELECT * FROM issues WHERE id=?', String(issueId)) || fail('Issue not found.', 404);
    if (input.version != null && Number(input.version) !== i.version) fail('This issue changed. Refresh and try again.', 409);
    if (i.status !== 'open') fail('This issue is already resolved.', 409);
    const resolution = clean(input.resolution, 400) || fail('Write what was done.');
    db.run(`UPDATE issues SET status='resolved',resolution=?,owner_name=?,resolved_at=?,version=version+1 WHERE id=?`, resolution, user.name, stampOf(now), i.id);
    const v = db.get('SELECT * FROM visits WHERE id=?', i.visit_id);
    if (i.kind === 'coverage' && v.coverage === 'fallback_accepted' && v.status === 'uncovered') {
      db.run(`UPDATE visits SET status='completed',version=version+1,updated_at=? WHERE id=?`, stampOf(now), v.id);
      event(db, v.id, user, 'fallback_delivered', 'Groceries and prepped kit delivered.', now);
    }
    event(db, i.visit_id, user, 'issue_resolved', `Issue resolved: ${resolution}`, now);
    notify(db, db.get('SELECT user_id FROM households WHERE id=?', v.household_id).user_id, v.id, 'Issue resolved', resolution, now);
    return opsBoard(db, user, now);
  });
}

// ---------- Bootstrap ----------
export function bootstrap(db, user, now = Date.now()) {
  const base = {user, catalog: {tiers: TIERS, groceryModes: GROCERY_MODES, neighborhoods: NEIGHBORHOODS, diets: DIETS, allergens: ALLERGENS, cuisines: CUISINES, checklist: CHECKLIST}, today: localToday(now)};
  if (!user) return base;
  const unread = db.get('SELECT COUNT(*) n FROM notifications WHERE user_id=? AND read_at IS NULL', user.id).n;
  if (user.role === 'household') return {...base, unread, household: myHousehold(db, user), plans: myPlans(db, user, now), visits: myVisits(db, user, now)};
  if (user.role === 'chef') return {...base, unread, chef: myChef(db, user), visits: myVisits(db, user, now), availability: chefFor(db, user) ? myAvailability(db, user, now) : []};
  return {...base, unread};
}
export {AppError};
