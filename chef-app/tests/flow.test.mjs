import {test, beforeEach, after} from 'node:test';
import assert from 'node:assert/strict';
import {freshDb} from './_db.mjs';
import * as S from '../lib/server/services.mjs';
import {AppError, addDays, localToday, nextWeekday, localToUtc} from '../lib/domain.mjs';

const NOW = Date.parse('2027-03-01T20:00:00Z'); // Monday noon in San Francisco
let db;
const user = async email => await db.get('SELECT * FROM users WHERE email=?', email);
const chefUser = async name => await db.get('SELECT u.* FROM users u JOIN chefs c ON c.user_id=u.id WHERE c.name=?', name);
const chefId = async name => (await db.get('SELECT id FROM chefs WHERE name=?', name)).id;
const ops = async () => await db.get("SELECT * FROM users WHERE role='ops'");
const rejects = async (fn, status, re) => await assert.rejects(fn, e => e instanceof AppError && e.status === status && (!re || re.test(e.message)));
const acceptFirst = async visitId => {
  const o = await db.get("SELECT o.*, c.user_id FROM cover_offers o JOIN chefs c ON c.id=o.chef_id WHERE o.visit_id=? AND o.status='offered' ORDER BY o.created_at", visitId);
  if (!o) return null;
  await S.respondOffer(db, await db.get('SELECT * FROM users WHERE id=?', o.user_id), visitId, {accept: true}, NOW);
  return o;
};
const parkVisits = async () => (await S.myVisits(db, await user('park.rivera@example.com'), NOW)).filter(v => v.plan_id && v.status === 'scheduled');

beforeEach(async () => { await db?.close(); db = await freshDb(NOW); });
after(async () => { await db?.close(); });

test('matching hides chefs who are not trained for the household allergies, and explains the ranking', async () => {
  const m = await S.matches(db, await user('aisha.tom@example.com'), {}, NOW); // vegetarian, sesame allergy, Glen Park
  const names = m.results.map(r => r.chef.name);
  assert.ok(names.includes('Priya Natarajan'));
  assert.ok(!names.includes('Kenji Morita'), 'Kenji is not sesame-safe and does not cook vegetarian');
  assert.ok(!names.includes('Theo Grant'), 'pending chefs never match');
  assert.ok(m.results.every(r => r.reasons.length > 0));
  assert.ok(m.results[0].openings.length > 0);
});

test('households outside the pilot neighborhoods are waitlisted, not matched', async () => {
  const m = await S.matches(db, await user('sam@example.com'), {}, NOW);
  assert.equal(m.waitlisted, true);
  assert.equal((await db.get('SELECT COUNT(*) n FROM waitlist')).n, 1);
});

test('plan creation is all-or-nothing when any of the first four visits lacks chef availability', async () => {
  const wei = await user('chen@example.com');
  const before = (await db.get('SELECT COUNT(*) n FROM visits')).n;
  const first = nextWeekday(addDays(localToday(NOW), 2), 3);
  await db.run("UPDATE availability SET active=0 WHERE chef_id=? AND date=?", await chefId('Hana Kim'), addDays(first, 14));
  await rejects(async () => await S.startPlan(db, wei, {chef_id: await chefId('Hana Kim'), tier: 'meal_prep', grocery_mode: 'chef_shops', first_date: first, start_min: 600, request_key: 'k1'}, NOW), 409, /isn't free/);
  assert.equal((await db.get('SELECT COUNT(*) n FROM visits')).n, before);
  assert.equal((await db.get("SELECT COUNT(*) n FROM plans WHERE household_id=(SELECT id FROM households WHERE user_id=?)", wei.id)).n, 0);
});

test('trials are idempotent per request key and cannot double-book a chef', async () => {
  const wei = await user('chen@example.com');
  const date = nextWeekday(addDays(localToday(NOW), 3), 3);
  const body = {chef_id: await chefId('Marcus Bell'), tier: 'meal_prep', grocery_mode: 'chef_shops', date, start_min: 600, request_key: 'trial-1'};
  const a = await S.bookTrial(db, wei, body, NOW), b = await S.bookTrial(db, wei, body, NOW);
  assert.equal(a.id, b.id);
  await rejects(async () => await S.bookTrial(db, wei, {...body, start_min: 660, request_key: 'trial-2'}, NOW), 409, /just taken/);
  await rejects(async () => await S.bookTrial(db, wei, {...body, date: localToday(NOW), request_key: 'trial-3'}, NOW), 400, /24 hours/);
});

test('a dish containing a household allergen is blocked from the menu', async () => {
  const maya = await chefUser('Maya Okafor');
  const v = (await parkVisits())[0];
  const suya = (await db.get("SELECT id FROM dishes WHERE name='Chicken suya skewers'")).id;
  const jollof = (await db.get("SELECT id FROM dishes WHERE name='Jollof rice with roasted vegetables'")).id;
  await rejects(async () => await S.proposeMenu(db, maya, v.id, {dish_ids: [jollof, suya]}, NOW), 422, /peanuts/);
  const ok = await S.proposeMenu(db, maya, v.id, {dish_ids: [jollof]}, NOW);
  assert.equal(ok.visit.status, 'menu_proposed');
  const approved = await S.respondMenu(db, await user('park.rivera@example.com'), v.id, {approve: true}, NOW);
  assert.equal(approved.status, 'menu_approved');
});

test('backup ladder: named backup first, then a standby chef, then refund-or-keep-looking; nobody is assigned until they accept', async () => {
  const maya = await chefUser('Maya Okafor'), jordan = await user('park.rivera@example.com');
  const [v1, v2, v3] = await parkVisits();
  // 1) Named backup (Marcus) is asked first. Nothing is confirmed to the household until he accepts.
  await S.callOut(db, maya, v1.id, {reason: 'Sick'}, NOW);
  let after = await db.get('SELECT * FROM visits WHERE id=?', v1.id);
  assert.deepEqual([after.status, after.coverage, after.chef_id], ['uncovered', 'offered', null]);
  let o = await acceptFirst(v1.id);
  assert.equal(o.rung, 'named backup');
  assert.equal((await db.get('SELECT chef_id FROM visits WHERE id=?', v1.id)).chef_id, await chefId('Marcus Bell'));
  // 2) Marcus is unavailable that day; Hana holds standby.
  await db.run('UPDATE availability SET active=0 WHERE chef_id=? AND date=?', await chefId('Marcus Bell'), v2.date);
  await db.run("UPDATE availability SET kind='work' WHERE date=? AND kind='standby'", v2.date);
  await db.run("UPDATE availability SET kind='standby' WHERE chef_id=? AND date=?", await chefId('Hana Kim'), v2.date);
  await S.callOut(db, maya, v2.id, {reason: 'Car trouble'}, NOW);
  o = await acceptFirst(v2.id);
  assert.equal(o.rung, 'standby chef');
  assert.equal((await db.get('SELECT chef_id FROM visits WHERE id=?', v2.id)).chef_id, await chefId('Hana Kim'));
  // 3) Nobody is free.
  await db.run('UPDATE availability SET active=0 WHERE date=?', v3.date);
  const r = (await S.callOut(db, maya, v3.id, {reason: 'Injury'}, NOW)).result;
  assert.equal(r.covered, false);
  after = await db.get('SELECT * FROM visits WHERE id=?', v3.id);
  assert.deepEqual([after.status, after.coverage, after.chef_id], ['uncovered', 'fallback_offered', null]);
  assert.equal((await db.get("SELECT COUNT(*) n FROM issues WHERE visit_id=? AND status='open' AND priority='high'", v3.id)).n, 1);
  const refunded = await S.chooseFallback(db, jordan, v3.id, {choice: 'refund'}, NOW);
  assert.deepEqual([refunded.status, refunded.labor, refunded.fee, refunded.reliability_fee], ['cancelled', 0, 0, 0]);
  const m = await S.metrics(db, NOW);
  assert.equal(m.call_outs, 3);
  assert.equal(m.auto_covered, 2);
  assert.ok(Math.abs(m.backup_fill_rate - 2 / 3) < 1e-9);
});

test('an offer that is declined or expires moves to the next chef', async () => {
  const maya = await chefUser('Maya Okafor');
  const v = (await parkVisits())[0];
  await S.callOut(db, maya, v.id, {reason: 'Sick'}, NOW);
  const first = await db.get("SELECT o.*, c.user_id FROM cover_offers o JOIN chefs c ON c.id=o.chef_id WHERE o.visit_id=? AND o.status='offered'", v.id);
  await S.respondOffer(db, await db.get('SELECT * FROM users WHERE id=?', first.user_id), v.id, {accept: false}, NOW);
  const second = await db.get("SELECT * FROM cover_offers WHERE visit_id=? AND status='offered'", v.id);
  assert.ok(second && second.chef_id !== first.chef_id);
  assert.equal(await S.sweepOffers(db, Date.parse(second.expires_at) + 1000), 1);
  const third = await db.get("SELECT * FROM cover_offers WHERE visit_id=? AND status='offered'", v.id);
  assert.ok(third && ![first.chef_id, second.chef_id].includes(third.chef_id));
});

test('completion requires a grocery receipt when the chef shops', async () => {
  const hana = await chefUser('Hana Kim');
  const v = (await S.myVisits(db, hana, NOW)).find(x => x.status === 'menu_approved');
  await S.advanceVisit(db, hana, v.id, {}, NOW); // shopping
  await S.advanceVisit(db, hana, v.id, {}, NOW); // cooking
  await S.saveChecklist(db, hana, v.id, {items: {allergens: true, labeled: true, stored: true, kitchen: true}}, NOW);
  await rejects(async () => await S.advanceVisit(db, hana, v.id, {}, localToUtc(v.date, v.start_min) + 2 * 3600e3), 400, /receipt/);
  await S.addReceipt(db, hana, v.id, {amount: 17125, store: 'Rainbow Grocery'}, NOW);
  await rejects(async () => await S.advanceVisit(db, hana, v.id, {}, NOW), 409, /under way/);
  const done = await S.advanceVisit(db, hana, v.id, {}, localToUtc(v.date, v.start_min) + 2 * 3600e3);
  assert.equal(done.status, 'completed');
  assert.equal(done.grocery_true_up, 17125 - done.grocery_deposit);
  const rated = await S.rateVisit(db, await user('chen@example.com'), v.id, {rating: 5, share_consent: true}, NOW + 864e5);
  assert.equal(rated.rating, 5);
  assert.equal((await db.get('SELECT COUNT(*) n FROM posts WHERE visit_id=? AND verified=1', v.id)).n, v.menu.length);
});

test('an allergy-sensitive visit requires household approval, including recorded approval received offline', async () => {
  const maya = await chefUser('Maya Okafor');
  const v = (await parkVisits())[0];
  await rejects(async () => await S.advanceVisit(db, maya, v.id, {}, NOW), 409, /Propose a menu/);
  const jollof = (await db.get("SELECT id FROM dishes WHERE name='Jollof rice with roasted vegetables'")).id;
  await S.proposeMenu(db, maya, v.id, {dish_ids: [jollof]}, NOW);
  await rejects(async () => await S.advanceVisit(db, maya, v.id, {}, NOW), 409, /approved first/);
  const dayBefore = localToUtc(v.date, v.start_min) - 12 * 3600e3;
  await rejects(async () => await S.advanceVisit(db, maya, v.id, {}, dayBefore), 422, /household approved/);
  assert.equal((await S.advanceVisit(db, maya, v.id, {household_approved_offline: true}, dayBefore)).status, 'shopping');
  assert.ok(await db.get("SELECT 1 FROM events WHERE visit_id=? AND kind='menu_approval_recorded'", v.id));
});

test('access control: other households and unrelated chefs cannot open a visit; backups see a briefing without access notes', async () => {
  const v = (await parkVisits())[0];
  await rejects(async () => await S.visitDetail(db, await user('aisha.tom@example.com'), v.id, NOW), 403);
  await rejects(async () => await S.visitDetail(db, await chefUser('Kenji Morita'), v.id, NOW), 403);
  const brief = await S.visitDetail(db, await chefUser('Marcus Bell'), v.id, NOW);
  assert.equal(brief.access, 'briefing');
  assert.equal(brief.household.access_notes, '');
  assert.equal(brief.household.address, '');
  assert.ok(brief.playbook.length > 0);
  await rejects(async () => await S.callOut(db, await chefUser('Marcus Bell'), v.id, {reason: 'x'}, NOW), 403);
});

test('household cancellation follows the policy and stale versions are rejected', async () => {
  const jordan = await user('park.rivera@example.com');
  const v = (await parkVisits())[0];
  await rejects(async () => await S.cancelVisit(db, jordan, v.id, {version: v.version + 5}, NOW), 409);
  const r = await S.cancelVisit(db, jordan, v.id, {version: v.version}, NOW);
  assert.equal(r.visit.status, 'cancelled');
  assert.equal(r.charge.labor, 0);
});

test('the scheduler keeps four visits ahead and sends uncovered weeks down the ladder', async () => {
  const later = NOW + 15 * 864e5;
  await db.run("UPDATE availability SET active=0 WHERE chef_id=? AND date>?", await chefId('Maya Okafor'), addDays(localToday(NOW), 26));
  for (let d = 36; d <= 60; d++) await db.run("INSERT INTO availability(id,chef_id,date,start_min,end_min,kind) VALUES(?,?,?,?,?,'standby')", 'sb' + d, await chefId('Marcus Bell'), addDays(localToday(NOW), d), 540, 1140);
  const r = await S.runScheduler(db, later);
  assert.ok(r.created >= 2);
  const plan = await db.get("SELECT p.* FROM plans p JOIN households h ON h.id=p.household_id WHERE h.name='The Park-Rivera family'");
  assert.equal((await db.get(`SELECT COUNT(*) n FROM visits WHERE plan_id=? AND date>=? AND status!='cancelled'`, plan.id, localToday(later))).n, 4);
  const needing = (await db.get("SELECT COUNT(*) n FROM visits WHERE plan_id=? AND coverage IN ('offered','covered')", plan.id)).n;
  assert.ok(needing >= 1, 'weeks without Maya went down the backup ladder');
  assert.ok((await db.get("SELECT COUNT(*) n FROM cover_offers o JOIN visits v ON v.id=o.visit_id WHERE v.plan_id=?", plan.id)).n >= 1);
  assert.ok((await S.chefStats(db, await chefId('Maya Okafor'))).gaps >= 1, 'weeks Maya could not do count against her');
});

test('ops cannot activate a chef until vetting is complete', async () => {
  const theo = await chefId('Theo Grant');
  await rejects(async () => await S.vetChef(db, await ops(), theo, {status: 'active'}, NOW), 400, /background check/);
  await S.vetChef(db, await ops(), theo, {background_check: 'clear', tasting_passed: true, food_handler: true, status: 'active'}, NOW);
  assert.equal((await db.get('SELECT status FROM chefs WHERE id=?', theo)).status, 'active');
});

test('pausing a plan cancels visits beyond 48 hours at no charge', async () => {
  const jordan = await user('park.rivera@example.com');
  const plan = (await S.myPlans(db, jordan, NOW))[0];
  const r = await S.changePlan(db, jordan, plan.id, 'pause', NOW);
  assert.equal(r.plans[0].status, 'paused');
  assert.equal(r.cancelled.length, 4);
  assert.equal((await db.get("SELECT SUM(cancel_labor) s FROM visits WHERE plan_id=?", plan.id)).s, 0);
  await S.changePlan(db, jordan, plan.id, 'resume', NOW);
  assert.equal((await db.get(`SELECT COUNT(*) n FROM visits WHERE plan_id=? AND status='scheduled'`, plan.id)).n, 4);
});

test('a chef with no openings is never ranked above one who can be booked', async () => {
  const wei = await user('chen@example.com');
  const before = (await S.matches(db, wei, {}, NOW)).results;
  const top = before[0].chef;
  await db.run('UPDATE availability SET active=0 WHERE chef_id=?', top.id);
  const after = (await S.matches(db, wei, {}, NOW)).results;
  const firstEmpty = after.findIndex(r => !r.openings.length);
  assert.ok(firstEmpty > 0, 'a bookable chef leads');
  assert.ok(after.slice(firstEmpty).every(r => !r.openings.length), 'unbookable chefs come last');
});
