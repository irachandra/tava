import {test, beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {openDb} from '../server/db.mjs';
import {seed} from '../server/seed.mjs';
import * as S from '../server/services.mjs';
import {AppError, addDays, localToday, nextWeekday, localToUtc} from '../public/domain.mjs';

const NOW = Date.parse('2027-03-01T20:00:00Z'); // Monday noon in San Francisco
let db;
const user = email => db.get('SELECT * FROM users WHERE email=?', email);
const chefUser = name => db.get('SELECT u.* FROM users u JOIN chefs c ON c.user_id=u.id WHERE c.name=?', name);
const chefId = name => db.get('SELECT id FROM chefs WHERE name=?', name).id;
const ops = () => db.get("SELECT * FROM users WHERE role='ops'");
const rejects = (fn, status, re) => assert.throws(fn, e => e instanceof AppError && e.status === status && (!re || re.test(e.message)));
const acceptFirst = visitId => {
  const o = db.get("SELECT o.*, c.user_id FROM cover_offers o JOIN chefs c ON c.id=o.chef_id WHERE o.visit_id=? AND o.status='offered' ORDER BY o.created_at", visitId);
  if (!o) return null;
  S.respondOffer(db, db.get('SELECT * FROM users WHERE id=?', o.user_id), visitId, {accept: true}, NOW);
  return o;
};
const parkVisits = () => S.myVisits(db, user('park.rivera@example.com'), NOW).filter(v => v.plan_id && v.status === 'scheduled');

beforeEach(() => { db = openDb(':memory:'); seed(db, NOW); });

test('matching hides chefs who are not trained for the household allergies, and explains the ranking', () => {
  const m = S.matches(db, user('aisha.tom@example.com'), {}, NOW); // vegetarian, sesame allergy, Glen Park
  const names = m.results.map(r => r.chef.name);
  assert.ok(names.includes('Priya Natarajan'));
  assert.ok(!names.includes('Kenji Morita'), 'Kenji is not sesame-safe and does not cook vegetarian');
  assert.ok(!names.includes('Theo Grant'), 'pending chefs never match');
  assert.ok(m.results.every(r => r.reasons.length > 0));
  assert.ok(m.results[0].openings.length > 0);
});

test('households outside the pilot neighborhoods are waitlisted, not matched', () => {
  const m = S.matches(db, user('sam@example.com'), {}, NOW);
  assert.equal(m.waitlisted, true);
  assert.equal(db.get('SELECT COUNT(*) n FROM waitlist').n, 1);
});

test('plan creation is all-or-nothing when any of the first four visits lacks chef availability', () => {
  const wei = user('chen@example.com');
  const before = db.get('SELECT COUNT(*) n FROM visits').n;
  const first = nextWeekday(addDays(localToday(NOW), 2), 3);
  db.run("UPDATE availability SET active=0 WHERE chef_id=? AND date=?", chefId('Hana Kim'), addDays(first, 14));
  rejects(() => S.startPlan(db, wei, {chef_id: chefId('Hana Kim'), tier: 'meal_prep', grocery_mode: 'chef_shops', first_date: first, start_min: 600, request_key: 'k1'}, NOW), 409, /isn't free/);
  assert.equal(db.get('SELECT COUNT(*) n FROM visits').n, before);
  assert.equal(db.get("SELECT COUNT(*) n FROM plans WHERE household_id=(SELECT id FROM households WHERE user_id=?)", wei.id).n, 0);
});

test('trials are idempotent per request key and cannot double-book a chef', () => {
  const wei = user('chen@example.com');
  const date = nextWeekday(addDays(localToday(NOW), 3), 3);
  const body = {chef_id: chefId('Marcus Bell'), tier: 'meal_prep', grocery_mode: 'chef_shops', date, start_min: 600, request_key: 'trial-1'};
  const a = S.bookTrial(db, wei, body, NOW), b = S.bookTrial(db, wei, body, NOW);
  assert.equal(a.id, b.id);
  rejects(() => S.bookTrial(db, wei, {...body, start_min: 660, request_key: 'trial-2'}, NOW), 409, /just taken/);
  rejects(() => S.bookTrial(db, wei, {...body, date: localToday(NOW), request_key: 'trial-3'}, NOW), 400, /24 hours/);
});

test('a dish containing a household allergen is blocked from the menu', () => {
  const maya = chefUser('Maya Okafor');
  const v = parkVisits()[0];
  const suya = db.get("SELECT id FROM dishes WHERE name='Chicken suya skewers'").id;
  const jollof = db.get("SELECT id FROM dishes WHERE name='Jollof rice with roasted vegetables'").id;
  rejects(() => S.proposeMenu(db, maya, v.id, {dish_ids: [jollof, suya]}, NOW), 422, /peanuts/);
  const ok = S.proposeMenu(db, maya, v.id, {dish_ids: [jollof]}, NOW);
  assert.equal(ok.visit.status, 'menu_proposed');
  const approved = S.respondMenu(db, user('park.rivera@example.com'), v.id, {approve: true}, NOW);
  assert.equal(approved.status, 'menu_approved');
});

test('backup ladder: named backup first, then a standby chef, then refund-or-keep-looking; nobody is assigned until they accept', () => {
  const maya = chefUser('Maya Okafor'), jordan = user('park.rivera@example.com');
  const [v1, v2, v3] = parkVisits();
  // 1) Named backup (Marcus) is asked first. Nothing is confirmed to the household until he accepts.
  S.callOut(db, maya, v1.id, {reason: 'Sick'}, NOW);
  let after = db.get('SELECT * FROM visits WHERE id=?', v1.id);
  assert.deepEqual([after.status, after.coverage, after.chef_id], ['uncovered', 'offered', null]);
  let o = acceptFirst(v1.id);
  assert.equal(o.rung, 'named backup');
  assert.equal(db.get('SELECT chef_id FROM visits WHERE id=?', v1.id).chef_id, chefId('Marcus Bell'));
  // 2) Marcus is unavailable that day; Hana holds standby.
  db.run('UPDATE availability SET active=0 WHERE chef_id=? AND date=?', chefId('Marcus Bell'), v2.date);
  db.run("UPDATE availability SET kind='work' WHERE date=? AND kind='standby'", v2.date);
  db.run("UPDATE availability SET kind='standby' WHERE chef_id=? AND date=?", chefId('Hana Kim'), v2.date);
  S.callOut(db, maya, v2.id, {reason: 'Car trouble'}, NOW);
  o = acceptFirst(v2.id);
  assert.equal(o.rung, 'standby chef');
  assert.equal(db.get('SELECT chef_id FROM visits WHERE id=?', v2.id).chef_id, chefId('Hana Kim'));
  // 3) Nobody is free.
  db.run('UPDATE availability SET active=0 WHERE date=?', v3.date);
  const r = S.callOut(db, maya, v3.id, {reason: 'Injury'}, NOW).result;
  assert.equal(r.covered, false);
  after = db.get('SELECT * FROM visits WHERE id=?', v3.id);
  assert.deepEqual([after.status, after.coverage, after.chef_id], ['uncovered', 'fallback_offered', null]);
  assert.equal(db.get("SELECT COUNT(*) n FROM issues WHERE visit_id=? AND status='open' AND priority='high'", v3.id).n, 1);
  const refunded = S.chooseFallback(db, jordan, v3.id, {choice: 'refund'}, NOW);
  assert.deepEqual([refunded.status, refunded.labor, refunded.fee, refunded.reliability_fee], ['cancelled', 0, 0, 0]);
  const m = S.metrics(db, NOW);
  assert.equal(m.call_outs, 3);
  assert.equal(m.auto_covered, 2);
  assert.ok(Math.abs(m.backup_fill_rate - 2 / 3) < 1e-9);
});

test('an offer that is declined or expires moves to the next chef', () => {
  const maya = chefUser('Maya Okafor');
  const v = parkVisits()[0];
  S.callOut(db, maya, v.id, {reason: 'Sick'}, NOW);
  const first = db.get("SELECT o.*, c.user_id FROM cover_offers o JOIN chefs c ON c.id=o.chef_id WHERE o.visit_id=? AND o.status='offered'", v.id);
  S.respondOffer(db, db.get('SELECT * FROM users WHERE id=?', first.user_id), v.id, {accept: false}, NOW);
  const second = db.get("SELECT * FROM cover_offers WHERE visit_id=? AND status='offered'", v.id);
  assert.ok(second && second.chef_id !== first.chef_id);
  assert.equal(S.sweepOffers(db, Date.parse(second.expires_at) + 1000), 1);
  const third = db.get("SELECT * FROM cover_offers WHERE visit_id=? AND status='offered'", v.id);
  assert.ok(third && ![first.chef_id, second.chef_id].includes(third.chef_id));
});

test('completion requires a grocery receipt when the chef shops', () => {
  const hana = chefUser('Hana Kim');
  const v = S.myVisits(db, hana, NOW).find(x => x.status === 'menu_approved');
  S.advanceVisit(db, hana, v.id, {}, NOW); // shopping
  S.advanceVisit(db, hana, v.id, {}, NOW); // cooking
  S.saveChecklist(db, hana, v.id, {items: {allergens: true, labeled: true, stored: true, kitchen: true}}, NOW);
  rejects(() => S.advanceVisit(db, hana, v.id, {}, localToUtc(v.date, v.start_min) + 2 * 3600e3), 400, /receipt/);
  S.addReceipt(db, hana, v.id, {amount: 17125, store: 'Rainbow Grocery'}, NOW);
  rejects(() => S.advanceVisit(db, hana, v.id, {}, NOW), 409, /under way/);
  const done = S.advanceVisit(db, hana, v.id, {}, localToUtc(v.date, v.start_min) + 2 * 3600e3);
  assert.equal(done.status, 'completed');
  assert.equal(done.grocery_true_up, 17125 - done.grocery_deposit);
  const rated = S.rateVisit(db, user('chen@example.com'), v.id, {rating: 5, share_consent: true}, NOW + 864e5);
  assert.equal(rated.rating, 5);
  assert.equal(db.get('SELECT COUNT(*) n FROM posts WHERE visit_id=? AND verified=1', v.id).n, v.menu.length);
});

test('a chef cannot start shopping days early, and only inside 24h can they cook without an approved menu', () => {
  const maya = chefUser('Maya Okafor');
  const v = parkVisits()[0];
  rejects(() => S.advanceVisit(db, maya, v.id, {}, NOW), 409, /Propose a menu/);
  const jollof = db.get("SELECT id FROM dishes WHERE name='Jollof rice with roasted vegetables'").id;
  S.proposeMenu(db, maya, v.id, {dish_ids: [jollof]}, NOW);
  rejects(() => S.advanceVisit(db, maya, v.id, {}, NOW), 409, /approved first/);
  const dayBefore = localToUtc(v.date, v.start_min) - 12 * 3600e3; // no reply 12h out: the proposed, checked menu may go ahead
  assert.equal(S.advanceVisit(db, maya, v.id, {}, dayBefore).status, 'shopping');
});

test('access control: other households and unrelated chefs cannot open a visit; backups see a briefing without access notes', () => {
  const v = parkVisits()[0];
  rejects(() => S.visitDetail(db, user('aisha.tom@example.com'), v.id, NOW), 403);
  rejects(() => S.visitDetail(db, chefUser('Kenji Morita'), v.id, NOW), 403);
  const brief = S.visitDetail(db, chefUser('Marcus Bell'), v.id, NOW);
  assert.equal(brief.access, 'briefing');
  assert.equal(brief.household.access_notes, '');
  assert.equal(brief.household.address, '');
  assert.ok(brief.playbook.length > 0);
  rejects(() => S.callOut(db, chefUser('Marcus Bell'), v.id, {reason: 'x'}, NOW), 403);
});

test('household cancellation follows the policy and stale versions are rejected', () => {
  const jordan = user('park.rivera@example.com');
  const v = parkVisits()[0];
  rejects(() => S.cancelVisit(db, jordan, v.id, {version: v.version + 5}, NOW), 409);
  const r = S.cancelVisit(db, jordan, v.id, {version: v.version}, NOW);
  assert.equal(r.visit.status, 'cancelled');
  assert.equal(r.charge.labor, 0);
});

test('the scheduler keeps four visits ahead and sends uncovered weeks down the ladder', () => {
  const later = NOW + 15 * 864e5;
  db.run("UPDATE availability SET active=0 WHERE chef_id=? AND date>?", chefId('Maya Okafor'), addDays(localToday(NOW), 26));
  for (let d = 36; d <= 60; d++) db.run("INSERT INTO availability(id,chef_id,date,start_min,end_min,kind) VALUES(?,?,?,?,?,'standby')", 'sb' + d, chefId('Marcus Bell'), addDays(localToday(NOW), d), 540, 1140);
  const r = S.runScheduler(db, later);
  assert.ok(r.created >= 2);
  const plan = db.get("SELECT p.* FROM plans p JOIN households h ON h.id=p.household_id WHERE h.name='The Park-Rivera family'");
  assert.equal(db.get(`SELECT COUNT(*) n FROM visits WHERE plan_id=? AND date>=? AND status!='cancelled'`, plan.id, localToday(later)).n, 4);
  const needing = db.get("SELECT COUNT(*) n FROM visits WHERE plan_id=? AND coverage IN ('offered','covered')", plan.id).n;
  assert.ok(needing >= 1, 'weeks without Maya went down the backup ladder');
  assert.ok(db.get("SELECT COUNT(*) n FROM cover_offers o JOIN visits v ON v.id=o.visit_id WHERE v.plan_id=?", plan.id).n >= 1);
  assert.ok(S.chefStats(db, chefId('Maya Okafor')).gaps >= 1, 'weeks Maya could not do count against her');
});

test('ops cannot activate a chef until vetting is complete', () => {
  const theo = chefId('Theo Grant');
  rejects(() => S.vetChef(db, ops(), theo, {status: 'active'}, NOW), 400, /background check/);
  S.vetChef(db, ops(), theo, {background_check: 'clear', tasting_passed: true, food_handler: true, status: 'active'}, NOW);
  assert.equal(db.get('SELECT status FROM chefs WHERE id=?', theo).status, 'active');
});

test('pausing a plan cancels visits beyond 48 hours at no charge', () => {
  const jordan = user('park.rivera@example.com');
  const plan = S.myPlans(db, jordan, NOW)[0];
  const r = S.changePlan(db, jordan, plan.id, 'pause', NOW);
  assert.equal(r.plans[0].status, 'paused');
  assert.equal(r.cancelled.length, 4);
  assert.equal(db.get("SELECT SUM(cancel_labor) s FROM visits WHERE plan_id=?", plan.id).s, 0);
  S.changePlan(db, jordan, plan.id, 'resume', NOW);
  assert.equal(db.get(`SELECT COUNT(*) n FROM visits WHERE plan_id=? AND status='scheduled'`, plan.id).n, 4);
});
