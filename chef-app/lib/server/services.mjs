// Business logic. Every money figure is recomputed here; the browser only previews.
import {randomUUID, randomBytes, createHash} from 'node:crypto';
import {j} from './db.mjs';
import {
  BRAND, TIERS, GROCERY_MODES, NEIGHBORHOODS, PILOT_NEIGHBORHOODS, DIETS, ALLERGENS, CUISINES, GOALS, GOALS_OFFERED, CHECKLIST, PLAN_BACKUP_INCLUDED, ACTIVE_STATES,
  MENU_LOCK_HOURS, AppError, fail, clean, listOf, intIn, isoDate, minuteOfDay, quote, visitMinutes, cancellationCharge,
  allergenConflicts, dietGaps, eligibility, scoreChef, hoursUntil, localToday, addDays, weekday, nextWeekday, clock,
  DAY_NAMES, money, groceryTrueUp, groceryCap, billableGroceries, localToUtc, bayesRating, callOutRate, slotStart,
} from '../domain.mjs';

export const MIN_LEAD_HOURS = 24;      // bookings must start at least this far ahead
export const TRAVEL_BUFFER = 30;       // minutes kept free between a chef's visits
// Sequential async array helpers: queries in a transaction share one connection.
const filterAsync = async (arr, fn) => { const out = []; for (const x of arr) if (await fn(x)) out.push(x); return out; };
const mapAsync = async (arr, fn) => { const out = []; for (let i = 0; i < arr.length; i++) out.push(await fn(arr[i], i)); return out; };

export const PLAN_HORIZON = 4;         // visits kept scheduled ahead for each plan
export const OFFER_MINUTES = 45;       // a covering chef has this long to accept
export const LATE_HOURS = 6;           // inside this window offers go to several chefs at once
export const URGENT_HOURS = 3;         // inside this window ops is paged on every call-out
export const RECEIPT_WINDOW_HOURS = 48; // receipts accepted this long after completion
export const OPENINGS_DAYS = 28;       // how far ahead the booking screen looks
const SESSION_DAYS = 14;
const ACTIVE_SQL = `(${ACTIVE_STATES.map(s => `'${s}'`).join(',')})`;

const id = () => randomUUID();
const stampOf = now => new Date(now).toISOString();

// ---------- Sessions ----------
export async function signIn(db, userId, now = Date.now()) {
  const user = await db.get('SELECT * FROM users WHERE id=?', String(userId || ''));
  if (!user) fail('Choose an account to continue.', 404);
  const token = randomBytes(32).toString('base64url');
  await db.run('INSERT INTO sessions(token,user_id,expires_at) VALUES(?,?,?)', token, user.id, stampOf(now + SESSION_DAYS * 864e5));
  return {token, user};
}
export async function sessionUser(db, token, now = Date.now()) {
  if (!token) return null;
  const row = await db.get('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires_at>?', token, stampOf(now));
  return row || null;
}
export const signOut = async (db, token) => { if (token) await db.run('DELETE FROM sessions WHERE token=?', token); };

// Email sign-in links. Only a hash of the token is stored; links work once and expire after 15 minutes.
export const LOGIN_MINUTES = 15;
const hashToken = t => createHash('sha256').update(t).digest('hex');
export async function requestLogin(db, email, now = Date.now(), bookingDraft = null) {
  const user = await db.get('SELECT * FROM users WHERE email=?', clean(email, 120).toLowerCase());
  if (!user) return null; // callers respond identically either way, so emails can't be probed
  const token = randomBytes(32).toString('base64url');
  await db.run('INSERT INTO login_tokens(token_hash,user_id,expires_at,booking_draft) VALUES(?,?,?,?)',
    hashToken(token), user.id, stampOf(now + LOGIN_MINUTES * 60000), user.role === 'household' && bookingDraft ? j(bookingDraft) : null);
  return {token, user};
}
export async function verifyLogin(db, token, now = Date.now()) {
  return db.tx(async () => {
    const t = stampOf(now);
    const row = await db.get(`UPDATE login_tokens SET used_at=?
      WHERE token_hash=? AND used_at IS NULL AND expires_at>? RETURNING user_id, booking_draft`, t, hashToken(String(token || '')), t);
    if (!row) fail('This sign-in link has expired. Request a new one.', 401);
    const session = await signIn(db, row.user_id, now);
    await db.run('UPDATE login_tokens SET booking_draft=NULL WHERE token_hash=?', hashToken(String(token || '')));
    return {...session, bookingDraft: row.booking_draft};
  });
}
// Fixed-window rate limit stored in SQLite so it holds across restarts and processes.
export async function hit(db, key, limit, windowMs, now = Date.now()) {
  const bucket = Math.floor(now / windowMs), k = `${key}:${bucket}`;
  await db.run('INSERT INTO rate_limits(key,count,expires_at) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=rate_limits.count+1', k, (bucket + 1) * windowMs);
  if ((await db.get('SELECT count FROM rate_limits WHERE key=?', k)).count > limit) fail('Too many requests. Wait a minute and try again.', 429);
}

export async function createAccount(db, input, now = Date.now()) {
  const role = ['household', 'chef'].includes(input.role) ? input.role : fail('Choose household or chef.');
  const name = clean(input.name, 80) || fail('Enter your name.');
  const email = clean(input.email, 120).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail('Enter a valid email.');
  if (await db.get('SELECT 1 FROM users WHERE email=?', email)) fail('You already have an account with that email. Sign in instead.', 409);
  const user = {id: id(), name, email, role, created_at: stampOf(now)};
  await db.run('INSERT INTO users(id,name,email,role,created_at) VALUES(?,?,?,?,?)', user.id, user.name, user.email, user.role, user.created_at);
  return user;
}
export const demoAccounts = async db => await db.all('SELECT id,name,role FROM users ORDER BY role, name');

const requireRole = (user, ...roles) => { if (!user) fail('Sign in to continue.', 401); if (!roles.includes(user.role)) fail('This action is not available for your account.', 403); };

// ---------- Notifications ----------
async function notify(db, userId, visitId, title, body, now) {
  if (!userId) return;
  await db.run('INSERT INTO notifications(id,user_id,visit_id,title,body,created_at) VALUES(?,?,?,?,?,?)', id(), userId, visitId, clean(title, 120), clean(body, 400), stampOf(now));
}
async function notifyOps(db, visitId, title, body, now) {
  for (const o of await db.all("SELECT id FROM users WHERE role='ops'")) await notify(db, o.id, visitId, title, body, now);
}
export async function notifications(db, user) {
  requireRole(user, 'household', 'chef', 'ops');
  return await db.all('SELECT * FROM notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 50', user.id);
}
export async function markNotificationsRead(db, user, now = Date.now()) {
  requireRole(user, 'household', 'chef', 'ops');
  await db.run('UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL', stampOf(now), user.id);
  return {ok: true};
}
async function event(db, visitId, user, kind, message, now) {
  await db.run('INSERT INTO events(id,visit_id,actor_id,actor_name,kind,message,created_at) VALUES(?,?,?,?,?,?,?)', id(), visitId, user?.id || 'system', user?.name || BRAND.name, kind, clean(message, 400), stampOf(now));
}

// ---------- Households ----------
const householdFor = async (db, user) => await db.get('SELECT * FROM households WHERE user_id=?', user.id);
export async function myHousehold(db, user) {
  requireRole(user, 'household');
  const h = await householdFor(db, user);
  if (!h) return null;
  return {...h, playbook: await playbookOf(db, h.id), waitlisted: !PILOT_NEIGHBORHOODS.includes(h.neighborhood)};
}
export async function saveHousehold(db, user, input, now = Date.now()) {
  requireRole(user, 'household');
  const existing = await householdFor(db, user);
  if (existing && input.version != null && Number(input.version) !== existing.version) fail('Your profile changed in another tab. Refresh and try again.', 409);
  const neighborhood = NEIGHBORHOODS[input.neighborhood] ? input.neighborhood : fail('Choose your neighborhood.');
  const tier = TIERS[input.tier] ? input.tier : 'meal_prep';
  const groceryMode = GROCERY_MODES[input.grocery_mode] ? input.grocery_mode : 'chef_shops';
  const h = {
    name: clean(input.name, 80) || fail('Name your household, for example "The Park family".'),
    neighborhood, address: input.address !== undefined ? clean(input.address, 160) : existing?.address || '', people: intIn(input.people, 1, 20, 'People'),
    diets: listOf(input.diets, DIETS, 'diets'), allergies: listOf(input.allergies, ALLERGENS, 'allergies'),
    cuisines: listOf(input.cuisines, CUISINES, 'cuisines'), goals: listOf(input.goals, GOALS, 'goals'), dislikes: clean(input.dislikes, 300),
    other_allergies: input.other_allergies !== undefined ? clean(input.other_allergies, 200) : existing?.other_allergies || '',
    kitchen_notes: clean(input.kitchen_notes, 500), access_notes: input.access_notes !== undefined ? clean(input.access_notes, 300) : existing?.access_notes || '',
    budget: input.budget ? intIn(input.budget, 0, 500000, 'Weekly budget') : 0, tier, grocery_mode: groceryMode,
  };
  return await db.tx(async () => {
    const t = stampOf(now);
    if (existing) {
      await db.run(`UPDATE households SET name=?,neighborhood=?,address=?,people=?,diets=?,allergies=?,other_allergies=?,cuisines=?,goals=?,dislikes=?,kitchen_notes=?,access_notes=?,budget=?,tier=?,grocery_mode=?,version=version+1,updated_at=? WHERE id=?`,
        h.name, h.neighborhood, h.address, h.people, j(h.diets), j(h.allergies), h.other_allergies, j(h.cuisines), j(h.goals), h.dislikes, h.kitchen_notes, h.access_notes, h.budget, h.tier, h.grocery_mode, t, existing.id);
    } else {
      await db.run(`INSERT INTO households(id,user_id,name,neighborhood,address,people,diets,allergies,other_allergies,cuisines,goals,dislikes,kitchen_notes,access_notes,budget,tier,grocery_mode,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id(), user.id, h.name, h.neighborhood, h.address, h.people, j(h.diets), j(h.allergies), h.other_allergies, j(h.cuisines), j(h.goals), h.dislikes, h.kitchen_notes, h.access_notes, h.budget, h.tier, h.grocery_mode, t, t);
    }
    if (!PILOT_NEIGHBORHOODS.includes(neighborhood)) await db.run('INSERT INTO waitlist(id,user_id,neighborhood,created_at) VALUES(?,?,?,?) ON CONFLICT DO NOTHING', id(), user.id, neighborhood, t);
    const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
    if (existing && (!same(existing.allergies, h.allergies) || !same(existing.diets, h.diets) || existing.neighborhood !== h.neighborhood))
      await recheckHouseholdVisits(db, await householdFor(db, user), user, now);
    if (existing && (existing.other_allergies || '') !== h.other_allergies && h.other_allergies) {
      for (const v of await db.all("SELECT * FROM visits WHERE household_id=? AND status IN ('shopping','cooking')", existing.id)) {
        await openIssue(db, v.id, 'allergy', 'urgent', 'Other allergies changed during the visit. Contact the household and chef immediately.', user.id, now);
        const chef = await db.get('SELECT user_id FROM chefs WHERE id=?', v.chef_id);
        if (chef) await notify(db, chef.user_id, v.id, 'Stop and check updated allergies', 'The household updated their allergies. Confirm the changes with the household before continuing.', now);
        await bump(db, v, {allergy_recheck: 1}, now);
      }
      // Free-text allergies can't be filtered on, so tell each chef with an upcoming visit, and make them confirm again.
      for (const v of await db.all(`SELECT * FROM visits WHERE household_id=? AND status IN ('scheduled','menu_proposed','menu_approved') AND chef_id IS NOT NULL`, existing.id)) {
        if (v.status !== 'scheduled') await bump(db, v, {status: 'scheduled', menu_feedback: 'Allergies were updated: please check the menu again.'}, now);
        const cu = await db.get('SELECT user_id FROM chefs WHERE id=?', v.chef_id);
        if (cu) await notify(db, cu.user_id, v.id, 'Allergies updated', `${h.name} added other allergies: ${h.other_allergies}. Check your menu for ${v.date}.`, now);
      }
    }
    return await myHousehold(db, user);
  });
}
const playbookOf = async (db, householdId) => await db.all('SELECT * FROM playbook WHERE household_id=? ORDER BY created_at DESC', householdId);

// Who may read or add to a household's playbook: the household, ops, and chefs with a current relationship:
// assigned, named backup or holding an open cover offer for a visit in the next 30 days, cooked for them in the
// last 14 days, or primary/backup on their active plan. Access ends when the relationship does.
async function canBrief(db, user, householdId, now = Date.now()) {
  if (user.role === 'ops') return true;
  if (user.role === 'household') return (await householdFor(db, user))?.id === householdId;
  const chef = await chefFor(db, user);
  if (!chef) return false;
  const today = localToday(now);
  return !!await db.get(`SELECT 1 FROM visits v WHERE v.household_id=? AND (
        (v.status IN ${ACTIVE_SQL} AND v.date BETWEEN ? AND ? AND (v.chef_id=? OR v.backup_chef_id=?
          OR EXISTS (SELECT 1 FROM cover_offers o WHERE o.visit_id=v.id AND o.chef_id=? AND o.status='offered')))
     OR (v.status='completed' AND v.chef_id=? AND v.date>=?)) LIMIT 1`,
      householdId, addDays(today, -1), addDays(today, 30), chef.id, chef.id, chef.id, chef.id, addDays(today, -14))
    || !!await db.get(`SELECT 1 FROM plans WHERE household_id=? AND status='active' AND (chef_id=? OR backup_chef_id=?)`, householdId, chef.id, chef.id);
}
export async function addPlaybookEntry(db, user, input, now = Date.now()) {
  requireRole(user, 'household', 'chef', 'ops');
  const householdId = user.role === 'household' ? (await householdFor(db, user))?.id : String(input.household_id || '');
  if (!householdId || !await canBrief(db, user, householdId, now)) fail('You cannot edit this household’s playbook.', 403);
  const kind = ['favorite', 'avoid', 'note'].includes(input.kind) ? input.kind : fail('Choose favorite, avoid or note.');
  const text = clean(input.text, 300) || fail('Write the playbook entry.');
  await db.run('INSERT INTO playbook(id,household_id,kind,text,author_id,author_name,created_at) VALUES(?,?,?,?,?,?,?)', id(), householdId, kind, text, user.id, user.name, stampOf(now));
  return await playbookOf(db, householdId);
}
export async function removePlaybookEntry(db, user, entryId, now = Date.now()) {
  requireRole(user, 'household', 'ops');
  const e = await db.get('SELECT * FROM playbook WHERE id=?', String(entryId));
  if (!e || !await canBrief(db, user, e.household_id, now)) fail('Entry not found.', 404);
  await db.run('DELETE FROM playbook WHERE id=?', e.id);
  return await playbookOf(db, e.household_id);
}

// ---------- Chefs ----------
const chefFor = async (db, user) => await db.get('SELECT * FROM chefs WHERE user_id=?', user.id);
const dishesOf = async (db, chefId) => await db.all('SELECT * FROM dishes WHERE chef_id=? AND active=1 ORDER BY times_cooked DESC, name', chefId);
// Chef stats live in chef_stats and are updated on write, so matching never scans visits or events.
const STATS0 = {completed: 0, call_outs: 0, gaps: 0, rating_sum: 0, rating_n: 0, repeat_households: 0};
export const statsOf = async (db, chefId) => await db.get('SELECT * FROM chef_stats WHERE chef_id=?', chefId) || {...STATS0, chef_id: chefId};
export const publicStats = s => ({completed: s.completed || 0, cancelled: s.call_outs || 0, gaps: s.gaps || 0,
  rating: s.rating_n ? s.rating_sum / s.rating_n : null, reviews: s.rating_n || 0, repeat_households: s.repeat_households || 0});
export const chefStats = async (db, chefId) => publicStats(await statsOf(db, chefId));
async function bumpStat(db, chefId, field, by = 1) {
  if (!chefId || !(field in STATS0)) return;
  await db.run(`INSERT INTO chef_stats(chef_id, ${field}) VALUES(?, ?) ON CONFLICT(chef_id) DO UPDATE SET ${field}=chef_stats.${field}+excluded.${field}`, chefId, by);
}
// Full rebuild from source tables: used after seeding, migrations, or to audit the counters.
export async function recomputeStats(db) {
  await db.tx(async () => {
    await db.run('DELETE FROM chef_stats');
    await db.run(`INSERT INTO chef_stats(chef_id, completed, rating_sum, rating_n, call_outs, gaps, repeat_households)
      SELECT c.id,
        (SELECT COUNT(*) FROM visits v WHERE v.chef_id=c.id AND v.status='completed'),
        (SELECT COALESCE(SUM(rating),0) FROM visits v WHERE v.chef_id=c.id AND v.rating IS NOT NULL),
        (SELECT COUNT(rating) FROM visits v WHERE v.chef_id=c.id AND v.rating IS NOT NULL),
        (SELECT COUNT(*) FROM events e WHERE e.kind='call_out' AND e.actor_id=c.user_id),
        (SELECT COUNT(*) FROM events e WHERE e.kind='primary_unavailable' AND e.actor_id=c.user_id),
        (SELECT COUNT(*) FROM (SELECT household_id FROM visits v WHERE v.chef_id=c.id AND v.status='completed' GROUP BY household_id HAVING COUNT(*)>=3))
      FROM chefs c`);
  });
}
export async function publicChef(db, chefId) {
  const c = await db.get('SELECT * FROM chefs WHERE id=?', String(chefId));
  if (!c || c.status !== 'active') fail('Chef not found.', 404);
  return {id: c.id, name: c.name, bio: c.bio, photo: c.photo, home_neighborhood: c.home_neighborhood, neighborhoods: c.neighborhoods, availability_confirmed_at: c.availability_confirmed_at || null,
    tiers: c.tiers, diets: c.diets, allergy_safe: c.allergy_safe, hourly_rate: c.hourly_rate, food_handler: !!c.food_handler, checks: {background: c.background_check === 'clear', tasting: !!c.tasting_passed, food_handler: !!c.food_handler},
    dishes: await dishesOf(db, c.id), stats: await chefStats(db, c.id),
    reviews: (await latestReviews(db, [c.id], 6)).get(c.id) || [],
    posts: await db.all('SELECT * FROM posts WHERE chef_id=? ORDER BY created_at DESC LIMIT 12', c.id)};
}
// Public browsing for visitors without an account: active chefs who serve a neighborhood and offer a service,
// best-reviewed and most reliable first. No household data is involved, so no fit score here.
export async function browseChefs(db, input = {}) {
  const area = NEIGHBORHOODS[input.neighborhood] ? input.neighborhood : '';
  const tier = TIERS[input.service] ? input.service : '';
  const limit = Math.min(24, Math.max(1, Number(input.limit) || 12));
  const rows = await db.all(`SELECT c.*, s.completed, s.call_outs, s.gaps, s.rating_sum, s.rating_n, s.repeat_households
    FROM chefs c LEFT JOIN chef_stats s ON s.chef_id=c.id WHERE c.status='active'`);
  const matched = rows.filter(c => (!area || c.neighborhoods.includes(area)) && (!tier || c.tiers.includes(tier)));
  const list = matched.map(c => ({c, rank: bayesRating(c) - 2 * callOutRate(c) + Math.min(c.completed || 0, 40) / 400}))
    .sort((a, b) => b.rank - a.rank || a.c.name.localeCompare(b.c.name)).slice(0, limit).map(x => x.c);
  const dishes = list.length ? await db.all(`SELECT chef_id, name FROM dishes WHERE active=1 AND chef_id IN (${list.map(() => '?').join(',')})
    ORDER BY times_cooked DESC, name`, ...list.map(c => c.id)) : [];
  const reviews = await latestReviews(db, list.map(c => c.id), 1);
  const dishPhotos = list.length ? await db.all(`SELECT chef_id, photo FROM dishes WHERE active=1 AND photo<>'' AND chef_id IN (${list.map(() => '?').join(',')}) ORDER BY times_cooked DESC`, ...list.map(c => c.id)) : [];
  return {total: matched.length,
    chefs: list.map(c => ({id: c.id, name: c.name, bio: c.bio, photo: c.photo, review: reviews.get(c.id)?.[0] || null,
      dish_photos: dishPhotos.filter(d => d.chef_id === c.id).slice(0, 3).map(d => d.photo), home_neighborhood: c.home_neighborhood, neighborhoods: c.neighborhoods,
      tiers: c.tiers, diets: c.diets, allergy_safe: c.allergy_safe, hourly_rate: c.hourly_rate, food_handler: !!c.food_handler, checks: {background: c.background_check === 'clear', tasting: !!c.tasting_passed, food_handler: !!c.food_handler},
      dishes: dishes.filter(d => d.chef_id === c.id).slice(0, 3).map(d => d.name), stats: publicStats(c)}))};
}
export async function myChef(db, user) {
  requireRole(user, 'chef');
  const c = await chefFor(db, user);
  if (!c) return null;
  return {...c, dishes: await dishesOf(db, c.id), stats: await chefStats(db, c.id)};
}
// Profile edits. Once a chef is active, anything that widens who they can be matched with (areas, services, diets,
// allergy training) waits for ops review. Narrowing applies at once and re-checks their upcoming visits.
const SAFETY_FIELDS = ['neighborhoods', 'tiers', 'diets', 'allergy_safe'];
export async function saveChef(db, user, input, now = Date.now()) {
  requireRole(user, 'chef');
  const existing = await chefFor(db, user);
  if (existing && input.version != null && Number(input.version) !== existing.version) fail('Your profile changed in another tab. Refresh and try again.', 409);
  const areas = listOf(input.neighborhoods, Object.keys(NEIGHBORHOODS), 'neighborhoods');
  if (!areas.length) fail('Choose at least one neighborhood you serve.');
  const tiers = listOf(input.tiers, Object.keys(TIERS), 'services');
  if (!tiers.length) fail('Choose at least one service.');
  const c = {name: clean(input.name, 80) || fail('Enter the name clients will see.'), bio: clean(input.bio, 600),
    home_neighborhood: NEIGHBORHOODS[input.home_neighborhood] ? input.home_neighborhood : fail('Choose your home neighborhood.'),
    neighborhoods: areas, tiers, diets: listOf(input.diets, DIETS, 'diets'), allergy_safe: listOf(input.allergy_safe, ALLERGENS, 'allergy training'),
    hourly_rate: intIn(input.hourly_rate, 2500, 20000, 'Hourly rate (cents)'), photo: input.photo === undefined ? (existing?.photo || '') : photoRef(input.photo)};
  const t = stampOf(now);
  return await db.tx(async () => {
    if (existing) {
      let pending = existing.pending_changes || {}, narrowed = false;
      if (existing.status === 'active') {
        pending = {};
        for (const f of SAFETY_FIELDS) {
          const added = c[f].filter(x => !existing[f].includes(x));
          if (added.length) pending[f] = added;
          if (existing[f].some(x => !c[f].includes(x))) narrowed = true;
          c[f] = existing[f].filter(x => c[f].includes(x));
        }
        if (Object.keys(pending).length) await notifyOps(db, null, 'Chef profile changes to review',
          `${c.name} asked to add: ${Object.entries(pending).map(([k, v]) => `${k.replace('_', ' ')}: ${v.join(', ')}`).join('; ')}.`, now);
      }
      await db.run('UPDATE chefs SET name=?,bio=?,home_neighborhood=?,neighborhoods=?,tiers=?,diets=?,allergy_safe=?,hourly_rate=?,photo=?,pending_changes=?,version=version+1,updated_at=? WHERE id=?',
        c.name, c.bio, c.home_neighborhood, j(c.neighborhoods), j(c.tiers), j(c.diets), j(c.allergy_safe), c.hourly_rate, c.photo, JSON.stringify(pending), t, existing.id);
      if (narrowed) await recheckChefVisits(db, existing.id, user, `${c.name} changed what they offer`, now);
    } else {
      await db.run('INSERT INTO chefs(id,user_id,name,bio,home_neighborhood,neighborhoods,tiers,diets,allergy_safe,hourly_rate,photo,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
        id(), user.id, c.name, c.bio, c.home_neighborhood, j(c.neighborhoods), j(c.tiers), j(c.diets), j(c.allergy_safe), c.hourly_rate, c.photo, t, t);
    }
    return await myChef(db, user);
  });
}
export async function submitChef(db, user) {
  requireRole(user, 'chef');
  const c = await chefFor(db, user) || fail('Create your profile first.', 404);
  if (c.status !== 'draft') fail('Your profile is already submitted.', 409);
  if ((await dishesOf(db, c.id)).length < 3) fail('Add at least three dishes you cook before submitting.');
  await db.run("UPDATE chefs SET status='pending',version=version+1 WHERE id=?", c.id);
  return await myChef(db, user);
}
export async function addDish(db, user, input, now = Date.now()) {
  requireRole(user, 'chef');
  const c = await chefFor(db, user) || fail('Create your profile first.', 404);
  const name = clean(input.name, 80) || fail('Name the dish.');
  const cuisine = CUISINES.includes(input.cuisine) ? input.cuisine : fail('Choose a cuisine.');
  await db.run('INSERT INTO dishes(id,chef_id,name,cuisine,tags,allergens,created_at) VALUES(?,?,?,?,?,?,?)', id(), c.id, name, cuisine,
    j(listOf(input.tags, DIETS, 'diet tags')), j(listOf(input.allergens, ALLERGENS, 'allergens')), stampOf(now));
  return await dishesOf(db, c.id);
}
// ---------- Photos ----------
// Pictures are resized in the browser (max 1600px, about 300 KB) and checked here by their first bytes, not their name.
export const PHOTO_MAX_BYTES = 600 * 1024;
const PHOTO_TYPES = {'image/jpeg': b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/png': b => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  'image/webp': b => b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50};
export const photoRef = v => typeof v === 'string' && /^\/api\/photos\/[0-9a-f-]{36}$/.test(v) ? v : (/^https:\/\//.test(v || '') ? clean(v, 400) : '');
export async function savePhoto(db, user, mime, bytes, now = Date.now()) {
  requireRole(user, 'chef', 'ops');
  if (!PHOTO_TYPES[mime]) fail('Upload a JPEG, PNG or WebP picture.', 415);
  if (!bytes.length) fail('That picture is empty.');
  if (bytes.length > PHOTO_MAX_BYTES) fail('That picture is too large. Try a smaller one.', 413);
  if (!PHOTO_TYPES[mime](bytes)) fail('That file is not a picture we can use.', 415);
  const pid = id();
  await db.run('INSERT INTO photos(id,owner_id,mime,bytes,size,created_at) VALUES(?,?,?,?,?,?)', pid, user.id, mime, bytes, bytes.length, stampOf(now));
  return {id: pid, url: `/api/photos/${pid}`};
}
export async function getPhoto(db, photoId) {
  if (!/^[0-9a-f-]{36}$/.test(String(photoId))) fail('Not found.', 404);
  const p = await db.get('SELECT mime, bytes FROM photos WHERE id=?', String(photoId)) || fail('Not found.', 404);
  return {mime: p.mime, bytes: p.bytes instanceof Uint8Array ? p.bytes : new Uint8Array(p.bytes)};
}
// A photo can only be attached by the chef who uploaded it.
async function ownPhoto(db, user, ref) {
  const r = photoRef(ref);
  if (!r) return '';
  if (r.startsWith('/api/photos/') && !await db.get('SELECT 1 FROM photos WHERE id=? AND owner_id=?', r.slice(12), user.id)) fail('Upload the picture again.', 403);
  return r;
}
export async function setChefPhoto(db, user, input, now = Date.now()) {
  requireRole(user, 'chef');
  const c = await chefFor(db, user) || fail('Create your profile first.', 404);
  await db.run('UPDATE chefs SET photo=?,version=version+1,updated_at=? WHERE id=?', await ownPhoto(db, user, input.photo), stampOf(now), c.id);
  return await myChef(db, user);
}
export async function setDishPhoto(db, user, dishId, input) {
  requireRole(user, 'chef');
  const c = await chefFor(db, user) || fail('Create your profile first.', 404);
  const r = await db.run('UPDATE dishes SET photo=? WHERE id=? AND chef_id=? AND active=1', await ownPhoto(db, user, input.photo), String(dishId), c.id);
  if (!r.changes) fail('Dish not found.', 404);
  return await dishesOf(db, c.id);
}

// ---------- Analytics ----------
// Anonymous funnel events only: a fixed list of names, a random browser id, a path and a few known properties.
export const TRACKED = ['landing_view', 'search_submit', 'browse_view', 'chef_profile_view', 'quiz_start', 'quiz_complete', 'matches_view',
  'booking_sheet_open', 'signup_view', 'signup_complete', 'cook_page_view', 'chef_apply_start'];
const TRACK_PROPS = ['service', 'neighborhood', 'chef_id', 'tier', 'kind', 'source', 'results'];
export async function track(db, user, input, now = Date.now()) {
  const name = TRACKED.includes(input.name) ? input.name : fail('Unknown event.');
  const anon = /^[a-z0-9-]{8,64}$/i.test(String(input.anon || '')) ? String(input.anon) : fail('Missing id.');
  const props = {};
  for (const k of TRACK_PROPS) if (input.props?.[k] != null) props[k] = clean(input.props[k], 60);
  await db.run('INSERT INTO analytics_events(id,name,anon_id,user_id,role,path,props,created_at) VALUES(?,?,?,?,?,?,?,?)',
    id(), name, anon, user?.id || null, user?.role || 'guest', clean(input.path, 120).replace(/\?.*$/, ''), j(props), stampOf(now));
  return {ok: true};
}
// The pilot funnel for the last N days: people (browser ids) at each step, then bookings from the real tables.
export async function funnel(db, now = Date.now(), days = 30) {
  const since = stampOf(now - days * 864e5);
  const people = async name => Number((await db.get('SELECT COUNT(DISTINCT anon_id) n FROM analytics_events WHERE name=? AND created_at>=?', name, since)).n);
  const steps = [
    ['Visited the home page', await people('landing_view')],
    ['Searched or took the quiz', Number((await db.get("SELECT COUNT(DISTINCT anon_id) n FROM analytics_events WHERE name IN ('search_submit','quiz_complete') AND created_at>=?", since)).n)],
    ['Saw matches with prices', await people('matches_view')],
    ['Opened a booking sheet', await people('booking_sheet_open')],
    ['Created an account (household)', Number((await db.get("SELECT COUNT(*) n FROM users WHERE role='household' AND created_at>=?", since)).n)],
    ['Booked a trial', Number((await db.get('SELECT COUNT(*) n FROM visits WHERE trial=1 AND created_at>=?', since)).n)],
    ['Trial completed', Number((await db.get("SELECT COUNT(*) n FROM visits WHERE trial=1 AND status='completed' AND created_at>=?", since)).n)],
    ['Started a weekly plan', Number((await db.get('SELECT COUNT(*) n FROM plans WHERE created_at>=?', since)).n)],
  ];
  return {days, steps: steps.map(([label, n]) => ({label, n}))};
}

export async function removeDish(db, user, dishId) {
  requireRole(user, 'chef');
  const c = await chefFor(db, user) || fail('Create your profile first.', 404);
  const r = await db.run('UPDATE dishes SET active=0 WHERE id=? AND chef_id=?', String(dishId), c.id);
  if (!r.changes) fail('Dish not found.', 404);
  return await dishesOf(db, c.id);
}
// Undo for a removed dish (removal only hides it).
export async function restoreDish(db, user, dishId) {
  requireRole(user, 'chef');
  const c = await chefFor(db, user) || fail('Create your profile first.', 404);
  const r = await db.run('UPDATE dishes SET active=1 WHERE id=? AND chef_id=?', String(dishId), c.id);
  if (!r.changes) fail('Dish not found.', 404);
  return await dishesOf(db, c.id);
}

// ---------- Availability ----------
export async function myAvailability(db, user, now = Date.now()) {
  requireRole(user, 'chef');
  const c = await chefFor(db, user) || fail('Create your profile first.', 404);
  return await db.all('SELECT * FROM availability WHERE chef_id=? AND active=1 AND date>=? ORDER BY date,start_min', c.id, localToday(now));
}
export async function addAvailability(db, user, input, now = Date.now()) {
  requireRole(user, 'chef');
  const c = await chefFor(db, user) || fail('Create your profile first.', 404);
  const date = isoDate(input.date), start = minuteOfDay(input.start_min, 'Start'), end = intIn(input.end_min, 1, 1440, 'End');
  if (end <= start) fail('End time must be after the start time.');
  if (end - start < 120) fail('Blocks must be at least 2 hours.');
  if (date < localToday(now)) fail('Choose today or a future date.');
  const kind = input.kind === 'standby' ? 'standby' : 'work';
  const weeks = input.repeat_weeks ? intIn(input.repeat_weeks, 1, 12, 'Repeat weeks') : 1;
  return await db.tx(async () => {
    for (let w = 0; w < weeks; w++) {
      const d = addDays(date, 7 * w);
      const overlap = await db.get('SELECT 1 FROM availability WHERE chef_id=? AND date=? AND active=1 AND start_min<? AND end_min>?', c.id, d, end, start);
      if (overlap) fail(`You already have a block overlapping ${d}.`, 409);
      await db.run('INSERT INTO availability(id,chef_id,date,start_min,end_min,kind) VALUES(?,?,?,?,?,?)', id(), c.id, d, start, end, kind);
    }
    return await myAvailability(db, user, now);
  });
}
// "Your usual week": the same hours on chosen weekdays for the next N weeks. Days that already overlap are skipped, not errors.
export async function setUsualWeek(db, user, input, now = Date.now()) {
  requireRole(user, 'chef');
  const c = await chefFor(db, user) || fail('Create your profile first.', 404);
  const days = Array.isArray(input.weekdays) ? [...new Set(input.weekdays.map(Number))].filter(d => d >= 0 && d <= 6) : [];
  if (!days.length) fail('Pick at least one day of the week.');
  const start = minuteOfDay(input.start_min, 'Start'), end = intIn(input.end_min, 1, 1440, 'End');
  if (end <= start) fail('End time must be after the start time.');
  if (end - start < 120) fail('Blocks must be at least 2 hours.');
  const weeks = intIn(input.weeks || 4, 1, 12, 'Weeks');
  const kind = input.kind === 'standby' ? 'standby' : 'work';
  const today = localToday(now);
  const from = input.from ? isoDate(input.from) : today;
  if (from < today) fail('Choose today or a future date.');
  return await db.tx(async () => {
    let added = 0, skipped = 0;
    for (let i = 0; i < weeks * 7; i++) {
      const d = addDays(from, i);
      if (!days.includes(weekday(d))) continue;
      if (await db.get('SELECT 1 FROM availability WHERE chef_id=? AND date=? AND active=1 AND start_min<? AND end_min>?', c.id, d, end, start)) { skipped++; continue; }
      await db.run('INSERT INTO availability(id,chef_id,date,start_min,end_min,kind) VALUES(?,?,?,?,?,?)', id(), c.id, d, start, end, kind);
      added++;
    }
    return {added, skipped, availability: await myAvailability(db, user, now)};
  });
}
// Mark whole days off. A day with a booked visit keeps its time: the chef calls out of the visit instead, so a backup is found.
export async function clearDays(db, user, input, now = Date.now()) {
  requireRole(user, 'chef');
  const c = await chefFor(db, user) || fail('Create your profile first.', 404);
  const dates = Array.isArray(input.dates) ? [...new Set(input.dates.map(d => isoDate(d)))] : [];
  if (!dates.length || dates.length > 120) fail('Pick 1 to 120 days.');
  return await db.tx(async () => {
    let cleared = 0; const kept = [];
    for (const d of dates) {
      if (await db.get(`SELECT 1 FROM visits WHERE chef_id=? AND date=? AND status IN ${ACTIVE_SQL}`, c.id, d)) { kept.push(d); continue; }
      const r = await db.run('UPDATE availability SET active=0 WHERE chef_id=? AND date=? AND active=1', c.id, d);
      cleared += r.changes || 0;
    }
    return {cleared, kept, availability: await myAvailability(db, user, now)};
  });
}
export async function confirmCalendar(db, user, now = Date.now()) {
  requireRole(user, 'chef');
  const c = await chefFor(db, user) || fail('Create your profile first.', 404);
  await db.run('UPDATE chefs SET availability_confirmed_at=? WHERE id=?', stampOf(now), c.id);
  return {availability_confirmed_at: stampOf(now)};
}
export async function removeAvailability(db, user, blockId, now = Date.now()) {
  requireRole(user, 'chef');
  const c = await chefFor(db, user) || fail('Create your profile first.', 404);
  const b = await db.get('SELECT * FROM availability WHERE id=? AND chef_id=? AND active=1', String(blockId), c.id) || fail('Block not found.', 404);
  const booked = await db.get(`SELECT 1 FROM visits WHERE chef_id=? AND date=? AND status IN ${ACTIVE_SQL} AND start_min>=? AND start_min<?`, c.id, b.date, b.start_min, b.end_min);
  if (booked) fail('A visit is booked in this block. Call out of the visit first so a backup can be found.', 409);
  await db.run('UPDATE availability SET active=0 WHERE id=?', b.id);
  return await myAvailability(db, user, now);
}

// Is the chef free for this window? Inside one active block (work, or standby when allowed) and clear of other visits plus travel buffer.
async function freeFor(db, chefId, date, start, minutes, {allowStandby = false, ignoreVisit = null} = {}) {
  const kinds = allowStandby ? "('work','standby')" : "('work')";
  const block = await db.get(`SELECT * FROM availability WHERE chef_id=? AND date=? AND active=1 AND kind IN ${kinds} AND start_min<=? AND end_min>=? ORDER BY kind='standby'`, chefId, date, start, start + minutes);
  if (!block) return null;
  const clash = await db.get(`SELECT 1 FROM visits WHERE chef_id=? AND date=? AND status IN ${ACTIVE_SQL} AND id IS DISTINCT FROM ? AND start_min < ? AND start_min + minutes + ? > ?`,
    chefId, date, ignoreVisit, start + minutes + TRAVEL_BUFFER, TRAVEL_BUFFER, start);
  return clash ? null : block;
}
// A household can't have two visits at once.
async function householdClash(db, householdId, date, start, minutes, ignoreVisit = null) {
  return !!await db.get(`SELECT 1 FROM visits WHERE household_id=? AND date=? AND status IN ${ACTIVE_SQL} AND id IS DISTINCT FROM ? AND start_min < ? AND start_min + minutes > ?`,
    householdId, date, ignoreVisit, start + minutes, start);
}

// Booking preferences: weekdays (0-6) and a start-time window in minutes. Empty means any.
function prefOf(input = {}) {
  const days = String(input.days ?? '').split(',').filter(x => /^[0-6]$/.test(x)).map(Number);
  const from = /^\d+$/.test(String(input.from ?? '')) ? Math.min(Number(input.from), 1439) : 0;
  const to = /^\d+$/.test(String(input.to ?? '')) ? Math.min(Number(input.to), 1439) : 1439;
  return {days, from, to: Math.max(from, to), set: days.length > 0 || from > 0 || to < 1439};
}
// Open start times for many chefs at once: two queries total, then in-memory interval checks.
// Returns Map(chefId -> [{date, start_min}]) with at most `perChef` openings and 2 per day.
async function openingsFor(db, chefIds, minutes, now, pref = prefOf(), perChef = 8) {
  const out = new Map(chefIds.map(id => [id, []]));
  if (!chefIds.length) return out;
  const firstDay = localToday(now), lastDay = addDays(firstDay, OPENINGS_DAYS), ids = JSON.stringify(chefIds);
  // Day-of-week and time-of-day preferences are applied in SQL, so only blocks that can hold a visit come back.
  const days = pref.days.length ? pref.days : [0, 1, 2, 3, 4, 5, 6];
  const blocks = await db.lean(`SELECT chef_id, date, start_min, end_min FROM availability WHERE active=1 AND kind='work' AND date>=? AND date<=?
    AND chef_id IN (SELECT jsonb_array_elements_text(?::jsonb))
    AND extract(dow FROM date::date)::int IN (SELECT jsonb_array_elements_text(?::jsonb)::int)
    AND end_min - ? >= greatest(start_min, ?) AND start_min <= ?
    ORDER BY chef_id, date, start_min`, firstDay, lastDay, ids, JSON.stringify(days), minutes, pref.from, pref.to);
  const busy = new Map();
  for (const v of await db.lean(`SELECT chef_id, date, start_min, minutes FROM visits WHERE status IN ${ACTIVE_SQL} AND date>=? AND date<=?
    AND chef_id IN (SELECT jsonb_array_elements_text(?::jsonb))`, firstDay, lastDay, ids)) {
    const k = v.chef_id + '|' + v.date; (busy.get(k) || busy.set(k, []).get(k)).push(v);
  }
  // Earliest bookable local moment (now + MIN_LEAD_HOURS), compared as (date, minute) to avoid time-zone math per slot.
  const lead = new Date(now + MIN_LEAD_HOURS * 3600e3);
  const leadDate = localToday(lead.getTime());
  const leadMin = Math.ceil((lead.getTime() - localToUtc(leadDate, 0)) / 60000);
  const perDay = new Map();
  for (const b of blocks) {
    const list = out.get(b.chef_id);
    if (list.length >= perChef) continue;
    if (pref.days.length && !pref.days.includes(weekday(b.date))) continue;
    const clashes = busy.get(b.chef_id + '|' + b.date) || [];
    const dayKey = b.chef_id + '|' + b.date;
    for (let s = Math.ceil(Math.max(b.start_min, pref.from) / 30) * 30; s <= pref.to && s + minutes <= b.end_min; s += 30) {
      if (b.date < leadDate || (b.date === leadDate && s < leadMin)) continue;
      if (clashes.some(v => v.start_min < s + minutes + TRAVEL_BUFFER && v.start_min + v.minutes + TRAVEL_BUFFER > s)) continue;
      list.push({date: b.date, start_min: s});
      const n = (perDay.get(dayKey) || 0) + 1; perDay.set(dayKey, n);
      if (n >= 2 || list.length >= perChef) break;
      s += 60; // spread the two options for a day apart
    }
  }
  return out;
}

// ---------- Matching ----------
function needOf(h, overrides = {}) {
  return {neighborhood: h.neighborhood, tier: overrides.tier || h.tier, groceryMode: overrides.grocery_mode || h.grocery_mode,
    diets: h.diets, allergies: h.allergies, cuisines: h.cuisines, people: overrides.people || h.people, budget: h.budget, cadence: overrides.cadence};
}
// Active chefs with their dishes and stats, cached in memory and rebuilt only when the roster version changes
// (bumped by triggers on chefs, dishes and chef_stats). Cached objects are shared: treat them as read-only.
async function candidates(db, exclude = []) {
  const version = (await db.get("SELECT value FROM meta WHERE key='roster'")).value;
  if (db.cache.roster?.version !== version) {
    const dishes = new Map();
    for (const d of await db.all("SELECT d.id, d.chef_id, d.name, d.cuisine, d.tags, d.allergens, d.times_cooked, d.photo FROM dishes d JOIN chefs c ON c.id=d.chef_id WHERE c.status='active' AND d.active=1 ORDER BY d.times_cooked DESC, d.name"))
      (dishes.get(d.chef_id) || dishes.set(d.chef_id, []).get(d.chef_id)).push(Object.freeze(d));
    const stats = new Map((await db.all("SELECT s.* FROM chef_stats s JOIN chefs c ON c.id=s.chef_id WHERE c.status='active'")).map(r => [r.chef_id, Object.freeze(r)]));
    db.cache.roster = {version, list: (await db.all("SELECT * FROM chefs WHERE status='active'"))
      .map(c => Object.freeze({chef: Object.freeze({...c, dishes: Object.freeze(dishes.get(c.id) || [])}), stats: stats.get(c.id) || STATS0}))};
  }
  if (!exclude.length) return db.cache.roster.list;
  const skip = new Set(exclude.filter(Boolean));
  return db.cache.roster.list.filter(r => !skip.has(r.chef.id));
}
// Who is free at one time slot, for every chef at once: two queries, then interval checks in memory.
// Returns Map(chefId -> 'work' | 'standby'); chefs not in the map are not free. Work time is preferred over standby.
async function freeMap(db, date, start, minutes, ignoreVisit = null) {
  const out = new Map();
  for (const b of await db.lean("SELECT chef_id, kind FROM availability WHERE date=? AND active=1 AND start_min<=? AND end_min>=?", date, start, start + minutes))
    if (out.get(b.chef_id) !== 'work') out.set(b.chef_id, b.kind);
  for (const v of await db.lean(`SELECT chef_id FROM visits WHERE date=? AND chef_id IS NOT NULL AND status IN ${ACTIVE_SQL} AND id IS DISTINCT FROM ?
      AND start_min < ? AND start_min + minutes + ? > ?`, date, ignoreVisit, start + minutes + TRAVEL_BUFFER, TRAVEL_BUFFER, start)) out.delete(v.chef_id);
  return out;
}
async function rankChefs(db, need, exclude = [], slotFit = null) {
  return (await candidates(db, exclude)).filter(r => eligibility(r.chef, need).ok)
    .map(r => ({...r, ...scoreChef(r.chef, need, r.stats, {slotFit: slotFit ? slotFit(r.chef.id) : null})}))
    .sort((a, b) => b.score - a.score || a.chef.hourly_rate - b.chef.hourly_rate);
}
// Eligibility and base scores depend only on the household's needs and the roster, so they are cached per need
// until the roster token changes. Changing filters (days, times) then costs only the openings lookup.
function baseRanking(db, pool, need) {
  const version = db.cache.roster?.version;
  if (db.cache.ranked?.version !== version) db.cache.ranked = {version, byNeed: new Map()};
  const memo = db.cache.ranked.byNeed, key = JSON.stringify(need);
  let hit = memo.get(key);
  if (!hit) {
    hit = pool.filter(r => eligibility(r.chef, need).ok).map(r => ({...r, ...scoreChef(r.chef, need, r.stats)}))
      .sort((a, b) => b.score - a.score || a.chef.hourly_rate - b.chef.hourly_rate);
    if (memo.size >= 200) memo.delete(memo.keys().next().value);  // small LRU-ish bound per isolate
    memo.set(key, hit);
  }
  return hit;
}
export async function matches(db, user, input = {}, now = Date.now()) {
  requireRole(user, 'household');
  const h = await householdFor(db, user) || fail('Tell us about your household first.', 404);
  return await rankMatches(db, h, input, now);
}
// Matches for a visitor without an account: the same ranking, from the answers to the short quiz.
// Nothing is stored. Booking still needs an account; the answers then become the household profile.
export async function guestMatches(db, input = {}, now = Date.now()) {
  const split = v => Array.isArray(v) ? v : String(v ?? '').split(',').map(x => x.trim()).filter(Boolean);
  const h = {
    neighborhood: NEIGHBORHOODS[input.neighborhood] ? input.neighborhood : fail('Choose your neighborhood.'),
    tier: TIERS[input.tier] ? input.tier : 'meal_prep', grocery_mode: GROCERY_MODES[input.grocery_mode] ? input.grocery_mode : 'chef_shops',
    people: intIn(input.people || 1, 1, 20, 'People'), budget: 0,
    allergies: listOf(split(input.allergies), ALLERGENS, 'allergies'), diets: listOf(split(input.diets), DIETS, 'diets'),
    cuisines: listOf(split(input.cuisines), CUISINES, 'cuisines'),
  };
  return await rankMatches(db, h, {...input, limit: Math.min(Number(input.limit) || 12, 20)}, now);
}
async function rankMatches(db, h, input, now) {
  if (!PILOT_NEIGHBORHOODS.includes(h.neighborhood)) return {waitlisted: true, neighborhood: NEIGHBORHOODS[h.neighborhood].name, results: []};
  const tier = TIERS[input.tier] ? input.tier : h.tier, groceryMode = GROCERY_MODES[input.grocery_mode] ? input.grocery_mode : h.grocery_mode;
  const cadence = input.cadence === 'biweekly' ? 'biweekly' : 'weekly';
  const need = needOf(h, {tier, grocery_mode: groceryMode, cadence});
  const minutes = visitMinutes(tier, groceryMode);
  const pref = prefOf(input);
  const limit = Math.min(Number(input.limit) || 20, 50);
  const pool = await candidates(db);
  const byBase = baseRanking(db, pool, need);
  // Openings (and the slot-fit bonus) are computed for the leading candidates only. The bonus is at most 18 points,
  // so with preferences set we look 5x deeper than we show; chefs further down cannot reach the visible list.
  const window = byBase.slice(0, pref.set ? Math.max(limit * 5, 100) : limit);
  const open = await openingsFor(db, window.map(r => r.chef.id), minutes, now, pref);
  const scored = (pref.set ? window.map(r => ({...r, ...scoreChef(r.chef, need, r.stats, {slotFit: open.get(r.chef.id).length > 0})}))
    .sort((a, b) => b.score - a.score || a.chef.hourly_rate - b.chef.hourly_rate) : window);
  // Bookable chefs first (score order kept within each group): the top card should be one you can actually book.
  const ranked = [...scored.filter(r => open.get(r.chef.id).length), ...scored.filter(r => !open.get(r.chef.id).length)];
  const shown = ranked.slice(0, limit);
  const reviews = await latestReviews(db, shown.map(r => r.chef.id), 1);
  return {waitlisted: false, tier, grocery_mode: groceryMode, cadence, pref, excluded: pool.length - byBase.length, total: byBase.length,
    results: shown.map(r => ({
      chef: {id: r.chef.id, name: r.chef.name, bio: r.chef.bio, photo: r.chef.photo, hourly_rate: r.chef.hourly_rate, home_neighborhood: r.chef.home_neighborhood,
        dishes: r.chef.dishes.slice(0, 6).map(d => ({id: d.id, name: d.name, cuisine: d.cuisine, times_cooked: d.times_cooked, photo: d.photo || ''})), diets: r.chef.diets,
        allergy_safe: r.chef.allergy_safe, food_handler: r.chef.food_handler, checks: {background: r.chef.background_check === 'clear', tasting: !!r.chef.tasting_passed, food_handler: !!r.chef.food_handler}},
      stats: publicStats(r.stats), score: r.score, reasons: r.reasons,
      quote: quote({tier, groceryMode, people: h.people, hourlyRate: r.chef.hourly_rate, reliability: false}),
      openings: open.get(r.chef.id), review: reviews.get(r.chef.id)?.[0] || null,
    }))};
}

// ---------- Reviews ----------
// Only reviews the household agreed to show. Never a name: the neighborhood and month are the attribution.
async function latestReviews(db, chefIds, perChef = 3) {
  const out = new Map();
  if (!chefIds.length) return out;
  const rows = await db.all(`SELECT v.chef_id, v.rating, v.review, v.date, h.neighborhood FROM visits v JOIN households h ON h.id=v.household_id
    WHERE v.review_public=1 AND v.review<>'' AND v.chef_id IN (${chefIds.map(() => '?').join(',')}) ORDER BY v.date DESC`, ...chefIds);
  for (const r of rows) {
    const list = out.get(r.chef_id) || out.set(r.chef_id, []).get(r.chef_id);
    if (list.length < perChef) list.push({rating: r.rating, text: r.review, month: r.date.slice(0, 7), neighborhood: NEIGHBORHOODS[r.neighborhood]?.name || ''});
  }
  return out;
}
// Backup for one visit: the best other eligible chef who is actually free (work or standby) at that time.
async function freeBackup(db, need, excludeIds, date, start, minutes, ranked = null) {
  const list = ranked || await rankChefs(db, need, excludeIds);
  const free = await freeMap(db, date, start, minutes);
  return list.find(r => !excludeIds.includes(r.chef.id) && free.has(r.chef.id))?.chef || null;
}

// ---------- Booking ----------
function assertBookable(date, start, now) {
  if (hoursUntil(date, start, now) < MIN_LEAD_HOURS) fail(`Book at least ${MIN_LEAD_HOURS} hours ahead so your chef can plan the menu.`);
}
async function insertVisit(db, v, now) {
  const t = stampOf(now);
  await db.run(`INSERT INTO visits(id,plan_id,household_id,chef_id,original_chef_id,backup_chef_id,tier,grocery_mode,people,trial,date,start_min,minutes,slot_start,status,hourly_rate,labor,fee,reliability_fee,grocery_deposit,grocery_cap,checklist,request_key,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,'scheduled',?,?,?,?,?,?,'{}',?,?,?)`,
    v.id, v.plan_id, v.household_id, v.chef_id, v.original_chef_id ?? v.chef_id, v.backup_chef_id, v.tier, v.grocery_mode, v.people, v.trial ? 1 : 0, v.date, v.start_min, v.minutes, slotStart(v.date, v.start_min),
    v.hourly_rate, v.labor, v.fee, v.reliability_fee, v.grocery_deposit, groceryCap(v.grocery_deposit), v.request_key, t, t);
}
function priced(h, chef, tier, groceryMode, reliability, hourlyRate = chef.hourly_rate, people = h.people, plan = false) {
  if (!chef.tiers.includes(tier)) fail(`${chef.name} does not offer ${TIERS[tier].name.toLowerCase()}.`);
  return quote({tier, groceryMode, people, hourlyRate, reliability, plan});
}
const activeChef = async (db, chefId) => {
  const c = await db.get("SELECT * FROM chefs WHERE id=? AND status='active'", String(chefId || ''));
  return c || fail('That chef is not available to book.', 404);
};
const stepDays = cadence => cadence === 'biweekly' ? 14 : 7;

export async function quoteFor(db, user, input) {
  requireRole(user, 'household');
  const h = await householdFor(db, user) || fail('Tell us about your household first.', 404);
  const chef = await activeChef(db, input.chef_id);
  const tier = TIERS[input.tier] ? input.tier : h.tier, groceryMode = GROCERY_MODES[input.grocery_mode] ? input.grocery_mode : h.grocery_mode;
  return priced(h, chef, tier, groceryMode, false);
}
// The address and access notes are asked for when booking, not at sign-up.
async function ensureAddress(db, h, input, now) {
  const address = clean(input.address, 160), access = clean(input.access_notes, 300);
  if (address || access) await db.run(`UPDATE households SET address=CASE WHEN ?<>'' THEN ? ELSE address END, access_notes=CASE WHEN ?<>'' THEN ? ELSE access_notes END,
    version=version+1, updated_at=? WHERE id=?`, address, address, access, access, stampOf(now), h.id);
  if (!(address || h.address)) fail('Add the address where your chef will cook.');
}

// A one-time trial visit. Replacement search has no separate pilot charge.
export async function bookTrial(db, user, input, now = Date.now()) {
  requireRole(user, 'household');
  const key = clean(input.request_key, 80) || fail('Missing request key.');
  const h = await householdFor(db, user) || fail('Tell us about your household first.', 404);
  const prior = await db.get('SELECT id FROM visits WHERE request_key=? AND household_id=?', key, h.id);
  if (prior) return await visitDetail(db, user, prior.id, now);
  if (!PILOT_NEIGHBORHOODS.includes(h.neighborhood)) fail('We are not in your neighborhood yet. You are on the waitlist.', 409);
  const chef = await activeChef(db, input.chef_id);
  const tier = TIERS[input.tier] ? input.tier : h.tier, groceryMode = GROCERY_MODES[input.grocery_mode] ? input.grocery_mode : h.grocery_mode;
  const need = needOf(h, {tier, grocery_mode: groceryMode});
  const el = eligibility({...chef}, need);
  if (!el.ok) fail(`${chef.name} is not a fit: ${el.reasons.join('; ')}.`);
  const date = isoDate(input.date), start = minuteOfDay(input.start_min);
  assertBookable(date, start, now);
  const reliability = input.reliability === true;
  const q = priced(h, chef, tier, groceryMode, false);
  const vid = id();
  await db.tx(async () => {
    await ensureAddress(db, h, input, now);
    if (!await freeFor(db, chef.id, date, start, q.minutes)) fail('That time was just taken. Choose another opening.', 409);
    if (await householdClash(db, h.id, date, start, q.minutes)) fail('You already have a visit at that time.', 409);
    const backup = reliability ? await freeBackup(db, need, [chef.id], date, start, q.minutes) : null;
    await insertVisit(db, {id: vid, plan_id: null, household_id: h.id, chef_id: chef.id, backup_chef_id: backup?.id || null, tier, grocery_mode: groceryMode,
      people: h.people, trial: true, date, start_min: start, minutes: q.minutes, hourly_rate: chef.hourly_rate, labor: q.labor, fee: q.fee,
      reliability_fee: q.reliabilityFee, grocery_deposit: q.groceryDeposit, request_key: key}, now);
    await event(db, vid, user, 'booked', `Trial ${TIERS[tier].name.toLowerCase()} booked with ${chef.name}.`, now);
    await notify(db, chef.user_id, vid, 'New trial visit', `${h.name} booked a trial on ${date} at ${clock(start)}. Propose a menu.`, now);
    if (backup) await notify(db, backup.user_id, vid, 'You are a named backup', `You are the backup chef for ${h.name} on ${date}. Read their playbook so you are ready.`, now);
  });
  return await visitDetail(db, user, vid, now);
}

function planDates(firstDate, cadence, count) {
  return Array.from({length: count}, (_, i) => addDays(firstDate, i * stepDays(cadence)));
}
async function recurringAvailability(db, householdId, chefId, dates, start, minutes) {
  return mapAsync(dates, async date => ({
    date, available: !!await freeFor(db, chefId, date, start, minutes),
    householdConflict: !!await householdClash(db, householdId, date, start, minutes),
  }));
}

export async function planPreview(db, user, input, now = Date.now()) {
  requireRole(user, 'household');
  const h = await householdFor(db, user) || fail('Tell us about your household first.', 404);
  const chef = await activeChef(db, input.chef_id);
  const tier = TIERS[input.tier] ? input.tier : h.tier;
  const groceryMode = GROCERY_MODES[input.grocery_mode] ? input.grocery_mode : h.grocery_mode;
  const first = isoDate(input.first_date, 'First visit'), start = minuteOfDay(input.start_min);
  assertBookable(first, start, now);
  return recurringAvailability(db, h.id, chef.id, planDates(first, input.cadence, PLAN_HORIZON), start, visitMinutes(tier, groceryMode));
}
// Weekly or biweekly plan. The price is locked on the plan. Each visit gets a backup who is actually free that day,
// preferring the household's named backup.
export async function startPlan(db, user, input, now = Date.now()) {
  requireRole(user, 'household');
  const key = clean(input.request_key, 80) || fail('Missing request key.');
  const h = await householdFor(db, user) || fail('Tell us about your household first.', 404);
  if (await db.get('SELECT id FROM visits WHERE request_key=? AND household_id=?', key + ':0', h.id)) return await myPlans(db, user, now);
  if (!PILOT_NEIGHBORHOODS.includes(h.neighborhood)) fail('We are not in your neighborhood yet. You are on the waitlist.', 409);
  const chef = await activeChef(db, input.chef_id);
  const tier = TIERS[input.tier] ? input.tier : h.tier, groceryMode = GROCERY_MODES[input.grocery_mode] ? input.grocery_mode : h.grocery_mode;
  const need = needOf(h, {tier, grocery_mode: groceryMode});
  const el = eligibility({...chef}, need);
  if (!el.ok) fail(`${chef.name} is not a fit: ${el.reasons.join('; ')}.`);
  const cadence = input.cadence === 'biweekly' ? 'biweekly' : 'weekly';
  const first = isoDate(input.first_date, 'First visit');
  const start = minuteOfDay(input.start_min);
  assertBookable(first, start, now);
  // With the pilot perk on, every plan gets the backup chef guarantee, included.
  const reliability = PLAN_BACKUP_INCLUDED || input.reliability !== false;
  const q = priced(h, chef, tier, groceryMode, reliability, chef.hourly_rate, h.people, true);
  if (await db.get("SELECT 1 FROM plans WHERE household_id=? AND status IN ('active','paused')", h.id)) fail('You already have a plan. Pause or end it before starting another.', 409);
  const dates = planDates(first, cadence, PLAN_HORIZON);
  let named = null;
  if (input.backup_chef_id && reliability) {
    named = await activeChef(db, input.backup_chef_id);
    if (named.id === chef.id) fail('Choose a different chef as your backup.');
    const bel = eligibility({...named}, need);
    if (!bel.ok) fail(`${named.name} can't be your backup: ${bel.reasons.join('; ')}.`);
  }
  const planId = id(), t = stampOf(now);
  await db.tx(async () => {
    await ensureAddress(db, h, input, now);
    const availability = await recurringAvailability(db, h.id, chef.id, dates, start, q.minutes);
    const missing = availability.filter(d => !d.available).map(d => d.date);
    if (missing.length) fail(`${chef.name} isn't free on ${missing.join(', ')} at ${clock(start)}. Try another time or day.`, 409);
    const clashes = availability.filter(d => d.householdConflict).map(d => d.date);
    if (clashes.length) fail(`You already have a visit on ${clashes.join(', ')} at that time.`, 409);
    const ranked = reliability ? await rankChefs(db, need, [chef.id]) : [];
    const backups = await mapAsync(dates, async d => !reliability ? null
      : named && await freeFor(db, named.id, d, start, q.minutes, {allowStandby: true}) ? named
      : await freeBackup(db, need, [chef.id], d, start, q.minutes, ranked));
    const planBackup = named || backups.find(Boolean) || null;
    await db.run(`INSERT INTO plans(id,household_id,chef_id,backup_chef_id,tier,grocery_mode,people,weekday,start_min,cadence,reliability,status,hourly_rate,anchor_date,next_date,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,'active',?,?,?,?,?)`,
      planId, h.id, chef.id, planBackup?.id || null, tier, groceryMode, h.people, weekday(first), start, cadence, reliability ? 1 : 0, chef.hourly_rate, first,
      addDays(dates.at(-1), stepDays(cadence)), t, t);
    await mapAsync(dates, async (d, i) => {
      const vid = id();
      await insertVisit(db, {id: vid, plan_id: planId, household_id: h.id, chef_id: chef.id, backup_chef_id: backups[i]?.id || null, tier, grocery_mode: groceryMode,
        people: h.people, trial: false, date: d, start_min: start, minutes: q.minutes, hourly_rate: chef.hourly_rate, labor: q.labor, fee: q.fee,
        reliability_fee: q.reliabilityFee, grocery_deposit: q.groceryDeposit, request_key: `${key}:${i}`}, now);
      await event(db, vid, user, 'booked', `${cadence === 'weekly' ? 'Weekly' : 'Biweekly'} plan visit with ${chef.name}.`, now);
    });
    await notify(db, chef.user_id, null, 'New recurring client', `${h.name} started a ${cadence} plan on ${DAY_NAMES[weekday(first)]}s at ${clock(start)}.`, now);
    for (const b of new Map(backups.filter(Boolean).map(b => [b.id, b])).values())
      await notify(db, b.user_id, null, 'You are a named backup', `You are a backup chef for ${h.name}. Read their playbook so you are ready.`, now);
    const swapped = named ? dates.filter((d, i) => backups[i]?.id !== named.id) : [];
    if (swapped.length) await notify(db, user.id, null, 'Backup for some weeks', `${named.name} isn't free on ${swapped.join(', ')}, so we'll look for another eligible chef if you need coverage those weeks.`, now);
  });
  return await myPlans(db, user, now);
}

export async function myPlans(db, user, now = Date.now()) {
  requireRole(user, 'household');
  const h = await householdFor(db, user);
  if (!h) return [];
  return await db.all("SELECT p.*, c.name chef_name, b.name backup_name FROM plans p JOIN chefs c ON c.id=p.chef_id LEFT JOIN chefs b ON b.id=p.backup_chef_id WHERE p.household_id=? AND p.status!='ended' ORDER BY p.created_at DESC", h.id);
}
export async function setBackup(db, user, planId, input, now = Date.now()) {
  requireRole(user, 'household');
  const h = await householdFor(db, user) || fail('Household not found.', 404);
  const p = await db.get("SELECT * FROM plans WHERE id=? AND household_id=? AND status!='ended'", String(planId), h.id) || fail('Plan not found.', 404);
  if (!p.reliability) fail('Backups come with the reliability plan.', 409);
  const backup = await activeChef(db, input.backup_chef_id);
  if (backup.id === p.chef_id) fail('Choose a different chef as your backup.');
  const bel = eligibility({...backup}, needOf(h, {tier: p.tier, grocery_mode: p.grocery_mode}));
  if (!bel.ok) fail(`${backup.name} can't be your backup: ${bel.reasons.join('; ')}.`);
  const busy = [];
  await db.tx(async () => {
    await db.run('UPDATE plans SET backup_chef_id=?,version=version+1,updated_at=? WHERE id=?', backup.id, stampOf(now), p.id);
    for (const v of await db.all(`SELECT * FROM visits WHERE plan_id=? AND status IN ('scheduled','menu_proposed','menu_approved')`, p.id)) {
      if (await freeFor(db, backup.id, v.date, v.start_min, v.minutes, {allowStandby: true})) await db.run('UPDATE visits SET backup_chef_id=?,version=version+1 WHERE id=?', backup.id, v.id);
      else busy.push(v.date);
    }
    await notify(db, backup.user_id, null, 'You are a named backup', `You are now the backup chef for ${h.name}.`, now);
  });
  return {plans: await myPlans(db, user, now), backup_busy: busy};
}
// Pausing or ending cancels visits 48+ hours out at no charge. Visits inside 48 hours stay on so the chef is paid.
export async function changePlan(db, user, planId, action, now = Date.now()) {
  requireRole(user, 'household');
  const h = await householdFor(db, user) || fail('Household not found.', 404);
  const p = await db.get('SELECT * FROM plans WHERE id=? AND household_id=?', String(planId), h.id) || fail('Plan not found.', 404);
  if (!['pause', 'resume', 'end'].includes(action)) fail('Unknown plan action.');
  const cancelled = [], kept = [];
  await db.tx(async () => {
    if (action === 'resume') {
      if (p.status !== 'paused') fail('Only a paused plan can resume.', 409);
      const step = stepDays(p.cadence);
      let next = nextWeekday(addDays(localToday(now), 2), p.weekday);
      const latest = (await db.get(`SELECT MAX(date) d FROM visits WHERE plan_id=? AND status IN ${ACTIVE_SQL}`, p.id))?.d;
      if (latest && next <= latest) next = addDays(latest, step);
      if (p.cadence === 'biweekly' && p.anchor_date) {
        const weeks = Math.round((Date.parse(next) - Date.parse(p.anchor_date)) / (7 * 864e5));
        if (Math.abs(weeks) % 2 === 1) next = addDays(next, 7);
      }
      await db.run("UPDATE plans SET status='active',next_date=?,version=version+1,updated_at=? WHERE id=?", next, stampOf(now), p.id);
      await extendPlan(db, {...p, status: 'active', next_date: next}, now);
      return;
    }
    if (p.status === 'ended') fail('This plan has ended.', 409);
    for (const v of await db.all(`SELECT * FROM visits WHERE plan_id=? AND status IN ${ACTIVE_SQL}`, p.id)) {
      const c = cancellationCharge(v, now);
      if (c.labor > 0) { kept.push(v.date); continue; }
      await cancelInternal(db, v, user, `Plan ${action === 'pause' ? 'paused' : 'ended'}`, c, now);
      cancelled.push(v.date);
    }
    await db.run('UPDATE plans SET status=?,version=version+1,updated_at=? WHERE id=?', action === 'pause' ? 'paused' : 'ended', stampOf(now), p.id);
    await notify(db, (await db.get('SELECT user_id FROM chefs WHERE id=?', p.chef_id))?.user_id, null, `Plan ${action === 'pause' ? 'paused' : 'ended'}`, `${h.name} ${action === 'pause' ? 'paused' : 'ended'} their plan.`, now);
  });
  return {plans: await myPlans(db, user, now), cancelled, kept};
}

// Keeps PLAN_HORIZON visits ahead for each active plan at the plan's locked price.
// A week the primary chef can't do counts against their reliability and goes down the backup ladder.
async function extendPlan(db, p, now) {
  const h = await db.get('SELECT * FROM households WHERE id=?', p.household_id);
  const chef = await db.get('SELECT * FROM chefs WHERE id=?', p.chef_id);
  const need = needOf(h, {tier: p.tier, grocery_mode: p.grocery_mode});
  const step = stepDays(p.cadence), rate = p.hourly_rate || chef.hourly_rate;
  let created = 0, next = p.next_date, guard = 0, ranked = null;
  while (guard++ < 26 && (await db.get(`SELECT COUNT(*) n FROM visits WHERE plan_id=? AND date>=? AND status IN ${ACTIVE_SQL}`, p.id, localToday(now))).n < PLAN_HORIZON) {
    const q = quote({tier: p.tier, groceryMode: p.grocery_mode, people: p.people, hourlyRate: rate, reliability: !!p.reliability, plan: true});
    if (hoursUntil(next, p.start_min, now) < MIN_LEAD_HOURS || await householdClash(db, h.id, next, p.start_min, q.minutes)) { next = addDays(next, step); continue; }
    let backup = null;
    if (p.reliability) {
      const named = p.backup_chef_id && await db.get("SELECT * FROM chefs WHERE id=? AND status='active'", p.backup_chef_id);
      backup = named && await freeFor(db, named.id, next, p.start_min, q.minutes, {allowStandby: true}) ? named
        : await freeBackup(db, need, [chef.id], next, p.start_min, q.minutes, ranked ||= await rankChefs(db, need, [chef.id]));
    }
    const vid = id();
    const primaryOk = chef.status === 'active' && eligibility({...chef}, need).ok && !!(await freeFor(db, chef.id, next, p.start_min, q.minutes));
    await insertVisit(db, {id: vid, plan_id: p.id, household_id: h.id, chef_id: primaryOk ? chef.id : null, original_chef_id: chef.id, backup_chef_id: backup?.id || null,
      tier: p.tier, grocery_mode: p.grocery_mode, people: p.people, trial: false, date: next, start_min: p.start_min, minutes: q.minutes, hourly_rate: rate,
      labor: q.labor, fee: q.fee, reliability_fee: q.reliabilityFee, grocery_deposit: q.groceryDeposit, request_key: `${p.id}:${next}:${vid}`}, now);
    await event(db, vid, null, 'booked', 'Scheduled from your plan.', now);
    if (!primaryOk) {
      await event(db, vid, {id: chef.user_id, name: chef.name}, 'primary_unavailable', `${chef.name} has no availability that week.`, now);
      await bumpStat(db, chef.id, 'gaps');
      await startCoverage(db, await db.get('SELECT * FROM visits WHERE id=?', vid), null, `${chef.name} has no availability that week`, now);
      await alertIfPrimaryDrifting(db, p, h, chef, now);
    }
    created++;
    next = addDays(next, step);
  }
  await db.run('UPDATE plans SET next_date=? WHERE id=?', next, p.id);
  return created;
}
// Two or more upcoming plan visits without the primary chef: tell the household and ops so "same chef every week" stays true.
async function alertIfPrimaryDrifting(db, p, h, chef, now) {
  const away = await db.all(`SELECT id FROM visits WHERE plan_id=? AND date>=? AND status IN ${ACTIVE_SQL} AND (chef_id IS NULL OR chef_id<>?) ORDER BY date`, p.id, localToday(now), p.chef_id);
  if (away.length < 2) return;
  if (await db.get(`SELECT 1 FROM issues i JOIN visits v ON v.id=i.visit_id WHERE v.plan_id=? AND i.status='open' AND i.summary LIKE 'Primary chef away%'`, p.id)) return;
  await db.run(`INSERT INTO issues(id,visit_id,kind,status,priority,summary,created_by,created_at) VALUES(?,?,'coverage','open','high',?,?,?)`, id(), away[0].id,
    `Primary chef away: ${chef.name} can't do ${away.length} upcoming visits for ${h.name}. Talk to the household about keeping or switching their chef.`, 'system', stampOf(now));
  await notify(db, h.user_id, null, `${chef.name} is away for a few weeks`, `${chef.name} can't cook ${away.length} of your upcoming visits. We're working on coverage and will check in about whether to keep or switch your main chef.`, now);
  await notifyOps(db, away[0].id, 'Primary chef away', `${chef.name} can't do ${away.length} upcoming visits for ${h.name}.`, now);
}
export async function runScheduler(db, now = Date.now()) {
  let created = 0;
  await db.tx(async () => { for (const p of await db.all("SELECT * FROM plans WHERE status='active'")) created += await extendPlan(db, p, now); });
  const expired = await sweepOffers(db, now);
  await purge(db, now);
  return {created, offers_expired: expired};
}
// Housekeeping: expired sessions, login links, rate-limit rows and old read notifications.
export async function purge(db, now = Date.now()) {
  await db.run('DELETE FROM sessions WHERE expires_at<=?', stampOf(now));
  await db.run('DELETE FROM login_tokens WHERE expires_at<=?', stampOf(now));
  await db.run('DELETE FROM rate_limits WHERE expires_at<=?', now);
  await db.run('DELETE FROM notifications WHERE read_at IS NOT NULL AND created_at<?', stampOf(now - 90 * 864e5));
}

// ---------- Visit access & detail ----------
const openOfferFor = async (db, visitId, chefId) => await db.get("SELECT * FROM cover_offers WHERE visit_id=? AND chef_id=? AND status='offered'", visitId, chefId);
async function visitAccess(db, user, v) {
  if (!user) fail('Sign in to continue.', 401);
  if (user.role === 'ops') return 'ops';
  if (user.role === 'household' && (await householdFor(db, user))?.id === v.household_id) return 'household';
  if (user.role === 'chef') {
    const c = await chefFor(db, user);
    if (c && v.chef_id === c.id) return 'chef';
    const active = ACTIVE_STATES.includes(v.status);
    if (c && active && await openOfferFor(db, v.id, c.id)) return 'offer';
    if (c && active && v.backup_chef_id === c.id) return 'briefing';
    if (c && (v.original_chef_id === c.id || v.backup_chef_id === c.id || await db.get('SELECT 1 FROM cover_offers WHERE visit_id=? AND chef_id=?', v.id, c.id))) return 'history';
  }
  fail('You cannot access this visit.', 403);
}
export async function visitDetail(db, user, visitId, now = Date.now()) {
  const v = await db.get('SELECT * FROM visits WHERE id=?', String(visitId)) || fail('Visit not found.', 404);
  const access = await visitAccess(db, user, v);
  const h = await db.get('SELECT * FROM households WHERE id=?', v.household_id);
  const chef = v.chef_id ? await db.get('SELECT id,name,photo FROM chefs WHERE id=?', v.chef_id) : null;
  const backup = v.backup_chef_id ? await db.get('SELECT id,name FROM chefs WHERE id=?', v.backup_chef_id) : null;
  const receipts = await db.all('SELECT * FROM receipts WHERE visit_id=? ORDER BY created_at', v.id);
  const inner = ['household', 'ops', 'chef'].includes(access);
  const briefed = inner || access === 'briefing' || access === 'offer';
  const billable = billableGroceries(v);
  const myOffer = access === 'offer' ? await openOfferFor(db, v.id, (await chefFor(db, user)).id) : null;
  return {...v, access, chef, backup,
    household: {id: h.id, name: h.name, neighborhood: h.neighborhood, people: h.people, diets: h.diets, allergies: h.allergies, other_allergies: h.other_allergies || '',
      cuisines: h.cuisines, goals: h.goals || [], dislikes: briefed ? h.dislikes : '', kitchen_notes: briefed ? h.kitchen_notes : '',
      access_notes: inner ? h.access_notes : '', address: inner ? h.address : ''},
    playbook: briefed ? await playbookOf(db, h.id) : [], receipts,
    events: access === 'history' ? [] : await db.all('SELECT * FROM events WHERE visit_id=? ORDER BY created_at', v.id),
    issues: inner ? await db.all('SELECT * FROM issues WHERE visit_id=? ORDER BY created_at DESC', v.id) : [],
    offers: access === 'ops' ? await db.all('SELECT o.*, c.name chef_name FROM cover_offers o JOIN chefs c ON c.id=o.chef_id WHERE o.visit_id=? ORDER BY o.created_at DESC', v.id) : [],
    my_offer: myOffer,
    chef_dishes: access === 'chef' ? await dishesOf(db, v.chef_id) : [],
    grocery_billable: billable,
    grocery_overage_pending: v.grocery_mode === 'chef_shops' && !v.grocery_approved && v.grocery_actual > v.grocery_cap ? v.grocery_actual - v.grocery_cap : 0,
    grocery_true_up: v.grocery_mode === 'chef_shops' && receipts.length ? groceryTrueUp(v.grocery_deposit, billable) : null,
    hours_until: hoursUntil(v.date, v.start_min, now), cancellation: ACTIVE_STATES.includes(v.status) ? cancellationCharge(v, now) : null,
    checklist_items: CHECKLIST};
}
export async function myVisits(db, user, now = Date.now()) {
  if (!user) fail('Sign in to continue.', 401);
  const cols = 'v.*, c.name chef_name, h.name household_name, h.neighborhood';
  const joins = 'FROM visits v JOIN households h ON h.id=v.household_id LEFT JOIN chefs c ON c.id=v.chef_id';
  if (user.role === 'household') {
    const h = await householdFor(db, user);
    return h ? await db.all(`SELECT ${cols} ${joins} WHERE v.household_id=? ORDER BY v.date, v.start_min`, h.id) : [];
  }
  if (user.role === 'chef') {
    const c = await chefFor(db, user);
    if (!c) return [];
    return await db.all(`SELECT ${cols}, CASE WHEN v.chef_id=? THEN 'assigned'
        WHEN EXISTS (SELECT 1 FROM cover_offers o WHERE o.visit_id=v.id AND o.chef_id=? AND o.status='offered') THEN 'offer'
        WHEN v.backup_chef_id=? AND v.status IN ${ACTIVE_SQL} THEN 'backup' ELSE 'history' END relation,
        (SELECT expires_at FROM cover_offers o WHERE o.visit_id=v.id AND o.chef_id=? AND o.status='offered') offer_expires_at ${joins}
      WHERE v.chef_id=? OR (v.backup_chef_id=? AND v.status IN ${ACTIVE_SQL}) OR (v.original_chef_id=? AND v.chef_id IS DISTINCT FROM ?)
        OR EXISTS (SELECT 1 FROM cover_offers o WHERE o.visit_id=v.id AND o.chef_id=? AND o.status='offered')
      ORDER BY v.date, v.start_min`, c.id, c.id, c.id, c.id, c.id, c.id, c.id, c.id, c.id);
  }
  return await db.all(`SELECT ${cols} ${joins} WHERE v.date>=? ORDER BY v.date, v.start_min LIMIT 200`, addDays(localToday(now), -14));
}

async function loadForUpdate(db, user, visitId, expectedVersion, roles) {
  const v = await db.get('SELECT * FROM visits WHERE id=? FOR UPDATE', String(visitId)) || fail('Visit not found.', 404);
  const access = await visitAccess(db, user, v);
  if (!roles.includes(access)) fail('This action is not available for your role on this visit.', 403);
  if (expectedVersion != null && Number(expectedVersion) !== v.version) fail('This visit changed. Refresh and try again.', 409);
  return {v, access};
}
async function bump(db, v, fields, now) {
  const keys = Object.keys(fields);
  const r = await db.run(`UPDATE visits SET ${keys.map(k => k + '=?').join(',')},version=version+1,updated_at=? WHERE id=? AND version=?`, ...keys.map(k => fields[k]), stampOf(now), v.id, v.version);
  if (!r.changes) fail('This visit changed. Refresh and try again.', 409);
}

// ---------- Safety gate ----------
// Re-checked at every step of a visit: the household's current allergies against the current allergen tags of the menu
// dishes, and the cooking chef's allergy training. Data can change after a menu is approved; this catches it.
async function safetyProblems(db, v) {
  const h = await db.get('SELECT * FROM households WHERE id=?', v.household_id);
  const problems = [];
  const dishes = await mapAsync(v.menu || [], async m => (await db.get('SELECT * FROM dishes WHERE id=?', m.id)) || m);
  for (const c of allergenConflicts(dishes, h.allergies)) problems.push(`${c.dish} contains ${c.allergen}`);
  if (v.chef_id) {
    const chef = await db.get('SELECT * FROM chefs WHERE id=?', v.chef_id);
    const missing = h.allergies.filter(a => !chef.allergy_safe.includes(a));
    if (missing.length) problems.push(`${chef.name} is not set up for ${missing.join(', ')} allergies`);
  }
  return problems;
}

// ---------- Menus ----------
export async function proposeMenu(db, user, visitId, input, now = Date.now()) {
  requireRole(user, 'chef');
  return await db.tx(async () => {
    const {v} = await loadForUpdate(db, user, visitId, input.version, ['chef']);
    if (!['scheduled', 'menu_proposed', 'menu_approved'].includes(v.status)) fail('The menu can no longer change for this visit.', 409);
    const ids = Array.isArray(input.dish_ids) ? [...new Set(input.dish_ids.map(String))] : [];
    if (!ids.length || ids.length > 12) fail('Choose 1 to 12 dishes.');
    const dishes = await mapAsync(ids, async d => (await db.get('SELECT * FROM dishes WHERE id=? AND chef_id=? AND active=1', d, v.chef_id)) || fail('One of those dishes is not on your list.'));
    const h = await db.get('SELECT * FROM households WHERE id=?', v.household_id);
    const conflicts = allergenConflicts(dishes, h.allergies);
    if (conflicts.length) fail(`Blocked for safety: ${conflicts.map(c => `${c.dish} contains ${c.allergen}`).join('; ')}.`, 422);
    if (h.other_allergies && !input.ack_other_allergies) fail(`Confirm that none of these dishes contain: ${h.other_allergies}.`, 422);
    const warnings = dietGaps(dishes, h.diets);
    const menu = dishes.map(d => ({id: d.id, name: d.name, cuisine: d.cuisine, tags: d.tags, allergens: d.allergens}));
    await bump(db, v, {menu: j(menu), menu_note: clean(input.note, 400), menu_feedback: '', status: 'menu_proposed'}, now);
    await event(db, v.id, user, 'menu_proposed', `Menu proposed: ${menu.map(m => m.name).join(', ')}.${h.other_allergies ? ` Chef confirmed none contain: ${h.other_allergies}.` : ''}`, now);
    await notify(db, h.user_id, v.id, 'Menu ready to approve', `${user.name} proposed ${menu.length} dishes for ${v.date}.`, now);
    return {visit: await visitDetail(db, user, v.id, now), warnings};
  });
}
export async function respondMenu(db, user, visitId, input, now = Date.now()) {
  requireRole(user, 'household');
  return await db.tx(async () => {
    const {v} = await loadForUpdate(db, user, visitId, input.version, ['household']);
    if (v.status !== 'menu_proposed') fail('There is no menu waiting for approval.', 409);
    const chefUser = (await db.get('SELECT user_id FROM chefs WHERE id=?', v.chef_id))?.user_id;
    if (input.approve) {
      const problems = await safetyProblems(db, v);
      if (problems.length) fail(`This menu is no longer safe: ${problems.join('; ')}. Ask your chef for a new one.`, 422);
      await bump(db, v, {status: 'menu_approved'}, now);
      await event(db, v.id, user, 'menu_approved', 'Menu approved.', now);
      await notify(db, chefUser, v.id, 'Menu approved', `${user.name} approved the menu for ${v.date}.`, now);
    } else {
      const feedback = clean(input.feedback, 400) || fail('Tell your chef what to change.');
      await bump(db, v, {status: 'scheduled', menu_feedback: feedback}, now);
      await event(db, v.id, user, 'menu_changes', `Changes requested: ${feedback}`, now);
      await notify(db, chefUser, v.id, 'Menu changes requested', feedback, now);
    }
    return await visitDetail(db, user, v.id, now);
  });
}

// ---------- Visit progress ----------
// Shopping can start within 24 hours. Allergy-sensitive menus require approval in Tava or a recorded direct approval.
export async function advanceVisit(db, user, visitId, input, now = Date.now()) {
  requireRole(user, 'chef');
  try { return await advanceTx(db, user, visitId, input, now); }
  catch (e) {
    if (e.safety) await db.tx(async () => await openIssue(db, e.safety.visitId, 'allergy', 'urgent', e.safety.summary, user.id, now));
    throw e;
  }
}
async function advanceTx(db, user, visitId, input, now) {
  return await db.tx(async () => {
    const {v} = await loadForUpdate(db, user, visitId, input.version, ['chef']);
    const hours = hoursUntil(v.date, v.start_min, now);
    let next;
    if (v.status === 'scheduled') fail(v.menu_feedback ? 'The household asked for menu changes. Send a revised menu first.' : 'Propose a menu first.', 409);
    else if (['menu_proposed', 'menu_approved'].includes(v.status)) {
      if (hours > MENU_LOCK_HOURS) fail(v.status === 'menu_proposed' ? 'Get the menu approved first. Within 24 hours of the visit you can go ahead with the menu you proposed.' : 'You can start shopping within 24 hours of the visit.', 409);
      next = v.grocery_mode === 'chef_shops' ? 'shopping' : 'cooking';
      if (v.status === 'menu_proposed') {
        const h = await db.get('SELECT allergies, other_allergies FROM households WHERE id=?', v.household_id);
        if (h.allergies.length || h.other_allergies) {
          if (input.household_approved_offline !== true) fail('Confirm the household approved this exact menu and discussed their allergies with you before you continue.', 422);
          await event(db, v.id, user, 'menu_approval_recorded', 'Chef recorded household approval of the proposed menu and confirmed they discussed the listed allergies.', now);
          await notify(db, (await db.get('SELECT user_id FROM households WHERE id=?', v.household_id)).user_id, v.id,
            'Menu approval recorded', `${user.name} recorded that you approved the menu outside Tava. Contact support if this is incorrect.`, now);
        } else {
          await event(db, v.id, user, 'menu_fallback', 'No reply from the household 24 hours ahead; cooking the proposed menu.', now);
        }
      }
    }
    else if (v.status === 'shopping') next = 'cooking';
    else if (v.status === 'cooking') next = 'completed';
    else fail('This visit cannot move forward.', 409);
    const problems = await safetyProblems(db, v);
    if (problems.length) {
      const e = new AppError(`Stopped for safety: ${problems.join('; ')}. Ops has been alerted.`, 422);
      e.safety = {visitId: v.id, summary: `Safety block for ${user.name}: ${problems.join('; ')}.`};
      throw e;
    }
    const updates = {status: next};
    if (v.allergy_recheck) {
      if (input.household_approved_offline !== true) fail('The household updated their allergies. Confirm the current menu with them before you continue.', 422);
      await event(db, v.id, user, 'allergy_recheck_recorded', 'Chef confirmed the current allergies and received household approval of the menu.', now);
      updates.allergy_recheck = 0;
    }
    if (next === 'completed') {
      if (hours > -Math.min(60, v.minutes / 2) / 60) fail('You can complete the visit once it has been under way for a while.', 409);
      const missing = CHECKLIST.filter(c => !v.checklist[c.id]);
      if (missing.length) fail(`Finish the checklist first: ${missing.map(m => m.label).join('; ')}.`);
      if (v.grocery_mode === 'chef_shops' && !await db.get('SELECT 1 FROM receipts WHERE visit_id=?', v.id)) fail('Add your grocery receipt before completing.');
      for (const m of v.menu) await db.run('UPDATE dishes SET times_cooked=times_cooked+1 WHERE id=? AND chef_id=?', m.id, v.chef_id);
      updates.completed_at = stampOf(now);
    }
    await bump(db, v, updates, now);
    if (next === 'completed') {
      await bumpStat(db, v.chef_id, 'completed');
      const n = (await db.get("SELECT COUNT(*) n FROM visits WHERE chef_id=? AND household_id=? AND status='completed'", v.chef_id, v.household_id)).n;
      if (n === 3) await bumpStat(db, v.chef_id, 'repeat_households');
    }
    const words = {shopping: 'Shopping for groceries', cooking: 'Cooking now', completed: 'Visit completed'};
    await event(db, v.id, user, next, words[next] + '.', now);
    const hUser = (await db.get('SELECT user_id FROM households WHERE id=?', v.household_id)).user_id;
    const firstOf = n => String(n || '').split(' ')[0];
    if (next === 'completed' && v.trial) await notify(db, hUser, v.id, `Keep ${firstOf(user.name)} every week?`,
      `Your trial is done. Start a weekly plan with ${firstOf(user.name)} on ${DAY_NAMES[weekday(v.date)]}s at ${clock(v.start_min)}, the same time as today, in one step. Then rate the visit and check the grocery true-up.`, now);
    else await notify(db, hUser, v.id, words[next], next === 'completed' ? 'Rate the visit and check your grocery true-up.' : `${user.name}: ${words[next].toLowerCase()}.`, now);
    return await visitDetail(db, user, v.id, now);
  });
}
export async function saveChecklist(db, user, visitId, input, now = Date.now()) {
  requireRole(user, 'chef');
  return await db.tx(async () => {
    const {v} = await loadForUpdate(db, user, visitId, input.version, ['chef']);
    if (!['shopping', 'cooking'].includes(v.status)) fail('The checklist opens once the visit starts.', 409);
    const items = Object.fromEntries(CHECKLIST.map(c => [c.id, !!input.items?.[c.id]]));
    await bump(db, v, {checklist: JSON.stringify(items)}, now);
    return await visitDetail(db, user, v.id, now);
  });
}
// Receipts: while shopping or cooking, and for 48 hours after completion. Spending above deposit x 1.2 isn't billed
// until the household approves it.
export async function addReceipt(db, user, visitId, input, now = Date.now()) {
  requireRole(user, 'chef');
  return await db.tx(async () => {
    const {v} = await loadForUpdate(db, user, visitId, null, ['chef']);
    if (v.grocery_mode !== 'chef_shops') fail('This household provides its own groceries.');
    const lateOk = v.status === 'completed' && v.completed_at && now - Date.parse(v.completed_at) <= RECEIPT_WINDOW_HOURS * 3600e3;
    if (!['shopping', 'cooking'].includes(v.status) && !lateOk) fail(v.status === 'completed' ? `Receipts close ${RECEIPT_WINDOW_HOURS} hours after the visit. Contact support.` : 'Add receipts once you start shopping.', 409);
    const amount = intIn(input.amount, 1, 200000, 'Receipt amount (cents)');
    const store = clean(input.store, 80) || fail('Name the store.');
    await db.run('INSERT INTO receipts(id,visit_id,amount,store,created_at) VALUES(?,?,?,?,?)', id(), v.id, amount, store, stampOf(now));
    const total = (await db.get('SELECT SUM(amount) s FROM receipts WHERE visit_id=?', v.id)).s;
    await bump(db, v, {grocery_actual: total}, now);
    await event(db, v.id, user, 'receipt', `Receipt from ${store}: ${money(amount)}.`, now);
    if (total > v.grocery_cap && !v.grocery_approved && v.grocery_actual <= v.grocery_cap) {
      const hUser = (await db.get('SELECT user_id FROM households WHERE id=?', v.household_id)).user_id;
      await notify(db, hUser, v.id, 'Approve extra grocery spend?', `Groceries came to ${money(total)}, above your ${money(v.grocery_cap)} limit. Approve or dispute the extra ${money(total - v.grocery_cap)}.`, now);
    }
    return await visitDetail(db, user, v.id, now);
  });
}
export async function respondGroceries(db, user, visitId, input, now = Date.now()) {
  requireRole(user, 'household');
  return await db.tx(async () => {
    const {v} = await loadForUpdate(db, user, visitId, input.version, ['household']);
    if (!(v.grocery_actual > v.grocery_cap) || v.grocery_approved) fail('There is no grocery overage to approve.', 409);
    if (input.approve) {
      await bump(db, v, {grocery_approved: 1}, now);
      await event(db, v.id, user, 'groceries_approved', `Approved groceries of ${money(v.grocery_actual)}.`, now);
    } else {
      await openIssue(db, v.id, 'other', 'normal', `Household disputes ${money(v.grocery_actual - v.grocery_cap)} of grocery spend above the limit.`, user.id, now);
      await event(db, v.id, user, 'groceries_disputed', 'Grocery overage disputed; ops will review.', now);
    }
    return await visitDetail(db, user, v.id, now);
  });
}

// ---------- Cancellations ----------
async function withdrawOffers(db, visitId, now, note = 'This visit no longer needs cover.') {
  for (const o of await db.all("SELECT o.*, c.user_id FROM cover_offers o JOIN chefs c ON c.id=o.chef_id WHERE o.visit_id=? AND o.status='offered'", visitId)) {
    await db.run("UPDATE cover_offers SET status='withdrawn', responded_at=? WHERE id=?", stampOf(now), o.id);
    await notify(db, o.user_id, visitId, 'Cover request closed', note, now);
  }
}
async function cancelInternal(db, v, user, reason, charge, now) {
  await db.run(`UPDATE visits SET status='cancelled',cancel_labor=?,cancel_reason=?,version=version+1,updated_at=? WHERE id=?`, charge.labor, clean(reason, 200), stampOf(now), v.id);
  await withdrawOffers(db, v.id, now);
  await event(db, v.id, user, 'cancelled', `Cancelled: ${reason}. ${charge.policy}`, now);
  if (v.chef_id) await notify(db, (await db.get('SELECT user_id FROM chefs WHERE id=?', v.chef_id))?.user_id, v.id, 'Visit cancelled', `${v.date} at ${clock(v.start_min)} was cancelled.`, now);
}
export async function cancelVisit(db, user, visitId, input, now = Date.now()) {
  requireRole(user, 'household');
  return await db.tx(async () => {
    const {v} = await loadForUpdate(db, user, visitId, input.version, ['household']);
    if (!ACTIVE_STATES.includes(v.status) || ['shopping', 'cooking'].includes(v.status)) fail('This visit can no longer be cancelled here. Report an issue instead.', 409);
    const charge = cancellationCharge(v, now);
    await cancelInternal(db, v, user, clean(input.reason, 200) || 'Cancelled by household', charge, now);
    return {visit: await visitDetail(db, user, v.id, now), charge};
  });
}

// ---------- The backup ladder ----------
// 1) named backup, 2) standby chefs, 3) any eligible chef with open work time. Rungs 1-2 are funded by the reliability
// plan and only used for visits that have it. Nobody is assigned until they accept; offers expire and roll to the next
// candidate. Inside LATE_HOURS several chefs are asked at once and the first to accept gets it. With nobody left, the
// household chooses a full refund or for us to keep looking.
async function openIssue(db, visitId, kind, priority, summary, createdBy, now) {
  await db.run(`INSERT INTO issues(id,visit_id,kind,status,priority,summary,created_by,created_at) VALUES(?,?,?,'open',?,?,?,?)`, id(), visitId, kind, priority, clean(summary, 500), createdBy || 'system', stampOf(now));
  await notifyOps(db, visitId, priority === 'urgent' ? `URGENT: ${kind}` : `New ${kind} issue`, summary, now);
}
async function triedChefs(db, v) {
  return new Set([v.original_chef_id, v.chef_id,
    ...(await db.all(`SELECT c.id FROM events e JOIN chefs c ON c.user_id=e.actor_id WHERE e.visit_id=? AND e.kind IN ('call_out','primary_unavailable')`, v.id)).map(r => r.id),
    ...(await db.all(`SELECT chef_id FROM cover_offers WHERE visit_id=? AND status IN ('declined','expired')`, v.id)).map(r => r.chef_id)].filter(Boolean));
}
async function ladderCandidates(db, v) {
  const h = await db.get('SELECT * FROM households WHERE id=?', v.household_id);
  const need = needOf(h, {tier: v.tier, grocery_mode: v.grocery_mode});
  const skip = await triedChefs(db, v);
  for (const o of await db.all("SELECT chef_id FROM cover_offers WHERE visit_id=? AND status='offered'", v.id)) skip.add(o.chef_id);
  // A named backup, previously paid add-on, or plan coverage enables the standby rungs.
  const reliable = !!v.backup_chef_id || v.reliability_fee > 0 || (!!v.plan_id && !!(await db.get('SELECT reliability FROM plans WHERE id=?', v.plan_id))?.reliability), out = [], seen = new Set();
  const add = (chef, rung) => { if (!seen.has(chef.id)) { seen.add(chef.id); out.push({chef, rung}); } };
  const free = await freeMap(db, v.date, v.start_min, v.minutes, v.id);
  if (reliable && v.backup_chef_id && !skip.has(v.backup_chef_id) && free.has(v.backup_chef_id)) {
    const b = await db.get("SELECT * FROM chefs WHERE id=? AND status='active'", v.backup_chef_id);
    if (b && eligibility({...b}, need).ok) add(b, 'named backup');
  }
  const ranked = await rankChefs(db, need, [...skip]);
  if (reliable) for (const r of ranked) if (free.get(r.chef.id) === 'standby') add(r.chef, 'standby chef');
  for (const r of ranked) if (free.get(r.chef.id) === 'work') add(r.chef, 'available chef');
  return out;
}
async function offerNext(db, v, reason, now) {
  const hours = hoursUntil(v.date, v.start_min, now);
  if (hours <= 0) return await toFallback(db, v, `${reason}. The visit time has passed`, now);
  const list = await ladderCandidates(db, v);
  const open = (await db.get("SELECT COUNT(*) n FROM cover_offers WHERE visit_id=? AND status='offered'", v.id)).n;
  if (!list.length) return open ? {searching: true} : await toFallback(db, v, reason, now);
  const batch = Math.max(0, (hours < LATE_HOURS ? 3 : 1) - open);
  const minutes = hours < URGENT_HOURS ? 15 : OFFER_MINUTES;
  const latest = localToUtc(v.date, v.start_min) - 30 * 60000;
  const expires = Math.max(Math.min(now + minutes * 60000, latest), now + 10 * 60000);
  const round = ((await db.get('SELECT MAX(round) r FROM cover_offers WHERE visit_id=?', v.id)).r || 0) + 1;
  const h = await db.get('SELECT name FROM households WHERE id=?', v.household_id);
  for (const {chef, rung} of list.slice(0, batch)) {
    await db.run(`INSERT INTO cover_offers(id,visit_id,chef_id,rung,round,status,expires_at,created_at) VALUES(?,?,?,?,?,'offered',?,?)`, id(), v.id, chef.id, rung, round, stampOf(expires), stampOf(now));
    await notify(db, chef.user_id, v.id, 'Can you cover a visit?', `${h.name}, ${v.date} at ${clock(v.start_min)} (${Math.round(v.minutes / 60)}h). Accept by ${new Date(expires).toLocaleTimeString('en-US', {timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit'})}.`, now);
    await event(db, v.id, null, 'offer', `Asked ${chef.name} (${rung}) to cover.`, now);
  }
  return {searching: true, offered: Math.min(batch, list.length)};
}
// Start looking for cover. The visit is unassigned (free to cancel) until a chef accepts.
async function startCoverage(db, v, actor, reason, now) {
  const hours = hoursUntil(v.date, v.start_min, now);
  await db.run(`UPDATE visits SET chef_id=NULL,status='uncovered',coverage='offered',version=version+1,updated_at=? WHERE id=?`, stampOf(now), v.id);
  await withdrawOffers(db, v.id, now);
  await event(db, v.id, actor, 'uncovered', `${reason}. Looking for a backup chef.`, now);
  if (hours < URGENT_HOURS) await openIssue(db, v.id, 'coverage', 'urgent', `Late change (${Math.max(0, hours).toFixed(1)}h before the visit): ${reason}. Offers are out; call chefs directly.`, actor?.id, now);
  const hUser = (await db.get('SELECT user_id FROM households WHERE id=?', v.household_id)).user_id;
  await notify(db, hUser, v.id, 'Finding your backup chef', `${reason}. We're checking which eligible chefs can help and will confirm if one accepts. You won't be charged unless a chef is confirmed.`, now);
  return await offerNext(db, await db.get('SELECT * FROM visits WHERE id=?', v.id), reason, now);
}
async function toFallback(db, v, reason, now) {
  await withdrawOffers(db, v.id, now);
  await db.run(`UPDATE visits SET chef_id=NULL,status='uncovered',coverage='fallback_offered',version=version+1,updated_at=? WHERE id=?`, stampOf(now), v.id);
  await event(db, v.id, null, 'unfilled', `${reason}. No backup chef accepted.`, now);
  const h = await db.get('SELECT * FROM households WHERE id=?', v.household_id);
  if (!await db.get("SELECT 1 FROM issues WHERE visit_id=? AND kind='coverage' AND status='open'", v.id))
    await openIssue(db, v.id, 'coverage', 'high', `No chef for ${h.name} on ${v.date} at ${clock(v.start_min)}. ${reason}. Household offered a refund or for us to keep looking.`, null, now);
  await notify(db, h.user_id, v.id, 'We couldn’t confirm a backup chef', `For ${v.date}: choose a full refund, or ask us to keep looking. Our team is also calling chefs directly.`, now);
  return {covered: false};
}
// Assign a chef to a visit that needs cover (accepted offer or ops). The menu restarts with the new chef's own dishes,
// the household's price stays the same, and any difference in the chef's rate is recorded as platform-absorbed.
async function assignCover(db, v, chef, rung, actor, now) {
  const pay = Math.round(chef.hourly_rate * v.minutes / 60);
  const prior = v.menu?.length ? `Previously planned: ${v.menu.map(m => m.name).join(', ')}. ` : '';
  await db.run(`UPDATE visits SET chef_id=?,status='scheduled',coverage='covered',covered_at=?,covering_rate=?,absorbed=?,menu='[]',menu_feedback='',
    menu_note=?,version=version+1,updated_at=? WHERE id=?`, chef.id, stampOf(now), chef.hourly_rate, Math.max(0, pay - v.labor),
    clean(prior + 'Propose your own dishes for this visit.', 400), stampOf(now), v.id);
  await withdrawOffers(db, v.id, now, `${chef.name} is covering this visit. Thanks for checking.`);
  await db.run(`UPDATE issues SET status='resolved',resolution=?,owner_name=?,resolved_at=?,version=version+1 WHERE visit_id=? AND kind='coverage' AND status='open'`,
    `Covered by ${chef.name} (${rung}).`, actor?.name || 'Backup ladder', stampOf(now), v.id);
  await event(db, v.id, actor, 'covered', `Covered by ${chef.name} (${rung}).`, now);
  const h = await db.get('SELECT * FROM households WHERE id=?', v.household_id);
  await notify(db, h.user_id, v.id, 'Your backup chef is confirmed', `${chef.name} will cook on ${v.date} at ${clock(v.start_min)}. They have your playbook and will send a menu. Price unchanged.`, now);
  await notify(db, chef.user_id, v.id, 'You are covering a visit', `Cover ${h.name} on ${v.date} at ${clock(v.start_min)}. Read their playbook and propose a menu.`, now);
}
export async function respondOffer(db, user, visitId, input, now = Date.now()) {
  requireRole(user, 'chef');
  return await db.tx(async () => {
    const c = await chefFor(db, user) || fail('Create your profile first.', 404);
    const v = await db.get('SELECT * FROM visits WHERE id=? FOR UPDATE', String(visitId)) || fail('Visit not found.', 404);
    const offer = await openOfferFor(db, v.id, c.id) || fail('This request is no longer open.', 409);
    if (Date.parse(offer.expires_at) <= now) { await sweepOffers(db, now); fail('This request has expired.', 409); }
    if (!input.accept) {
      await db.run("UPDATE cover_offers SET status='declined', responded_at=? WHERE id=?", stampOf(now), offer.id);
      await event(db, v.id, user, 'offer_declined', `${c.name} can't cover.`, now);
      if (!await db.get("SELECT 1 FROM cover_offers WHERE visit_id=? AND status='offered'", v.id)) await offerNext(db, await db.get('SELECT * FROM visits WHERE id=?', v.id), 'Previous backup declined', now);
      return {accepted: false, visits: await myVisits(db, user, now)};
    }
    if (v.coverage !== 'offered' || v.chef_id) fail('Another chef already accepted.', 409);
    const h = await db.get('SELECT * FROM households WHERE id=?', v.household_id);
    if (!eligibility({...c}, needOf(h, {tier: v.tier, grocery_mode: v.grocery_mode})).ok) fail('Your profile no longer fits this household.', 409);
    if (!await freeFor(db, c.id, v.date, v.start_min, v.minutes, {allowStandby: true, ignoreVisit: v.id})) fail('You now have another visit at that time.', 409);
    await db.run("UPDATE cover_offers SET status='accepted', responded_at=? WHERE id=?", stampOf(now), offer.id);
    await assignCover(db, v, c, offer.rung, user, now);
    return {accepted: true, visit: await visitDetail(db, user, v.id, now)};
  });
}
// Expire stale offers and move each affected visit to its next candidates. Runs every minute and before reads that care.
export async function sweepOffers(db, now = Date.now()) {
  return await db.tx(async () => {
    const stale = await db.all("SELECT * FROM cover_offers WHERE status='offered' AND expires_at<=?", stampOf(now));
    for (const o of stale) await db.run("UPDATE cover_offers SET status='expired', responded_at=? WHERE id=?", stampOf(now), o.id);
    const visits = new Set(stale.map(o => o.visit_id));
    for (const v of await db.all(`SELECT * FROM visits WHERE coverage='offered' AND status='uncovered' AND date<=?`, addDays(localToday(now), 1)))
      if (hoursUntil(v.date, v.start_min, now) <= 0) visits.add(v.id);
    for (const vid of visits) {
      const v = await db.get('SELECT * FROM visits WHERE id=?', vid);
      if (v.coverage === 'offered' && !await db.get("SELECT 1 FROM cover_offers WHERE visit_id=? AND status='offered'", vid)) await offerNext(db, v, 'No reply from the previous backup', now);
      else if (v.coverage === 'offered' && hoursUntil(v.date, v.start_min, now) <= 0) await toFallback(db, v, 'The visit time arrived before a chef accepted', now);
    }
    return stale.length;
  });
}
export async function callOut(db, user, visitId, input, now = Date.now()) {
  requireRole(user, 'chef');
  return await db.tx(async () => {
    const {v} = await loadForUpdate(db, user, visitId, input.version, ['chef']);
    if (!['scheduled', 'menu_proposed', 'menu_approved'].includes(v.status)) fail('You can only call out before you start shopping. Report an issue for anything later.', 409);
    const reason = clean(input.reason, 200) || fail('Give a short reason so the backup chef and household understand.');
    await event(db, v.id, user, 'call_out', `${user.name} called out: ${reason}`, now);
    await bumpStat(db, v.chef_id, 'call_outs');
    if (hoursUntil(v.date, v.start_min, now) <= 0) {
      await db.run('UPDATE visits SET chef_id=NULL WHERE id=?', v.id);
      await openIssue(db, v.id, 'coverage', 'urgent', `${user.name} called out after the visit's start time: ${reason}.`, user.id, now);
      const result = await toFallback(db, await db.get('SELECT * FROM visits WHERE id=?', v.id), `${user.name} can't make it and the visit has already started`, now);
      return {result: {...result, late: true}, visits: await myVisits(db, user, now)};
    }
    const result = await startCoverage(db, v, user, `${user.name} called out`, now);
    return {result, visits: await myVisits(db, user, now)};
  });
}
// With no chef confirmed: a full refund, or keep looking (ops keeps assigning until the visit time).
export async function chooseFallback(db, user, visitId, input, now = Date.now()) {
  requireRole(user, 'household');
  return await db.tx(async () => {
    const {v} = await loadForUpdate(db, user, visitId, input.version, ['household']);
    if (v.coverage !== 'fallback_offered') fail('There is no fallback choice for this visit.', 409);
    if (input.choice === 'refund') {
      await db.run(`UPDATE visits SET status='cancelled',coverage='refunded',labor=0,fee=0,reliability_fee=0,cancel_labor=0,cancel_reason='No chef available',version=version+1,updated_at=? WHERE id=?`, stampOf(now), v.id);
      await event(db, v.id, user, 'refunded', 'Household chose a full refund.', now);
      await db.run(`UPDATE issues SET status='resolved',resolution='Full refund issued.',resolved_at=?,version=version+1 WHERE visit_id=? AND kind='coverage' AND status='open'`, stampOf(now), v.id);
    } else if (input.choice === 'keep_looking') {
      await bump(db, v, {menu_feedback: v.menu_feedback}, now);
      await event(db, v.id, user, 'keep_looking', 'Household asked us to keep looking for a chef.', now);
      await db.run(`UPDATE issues SET priority='urgent',version=version+1 WHERE visit_id=? AND kind='coverage' AND status='open'`, v.id);
      await notifyOps(db, v.id, 'Household wants a chef', 'They asked us to keep looking. Assign anyone eligible.', now);
    } else fail('Choose refund or keep looking.');
    return await visitDetail(db, user, v.id, now);
  });
}
export async function rateVisit(db, user, visitId, input, now = Date.now()) {
  requireRole(user, 'household');
  return await db.tx(async () => {
    const {v} = await loadForUpdate(db, user, visitId, input.version, ['household']);
    if (v.status !== 'completed' || !v.chef_id) fail('Rate a visit after it is completed.', 409);
    if (v.rating) fail('You already rated this visit.', 409);
    const rating = intIn(input.rating, 1, 5, 'Rating');
    const share = !!input.share_consent;
    const review = clean(input.review, 500);
    await bump(db, v, {rating, review, share_consent: share ? 1 : 0, review_public: review && input.review_public ? 1 : 0}, now);
    await bumpStat(db, v.chef_id, 'rating_sum', rating); await bumpStat(db, v.chef_id, 'rating_n');
    const hood = NEIGHBORHOODS[(await db.get('SELECT neighborhood FROM households WHERE id=?', v.household_id)).neighborhood].name;
    // Verified posts only for dishes the rated chef owns and cooked.
    if (share) for (const m of v.menu) if (await db.get('SELECT 1 FROM dishes WHERE id=? AND chef_id=?', m.id, v.chef_id))
      await db.run('INSERT INTO posts(id,chef_id,visit_id,dish_id,caption,verified,created_at) VALUES(?,?,?,?,?,1,?)', id(), v.chef_id, v.id, m.id, `${m.name}, cooked for a ${hood} household`, stampOf(now));
    if (rating >= 4) for (const m of v.menu.slice(0, 2)) if (!await db.get("SELECT 1 FROM playbook WHERE household_id=? AND kind='favorite' AND text=?", v.household_id, m.name))
      await db.run('INSERT INTO playbook(id,household_id,kind,text,author_id,author_name,created_at) VALUES(?,?,?,?,?,?,?)', id(), v.household_id, 'favorite', m.name, user.id, user.name, stampOf(now));
    await event(db, v.id, user, 'rated', `Rated ${rating}/5.`, now);
    return await visitDetail(db, user, v.id, now);
  });
}

// ---------- Re-checks when a profile changes ----------
// A household's allergies, diets or neighborhood changed: every upcoming visit and plan is checked again.
async function recheckHouseholdVisits(db, h, actor, now) {
  await db.tx(async () => {
    for (const v of await db.all(`SELECT * FROM visits WHERE household_id=? AND status IN ${ACTIVE_SQL}`, h.id)) {
      const need = needOf(h, {tier: v.tier, grocery_mode: v.grocery_mode});
      const chef = v.chef_id && await db.get('SELECT * FROM chefs WHERE id=?', v.chef_id);
      const problems = await safetyProblems(db, v);
      if (['shopping', 'cooking'].includes(v.status)) {
        if (problems.length) {
          await openIssue(db, v.id, 'allergy', 'urgent', `Allergies changed during a visit in progress: ${problems.join('; ')}.`, actor.id, now);
          if (chef) await notify(db, chef.user_id, v.id, 'STOP: allergies changed', `${h.name} updated their allergies: ${problems.join('; ')}. Do not serve affected dishes; ops is calling you.`, now);
        }
        continue;
      }
      if (v.status === 'uncovered') continue; // the ladder always uses the current profile
      const dishConflicts = allergenConflicts(await mapAsync(v.menu || [], async m => (await db.get('SELECT * FROM dishes WHERE id=?', m.id)) || m), h.allergies);
      if (dishConflicts.length) await db.run(`UPDATE visits SET menu='[]',menu_note='',version=version+1 WHERE id=?`, v.id);
      if (chef && !eligibility({...chef}, need).ok) {
        v.menu = dishConflicts.length ? [] : v.menu;
        await event(db, v.id, actor, 'profile_changed', `${h.name}'s needs changed; ${chef.name} isn't set up for them.`, now);
        await notify(db, chef.user_id, v.id, 'Visit moved to another chef', `${h.name} changed their allergies or diet, so this visit needs a chef set up for them.`, now);
        await startCoverage(db, await db.get('SELECT * FROM visits WHERE id=?', v.id), actor, `Your allergies or diet changed and ${chef.name} isn't set up for them`, now);
        continue;
      }
      if (problems.length) {
        await db.run(`UPDATE visits SET status='scheduled',menu='[]',menu_feedback=?,version=version+1,updated_at=? WHERE id=?`,
          clean(`Allergies changed: ${problems.join('; ')}. Please propose a new menu.`, 400), stampOf(now), v.id);
        await event(db, v.id, actor, 'menu_reset', `Menu cleared for safety: ${problems.join('; ')}.`, now);
        if (chef) await notify(db, chef.user_id, v.id, 'New menu needed', `${h.name}'s allergies changed (${problems.join('; ')}). Propose a new menu.`, now);
      }
      if (v.backup_chef_id) {
        const b = await db.get('SELECT * FROM chefs WHERE id=?', v.backup_chef_id);
        if (!eligibility({...b}, need).ok) await db.run('UPDATE visits SET backup_chef_id=NULL WHERE id=?', v.id);
      }
    }
    for (const p of await db.all("SELECT * FROM plans WHERE household_id=? AND status IN ('active','paused')", h.id)) {
      const need = needOf(h, {tier: p.tier, grocery_mode: p.grocery_mode});
      const b = p.backup_chef_id && await db.get('SELECT * FROM chefs WHERE id=?', p.backup_chef_id);
      if (b && !eligibility({...b}, need).ok) await db.run('UPDATE plans SET backup_chef_id=NULL,version=version+1 WHERE id=?', p.id);
      const c = await db.get('SELECT * FROM chefs WHERE id=?', p.chef_id);
      if (!eligibility({...c}, need).ok) await notify(db, h.user_id, null, 'Your plan needs a new chef', `${c.name} isn't set up for your updated allergies or diet. Upcoming visits are being covered; choose a new main chef from your matches.`, now);
    }
  });
}
// A chef narrowed their profile or was deactivated: upcoming visits they can no longer do go down the ladder (counted as gaps).
async function recheckChefVisits(db, chefId, actor, reason, now) {
  await db.tx(async () => {
    const chef = await db.get('SELECT * FROM chefs WHERE id=?', chefId);
    for (const v of await db.all(`SELECT * FROM visits WHERE (chef_id=? OR backup_chef_id=?) AND status IN ('scheduled','menu_proposed','menu_approved')`, chefId, chefId)) {
      const h = await db.get('SELECT * FROM households WHERE id=?', v.household_id);
      const ok = chef.status === 'active' && eligibility({...chef}, needOf(h, {tier: v.tier, grocery_mode: v.grocery_mode})).ok;
      if (ok) continue;
      if (v.backup_chef_id === chefId) await db.run('UPDATE visits SET backup_chef_id=NULL WHERE id=?', v.id);
      if (v.chef_id === chefId) {
        await event(db, v.id, {id: chef.user_id, name: chef.name}, 'primary_unavailable', `${reason}.`, now);
        await bumpStat(db, chefId, 'gaps');
        await startCoverage(db, await db.get('SELECT * FROM visits WHERE id=?', v.id), actor, reason, now);
      }
    }
    for (const p of await db.all("SELECT * FROM plans WHERE backup_chef_id=? AND status IN ('active','paused')", chefId)) {
      const h = await db.get('SELECT * FROM households WHERE id=?', p.household_id);
      if (!(chef.status === 'active' && eligibility({...chef}, needOf(h, {tier: p.tier, grocery_mode: p.grocery_mode})).ok))
        await db.run('UPDATE plans SET backup_chef_id=NULL,version=version+1 WHERE id=?', p.id);
    }
  });
}

// ---------- Issues ----------
export async function reportIssue(db, user, visitId, input, now = Date.now()) {
  requireRole(user, 'household', 'chef');
  return await db.tx(async () => {
    const {v} = await loadForUpdate(db, user, visitId, null, ['household', 'chef']);
    const kind = ['quality', 'allergy', 'other'].includes(input.kind) ? input.kind : fail('Choose an issue type.');
    const summary = clean(input.summary, 500) || fail('Describe what happened.');
    await db.run(`INSERT INTO issues(id,visit_id,kind,status,priority,summary,created_by,created_at) VALUES(?,?,?,'open',?,?,?,?)`, id(), v.id, kind, kind === 'allergy' ? 'urgent' : 'normal', summary, user.id, stampOf(now));
    await event(db, v.id, user, 'issue', `Issue reported (${kind}).`, now);
    await notifyOps(db, v.id, kind === 'allergy' ? 'URGENT allergy report' : 'New issue', summary, now);
    return await visitDetail(db, user, v.id, now);
  });
}

// ---------- Posts (verified portfolio feed) ----------
export async function feed(db, input = {}) {
  const cuisine = CUISINES.includes(input.cuisine) ? input.cuisine : null;
  const diet = DIETS.includes(input.diet) ? input.diet : null;
  return await db.all(`SELECT p.*, c.name chef_name, c.photo chef_photo, c.home_neighborhood, d.name dish_name, d.cuisine, d.tags
    FROM posts p JOIN chefs c ON c.id=p.chef_id AND c.status='active' LEFT JOIN dishes d ON d.id=p.dish_id
    WHERE (?::text IS NULL OR d.cuisine=?) AND (?::text IS NULL OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(d.tags) t(value) WHERE t.value=?))
    ORDER BY p.verified DESC, p.created_at DESC LIMIT 60`, cuisine, cuisine, diet, diet);
}
export async function createPost(db, user, input, now = Date.now()) {
  requireRole(user, 'chef');
  const c = await chefFor(db, user) || fail('Create your profile first.', 404);
  const dish = input.dish_id ? await db.get('SELECT * FROM dishes WHERE id=? AND chef_id=? AND active=1', String(input.dish_id), c.id) || fail('Dish not found.', 404) : null;
  const caption = clean(input.caption, 280) || fail('Write a caption.');
  const photo = photoRef(input.photo);
  await db.run('INSERT INTO posts(id,chef_id,dish_id,caption,photo,verified,created_at) VALUES(?,?,?,?,?,0,?)', id(), c.id, dish?.id || null, caption, photo, stampOf(now));
  return await db.all('SELECT * FROM posts WHERE chef_id=? ORDER BY created_at DESC', c.id);
}

// ---------- Operations ----------
export async function opsBoard(db, user, now = Date.now()) {
  requireRole(user, 'ops');
  await sweepOffers(db, now);
  const pilotFunnel = await funnel(db, now);
  const today = localToday(now);
  const stats = new Map((await db.all('SELECT * FROM chef_stats')).map(r => [r.chef_id, r]));
  const dishCounts = new Map((await db.all('SELECT chef_id, COUNT(*) n FROM dishes WHERE active=1 GROUP BY chef_id')).map(r => [r.chef_id, r.n]));
  return {
    funnel: pilotFunnel,
    issues: await db.all(`SELECT i.*, v.date, v.start_min, h.name household_name FROM issues i JOIN visits v ON v.id=i.visit_id JOIN households h ON h.id=v.household_id
      WHERE i.status='open' ORDER BY CASE i.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 ELSE 2 END, i.created_at`),
    uncovered: await db.all(`SELECT v.*, h.name household_name, h.neighborhood,
        (SELECT COUNT(*) FROM cover_offers o WHERE o.visit_id=v.id AND o.status='offered') open_offers
      FROM visits v JOIN households h ON h.id=v.household_id WHERE v.status='uncovered' ORDER BY v.date, v.start_min`),
    today: await db.all(`SELECT v.*, h.name household_name, c.name chef_name FROM visits v JOIN households h ON h.id=v.household_id LEFT JOIN chefs c ON c.id=v.chef_id WHERE v.date=? AND v.status!='cancelled' ORDER BY v.start_min`, today),
    chefs: (await db.all("SELECT * FROM chefs ORDER BY CASE WHEN pending_changes<>'{}' THEN 0 WHEN status='pending' THEN 1 WHEN status='draft' THEN 2 ELSE 3 END, name"))
      .map(c => ({...c, stats: publicStats(stats.get(c.id) || STATS0), dish_count: dishCounts.get(c.id) || 0})),
    standby: await db.all(`SELECT a.*, c.name chef_name FROM availability a JOIN chefs c ON c.id=a.chef_id WHERE a.kind='standby' AND a.active=1 AND a.date>=? AND a.date<=? ORDER BY a.date, a.start_min`, today, addDays(today, 14)),
    waitlist: await db.all('SELECT neighborhood, COUNT(*) n FROM waitlist GROUP BY neighborhood ORDER BY n DESC'),
    metrics: await metrics(db, now),
  };
}
export async function metrics(db, now = Date.now()) {
  const today = localToday(now);
  const callOuts = (await db.get("SELECT COUNT(*) n FROM events WHERE kind='call_out'")).n;
  const needed = (await db.get("SELECT COUNT(*) n FROM visits WHERE coverage IN ('covered','fallback_offered','fallback_accepted','refunded')")).n;
  const covered = (await db.get("SELECT COUNT(*) n FROM visits WHERE coverage='covered'")).n;
  const autoCovered = (await db.get("SELECT COUNT(DISTINCT visit_id) n FROM cover_offers WHERE status='accepted'")).n;
  const done = await db.get("SELECT COUNT(*) n, SUM(fee+reliability_fee-absorbed) revenue, SUM(absorbed) absorbed, SUM(labor+fee+reliability_fee) gbv, AVG(rating) rating FROM visits WHERE status='completed'");
  const trialConversion = await db.get(`WITH first_trials AS (
    SELECT household_id, MIN(completed_at) completed_at FROM visits
    WHERE trial=1 AND status='completed' AND completed_at IS NOT NULL GROUP BY household_id
  )
  SELECT COUNT(*) n, COUNT(*) FILTER (WHERE EXISTS (
    SELECT 1 FROM plans p WHERE p.household_id=t.household_id AND p.created_at::timestamptz >= t.completed_at::timestamptz
      AND p.created_at::timestamptz <= t.completed_at::timestamptz + interval '14 days'
  )) converted FROM first_trials t WHERE t.completed_at<=?`, stampOf(now - 14 * 864e5));
  const trueUps = await db.all("SELECT grocery_deposit, grocery_actual, grocery_cap, grocery_approved FROM visits WHERE status='completed' AND grocery_mode='chef_shops' AND grocery_actual>0");
  return {
    active_plans: (await db.get("SELECT COUNT(*) n FROM plans WHERE status='active'")).n,
    completed_visits: done.n || 0, gross_booking_value: done.gbv || 0, platform_revenue: done.revenue || 0, absorbed: done.absorbed || 0,
    avg_rating: done.rating ? Number(done.rating) : null,
    call_outs: callOuts, coverage_events: needed, auto_covered: autoCovered, covered,
    backup_fill_rate: needed ? covered / needed : null,
    open_offers: (await db.get("SELECT COUNT(*) n FROM cover_offers WHERE status='offered'")).n,
    fallbacks: (await db.get("SELECT COUNT(*) n FROM visits WHERE coverage IN ('fallback_offered','fallback_accepted','refunded')")).n,
    trial_cohort: trialConversion.n, trials_converted: trialConversion.converted,
    trial_conversion: trialConversion.n ? trialConversion.converted / trialConversion.n : null,
    grocery_owed: trueUps.reduce((s, r) => s + Math.max(0, groceryTrueUp(r.grocery_deposit, billableGroceries(r))), 0),
    grocery_refunds: trueUps.reduce((s, r) => s + Math.max(0, -groceryTrueUp(r.grocery_deposit, billableGroceries(r))), 0),
  };
}
// Ops vetting. Activation needs a clear background check, a passed tasting and a food handler card.
// approve_changes / reject_changes settle what an active chef asked to add (areas, services, diets, allergy training).
export async function vetChef(db, user, chefId, input, now = Date.now()) {
  requireRole(user, 'ops');
  return await db.tx(async () => {
    const c = await db.get('SELECT * FROM chefs WHERE id=?', String(chefId)) || fail('Chef not found.', 404);
    const bg = ['pending', 'clear', 'failed'].includes(input.background_check) ? input.background_check : c.background_check;
    const tasting = input.tasting_passed != null ? (input.tasting_passed ? 1 : 0) : c.tasting_passed;
    const food = input.food_handler != null ? (input.food_handler ? 1 : 0) : c.food_handler;
    let status = ['active', 'paused', 'pending'].includes(input.status) ? input.status : c.status;
    if (status === 'active' && !(bg === 'clear' && tasting && food)) fail('Activate only after the background check clears, the tasting passes, and the food handler card is on file.');
    const fields = {neighborhoods: c.neighborhoods, tiers: c.tiers, diets: c.diets, allergy_safe: c.allergy_safe};
    let pending = c.pending_changes || {};
    if (input.approve_changes) { for (const k of Object.keys(fields)) fields[k] = [...new Set([...fields[k], ...(pending[k] || [])])]; pending = {}; }
    else if (input.reject_changes) pending = {};
    await db.run('UPDATE chefs SET background_check=?,tasting_passed=?,food_handler=?,status=?,neighborhoods=?,tiers=?,diets=?,allergy_safe=?,pending_changes=?,version=version+1,updated_at=? WHERE id=?',
      bg, tasting, food, status, j(fields.neighborhoods), j(fields.tiers), j(fields.diets), j(fields.allergy_safe), JSON.stringify(pending), stampOf(now), c.id);
    if (status !== c.status) await notify(db, c.user_id, null, status === 'active' ? 'You are live' : `Profile ${status}`, status === 'active' ? 'Households in your neighborhoods can now book you.' : 'Your profile status changed.', now);
    if (input.approve_changes || input.reject_changes) await notify(db, c.user_id, null, input.approve_changes ? 'Profile changes approved' : 'Profile changes not approved', input.approve_changes ? 'Your new areas, services or training are live.' : 'Ops did not approve your requested changes. Reply in support for details.', now);
    if (status !== 'active' && c.status === 'active') await recheckChefVisits(db, c.id, user, `${c.name} is no longer active`, now);
    return await opsBoard(db, user, now);
  });
}
export async function assignChef(db, user, visitId, input, now = Date.now()) {
  requireRole(user, 'ops');
  return await db.tx(async () => {
    const v = await db.get('SELECT * FROM visits WHERE id=? FOR UPDATE', String(visitId)) || fail('Visit not found.', 404);
    if (!['uncovered', 'scheduled', 'menu_proposed', 'menu_approved'].includes(v.status)) fail('This visit cannot be reassigned.', 409);
    const chef = await activeChef(db, input.chef_id);
    if (chef.id === v.chef_id) fail(`${chef.name} is already assigned.`, 409);
    const h = await db.get('SELECT * FROM households WHERE id=?', v.household_id);
    const el = eligibility({...chef}, needOf(h, {tier: v.tier, grocery_mode: v.grocery_mode}));
    if (!el.ok) fail(`${chef.name} is not a fit: ${el.reasons.join('; ')}.`);
    if (!await freeFor(db, chef.id, v.date, v.start_min, v.minutes, {allowStandby: true, ignoreVisit: v.id})) fail(`${chef.name} isn't free then.`, 409);
    if (v.chef_id) await notify(db, (await db.get('SELECT user_id FROM chefs WHERE id=?', v.chef_id)).user_id, v.id, 'Visit reassigned', `${h.name} on ${v.date} was reassigned by ops.`, now);
    await assignCover(db, v, chef, 'assigned by ops', user, now);
    return await visitDetail(db, user, v.id, now);
  });
}
export async function eligibleFor(db, user, visitId) {
  requireRole(user, 'ops');
  const v = await db.get('SELECT * FROM visits WHERE id=?', String(visitId)) || fail('Visit not found.', 404);
  const h = await db.get('SELECT * FROM households WHERE id=?', v.household_id);
  const free = await freeMap(db, v.date, v.start_min, v.minutes, v.id);
  return (await rankChefs(db, needOf(h, {tier: v.tier, grocery_mode: v.grocery_mode}), [v.chef_id]))
    .map(r => ({id: r.chef.id, name: r.chef.name, score: r.score, free: free.has(r.chef.id), standby: free.get(r.chef.id) === 'standby'}))
    .sort((a, b) => b.free - a.free || b.score - a.score);
}
export async function resolveIssue(db, user, issueId, input, now = Date.now()) {
  requireRole(user, 'ops');
  return await db.tx(async () => {
    const i = await db.get('SELECT * FROM issues WHERE id=?', String(issueId)) || fail('Issue not found.', 404);
    if (input.version != null && Number(input.version) !== i.version) fail('This issue changed. Refresh and try again.', 409);
    if (i.status !== 'open') fail('This issue is already resolved.', 409);
    const resolution = clean(input.resolution, 400) || fail('Write what was done.');
    await db.run(`UPDATE issues SET status='resolved',resolution=?,owner_name=?,resolved_at=?,version=version+1 WHERE id=?`, resolution, user.name, stampOf(now), i.id);
    await event(db, i.visit_id, user, 'issue_resolved', `Issue resolved: ${resolution}`, now);
    const v = await db.get('SELECT household_id FROM visits WHERE id=?', i.visit_id);
    await notify(db, (await db.get('SELECT user_id FROM households WHERE id=?', v.household_id)).user_id, i.visit_id, 'Issue resolved', resolution, now);
    return await opsBoard(db, user, now);
  });
}

// ---------- Bootstrap ----------
export async function bootstrap(db, user, now = Date.now()) {
  const base = {user, catalog: {tiers: TIERS, groceryModes: GROCERY_MODES, neighborhoods: NEIGHBORHOODS, diets: DIETS, allergens: ALLERGENS, cuisines: CUISINES, goals: GOALS_OFFERED, checklist: CHECKLIST}, today: localToday(now)};
  if (!user) return base;
  const unread = (await db.get('SELECT COUNT(*) n FROM notifications WHERE user_id=? AND read_at IS NULL', user.id)).n;
  if (user.role === 'household') return {...base, unread, household: await myHousehold(db, user), plans: await myPlans(db, user, now), visits: await myVisits(db, user, now)};
  if (user.role === 'chef') return {...base, unread, chef: await myChef(db, user), visits: await myVisits(db, user, now), availability: await chefFor(db, user) ? await myAvailability(db, user, now) : []};
  return {...base, unread};
}
export {AppError};

// Email digests: one message per person for unread notifications not yet emailed. Run every minute by cron,
// so time-critical cover requests arrive within a minute while bursts of events become one email.
export async function emailDigests(db, send, now = Date.now(), appUrl = '') {
  const claim = id(), t = stampOf(now);
  const rows = await db.all(`WITH pending AS (
    SELECT id FROM notifications
    WHERE emailed_at IS NULL AND read_at IS NULL AND (email_claim_until IS NULL OR email_claim_until<=?)
    ORDER BY created_at, id LIMIT 500 FOR UPDATE SKIP LOCKED
  ), claimed AS (
    UPDATE notifications n SET email_claim=?, email_claim_until=?
    FROM pending p WHERE n.id=p.id RETURNING n.*
  )
  SELECT n.id, n.title, n.body, u.email, u.id user_id
  FROM claimed n JOIN users u ON u.id=n.user_id ORDER BY n.created_at, n.id`, t, claim, stampOf(now + 10 * 60000));
  const byUser = new Map();
  for (const r of rows) { if (!byUser.has(r.user_id)) byUser.set(r.user_id, []); byUser.get(r.user_id).push(r); }
  let sent = 0;
  for (const items of byUser.values()) {
    const subject = items.length === 1 ? items[0].title : `${items[0].title} (+${items.length - 1} more)`;
    const text = items.map(i => `• ${i.title}\n  ${i.body}`).join('\n\n') + (appUrl ? `\n\nOpen ${BRAND.name}: ${appUrl}` : '');
    const ids = j(items.map(i => i.id));
    const key = hashToken(ids);
    try { await send(items[0].email, subject, text, key); }
    catch { continue; } // The lease expires, allowing a transient failure to be retried.
    await db.run(`UPDATE notifications SET emailed_at=?, email_claim=NULL, email_claim_until=NULL
      WHERE email_claim=? AND id IN (SELECT jsonb_array_elements_text(?::jsonb))`, t, claim, ids);
    sent++;
  }
  return sent;
}
