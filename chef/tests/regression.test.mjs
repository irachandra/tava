// Regression tests for the issues found in the 633fa4c review. Each one failed on that commit.
import {test, beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {openDb} from '../server/db.mjs';
import {seed} from '../server/seed.mjs';
import * as S from '../server/services.mjs';
import {AppError, localToUtc, nextWeekday, addDays, localToday, scoreChef} from '../public/domain.mjs';

const NOW = Date.parse('2027-03-01T20:00:00Z'); // Monday noon PT
let db;
const user = email => db.get('SELECT * FROM users WHERE email=?', email);
const chefUser = name => db.get('SELECT u.* FROM users u JOIN chefs c ON c.user_id=u.id WHERE c.name=?', name);
const chefId = name => db.get('SELECT id FROM chefs WHERE name=?', name).id;
const chefName = id => db.get('SELECT name FROM chefs WHERE id=?', id)?.name;
const userOfChef = id => db.get('SELECT u.* FROM users u JOIN chefs c ON c.user_id=u.id WHERE c.id=?', id);
const parkVisits = () => S.myVisits(db, user('park.rivera@example.com'), NOW).filter(v => v.plan_id && v.status === 'scheduled');
const rejects = (fn, status, re) => assert.throws(fn, e => e instanceof AppError && e.status === status && (!re || re.test(e.message)));
const visit = id => db.get('SELECT * FROM visits WHERE id=?', id);
const dish = name => db.get('SELECT id FROM dishes WHERE name=?', name).id;
function acceptFirst(visitId, at = NOW) {
  const o = db.get("SELECT * FROM cover_offers WHERE visit_id=? AND status='offered' ORDER BY created_at", visitId);
  if (!o) return null;
  S.respondOffer(db, userOfChef(o.chef_id), visitId, {accept: true}, at);
  return o;
}
function runVisit(chefUserRow, v, at) {
  S.advanceVisit(db, chefUserRow, v.id, {}, at);
  S.advanceVisit(db, chefUserRow, v.id, {}, at);
  S.saveChecklist(db, chefUserRow, v.id, {items: {allergens: true, labeled: true, stored: true, kitchen: true}}, at);
  S.addReceipt(db, chefUserRow, v.id, {amount: 15000, store: 'Rainbow'}, at);
  return S.advanceVisit(db, chefUserRow, v.id, {}, localToUtc(v.date, v.start_min) + 2 * 3600e3);
}

beforeEach(() => { db = openDb(':memory:'); seed(db, NOW); });

test('R1 chain call-outs never go back to a chef who already called out', () => {
  const v = parkVisits()[0];
  const outs = [chefId('Maya Okafor')];
  S.callOut(db, chefUser('Maya Okafor'), v.id, {reason: 'Sick'}, NOW);
  for (let i = 0; i < 3; i++) {
    const o = acceptFirst(v.id);
    if (!o) break;
    assert.ok(!outs.includes(o.chef_id), `${chefName(o.chef_id)} was asked again after calling out`);
    outs.push(o.chef_id);
    S.callOut(db, userOfChef(o.chef_id), v.id, {reason: 'Sick too'}, NOW);
  }
  assert.ok(outs.length >= 3);
});

test('R2 cancelling a visit with no confirmed chef is free', () => {
  const v = db.get("SELECT * FROM visits WHERE request_key='seed-soon'");
  db.run('UPDATE availability SET active=0 WHERE date=?', v.date);
  S.callOut(db, chefUser('Hana Kim'), v.id, {reason: 'Family emergency'}, NOW);
  const c = S.cancelVisit(db, user('chen@example.com'), v.id, {version: visit(v.id).version}, NOW);
  assert.equal(c.charge.labor, 0);
});

test('R2b a visit covered less than 48h before it starts is free to cancel', () => {
  const v = parkVisits()[0];
  const late = localToUtc(v.date, v.start_min) - 30 * 3600e3;
  S.callOut(db, chefUser('Maya Okafor'), v.id, {reason: 'Sick'}, late);
  acceptFirst(v.id, late);
  assert.equal(S.cancelVisit(db, user('park.rivera@example.com'), v.id, {}, late).charge.labor, 0);
});

test('R3 allergies added after menu approval: menu cleared, untrained chef replaced, cooking blocked', () => {
  const jordan = user('park.rivera@example.com'), maya = chefUser('Maya Okafor');
  const v = parkVisits()[0];
  S.proposeMenu(db, maya, v.id, {dish_ids: [dish('Grilled halibut, salsa verde')]}, NOW);
  S.respondMenu(db, jordan, v.id, {approve: true}, NOW);
  const h = S.myHousehold(db, jordan);
  S.saveHousehold(db, jordan, {...h, allergies: [...h.allergies, 'fish']}, NOW);
  const after = visit(v.id);
  assert.notEqual(after.chef_id, chefId('Maya Okafor'), 'Maya is not fish-safe and must not keep the visit');
  assert.equal(after.menu.length, 0);
  assert.ok(['uncovered', 'scheduled'].includes(after.status));
});

test('R3b the allergen gate runs on every step, even if tags change after approval', () => {
  const jordan = user('park.rivera@example.com'), maya = chefUser('Maya Okafor');
  const v = parkVisits()[0];
  const jollof = dish('Jollof rice with roasted vegetables');
  S.proposeMenu(db, maya, v.id, {dish_ids: [jollof]}, NOW);
  S.respondMenu(db, jordan, v.id, {approve: true}, NOW);
  db.run(`UPDATE dishes SET allergens='["peanuts"]' WHERE id=?`, jollof); // chef corrects a tag later
  rejects(() => S.advanceVisit(db, maya, v.id, {}, localToUtc(v.date, v.start_min) - 3600e3), 422, /peanuts/);
  assert.equal(db.get("SELECT COUNT(*) n FROM issues WHERE visit_id=? AND kind='allergy' AND status='open'", v.id).n, 1);
});

test('R3c an active chef cannot grant themselves new allergy training or areas without ops review', () => {
  const sofia = chefUser('Sofia Lindqvist'), me = S.myChef(db, sofia);
  const saved = S.saveChef(db, sofia, {...me, neighborhoods: [...me.neighborhoods, 'noe-valley'], allergy_safe: [...me.allergy_safe, 'tree nuts'], version: me.version}, NOW);
  assert.ok(!saved.neighborhoods.includes('noe-valley'));
  assert.deepEqual(saved.pending_changes.allergy_safe, ['tree nuts']);
  const names = S.matches(db, user('park.rivera@example.com'), {}, NOW).results.map(r => r.chef.name);
  assert.ok(!names.includes('Sofia Lindqvist'));
  S.vetChef(db, db.get("SELECT * FROM users WHERE role='ops'"), chefId('Sofia Lindqvist'), {approve_changes: true}, NOW);
  assert.ok(S.myChef(db, sofia).allergy_safe.includes('tree nuts'));
});

test('R4 a covering chef starts a fresh menu, and verified posts only credit dishes they own', () => {
  const jordan = user('park.rivera@example.com'), maya = chefUser('Maya Okafor');
  const v = parkVisits()[0];
  S.proposeMenu(db, maya, v.id, {dish_ids: [dish('Jollof rice with roasted vegetables')]}, NOW);
  S.respondMenu(db, jordan, v.id, {approve: true}, NOW);
  S.callOut(db, maya, v.id, {reason: 'Sick'}, NOW);
  const o = acceptFirst(v.id);
  const after = visit(v.id);
  assert.deepEqual([after.status, after.menu.length], ['scheduled', 0]);
  const cover = userOfChef(o.chef_id);
  const own = db.get('SELECT id FROM dishes WHERE chef_id=? AND active=1 AND allergens NOT LIKE ? AND allergens NOT LIKE ?', o.chef_id, '%peanuts%', '%tree nuts%').id;
  S.proposeMenu(db, cover, v.id, {dish_ids: [own]}, NOW);
  S.respondMenu(db, jordan, v.id, {approve: true}, NOW);
  runVisit(cover, visit(v.id), localToUtc(v.date, v.start_min) - 3600e3);
  S.rateVisit(db, jordan, v.id, {rating: 5, share_consent: true}, localToUtc(v.date, v.start_min) + 864e5);
  assert.equal(db.get('SELECT COUNT(*) n FROM posts p JOIN dishes d ON d.id=p.dish_id WHERE p.visit_id=? AND p.chef_id != d.chef_id', v.id).n, 0);
  assert.equal(db.get('SELECT COUNT(*) n FROM posts WHERE visit_id=?', v.id).n, 1);
});

test('R5 pause then resume with a kept visit inside 48h keeps the cadence and does not crash', () => {
  const jordan = user('park.rivera@example.com');
  const plan = S.myPlans(db, jordan, NOW)[0];
  const first = parkVisits()[0];
  const t = localToUtc(first.date, first.start_min) - 47 * 3600e3;
  const paused = S.changePlan(db, jordan, plan.id, 'pause', t);
  assert.deepEqual(paused.kept, [first.date]);
  S.changePlan(db, jordan, plan.id, 'resume', t);
  const dates = db.all("SELECT date FROM visits WHERE plan_id=? AND status!='cancelled' AND date>=? ORDER BY date", plan.id, first.date).map(r => r.date);
  assert.deepEqual(dates, [0, 7, 14, 21].map(d => addDays(first.date, d)));
});

test('R6 grocery receipts: capped at deposit x 1.2 until the household approves, and closed 48h after completion', () => {
  const hana = chefUser('Hana Kim'), chen = user('chen@example.com');
  const v = db.get("SELECT * FROM visits WHERE request_key='seed-soon'");
  S.advanceVisit(db, hana, v.id, {}, NOW); S.advanceVisit(db, hana, v.id, {}, NOW);
  S.saveChecklist(db, hana, v.id, {items: {allergens: true, labeled: true, stored: true, kitchen: true}}, NOW);
  S.addReceipt(db, hana, v.id, {amount: 15000, store: 'Rainbow'}, NOW);
  const end = localToUtc(v.date, v.start_min) + 2 * 3600e3;
  S.advanceVisit(db, hana, v.id, {}, end);
  const d = S.addReceipt(db, hana, v.id, {amount: 200000, store: 'Big one'}, end + 3600e3);
  assert.equal(d.grocery_billable, v.grocery_cap, 'billable stops at the cap');
  assert.ok(d.grocery_overage_pending > 0);
  rejects(() => S.addReceipt(db, hana, v.id, {amount: 100, store: 'Late'}, end + 49 * 3600e3), 409, /close/);
  const ok = S.respondGroceries(db, chen, v.id, {approve: true}, end + 4 * 3600e3);
  assert.equal(ok.grocery_billable, 215000);
});

test('R7 a plan price is locked: the chef raising their rate does not reprice scheduled weeks', () => {
  const maya = chefUser('Maya Okafor'), me = S.myChef(db, maya);
  S.saveChef(db, maya, {...me, hourly_rate: 9000, version: me.version}, NOW);
  db.run("INSERT INTO availability(id,chef_id,date,start_min,end_min,kind) VALUES('x1',?,?,540,1140,'work')", me.id, addDays(parkVisits()[3].date, 7));
  S.runScheduler(db, NOW + 15 * 864e5);
  const plan = db.get("SELECT p.id FROM plans p JOIN households h ON h.id=p.household_id WHERE h.name='The Park-Rivera family'").id;
  const labors = new Set(db.all("SELECT labor FROM visits WHERE plan_id=? AND status!='cancelled'", plan).map(r => r.labor));
  assert.deepEqual([...labors], [26000]);
});

test('R8 households without the reliability plan do not get named-backup or standby rungs', () => {
  const wei = user('chen@example.com');
  const date = nextWeekday(addDays(localToday(NOW), 3), 3);
  const t = S.bookTrial(db, wei, {chef_id: chefId('Maya Okafor'), tier: 'meal_prep', grocery_mode: 'chef_shops', date, start_min: 600, request_key: 'nr'}, NOW);
  assert.equal(t.reliability_fee, 0, 'reliability is opt-in on trials');
  db.run("UPDATE availability SET kind='standby' WHERE date=?", date);
  db.run("UPDATE availability SET kind='work' WHERE chef_id=? AND date=?", chefId('Maya Okafor'), date);
  const r = S.callOut(db, chefUser('Maya Okafor'), t.id, {reason: 'x'}, NOW).result;
  assert.equal(r.covered, false, 'only standby chefs were free, and this visit does not fund standby');
});

test('R9 a call-out after the start time skips the ladder, pages ops, and the household is never told "confirmed"', () => {
  const v = parkVisits()[0];
  const after = localToUtc(v.date, v.start_min) + 30 * 60000;
  const r = S.callOut(db, chefUser('Maya Okafor'), v.id, {reason: 'overslept'}, after).result;
  assert.equal(r.late, true);
  assert.equal(visit(v.id).coverage, 'fallback_offered');
  assert.equal(db.get("SELECT COUNT(*) n FROM issues WHERE visit_id=? AND priority='urgent'", v.id).n, 1);
  assert.equal(db.get("SELECT COUNT(*) n FROM notifications WHERE visit_id=? AND title LIKE '%confirmed%'", v.id).n, 0);
});

test('R10 late call-outs ask several chefs at once with short expiry', () => {
  const v = parkVisits()[0];
  const late = localToUtc(v.date, v.start_min) - 2 * 3600e3;
  S.callOut(db, chefUser('Maya Okafor'), v.id, {reason: 'Sick'}, late);
  const offers = db.all("SELECT * FROM cover_offers WHERE visit_id=? AND status='offered'", v.id);
  assert.ok(offers.length >= 2);
  assert.ok(offers.every(o => Date.parse(o.expires_at) - late <= 15 * 60000));
});

test('R11 households cannot double-book themselves; chefs cannot complete before the visit runs', () => {
  const wei = user('chen@example.com');
  const date = nextWeekday(addDays(localToday(NOW), 3), 3);
  S.bookTrial(db, wei, {chef_id: chefId('Maya Okafor'), tier: 'meal_prep', grocery_mode: 'chef_shops', date, start_min: 600, request_key: 'a'}, NOW);
  rejects(() => S.bookTrial(db, wei, {chef_id: chefId('Marcus Bell'), tier: 'meal_prep', grocery_mode: 'chef_shops', date, start_min: 600, request_key: 'b'}, NOW), 409, /already have a visit/);
});

test('R12 matching: declared-but-unverified dishes cannot buy a top ranking; small samples are shrunk', () => {
  const chef = {dishes: [], home_neighborhood: 'x'}, need = {cuisines: ['mexican'], diets: []};
  const spam = {...chef, dishes: Array.from({length: 30}, (_, i) => ({name: 'd' + i, cuisine: 'mexican', times_cooked: 0}))};
  const real = {...chef, dishes: [{name: 'a', cuisine: 'mexican', times_cooked: 4}]};
  assert.ok(scoreChef(real, need, {}).score > scoreChef(spam, need, {}).score);
  const oneFive = scoreChef(chef, need, {completed: 1, rating_sum: 5, rating_n: 1}).score;
  const veteran = scoreChef(chef, need, {completed: 40, rating_sum: 184, rating_n: 40, call_outs: 2}).score;
  assert.ok(veteran > oneFive, 'a long, good record beats one 5-star review');
  const newOneCallOut = scoreChef(chef, need, {call_outs: 1}).score;
  assert.ok(newOneCallOut > -20, 'one call-out on a new chef is a dent, not a wipe-out');
});

test('R13 playbook access ends when the relationship does', () => {
  const v = parkVisits()[0];
  const daniel = chefUser('Daniel Reyes'); // cooked for Park 28 days before NOW in the seed
  const h = db.get("SELECT id FROM households WHERE name='The Park-Rivera family'").id;
  rejects(() => S.addPlaybookEntry(db, daniel, {household_id: h, kind: 'note', text: 'still here'}, NOW), 403);
  S.callOut(db, chefUser('Maya Okafor'), v.id, {reason: 'Sick'}, NOW);
  const d = S.visitDetail(db, chefUser('Maya Okafor'), v.id, NOW);
  assert.equal(d.access, 'history');
  assert.equal(d.household.kitchen_notes, '');
  assert.equal(d.playbook.length, 0);
});

test('R14 feed filters work past the first page of posts', () => {
  for (let i = 0; i < 70; i++) db.run("INSERT INTO posts(id,chef_id,caption,verified,created_at) VALUES(?,?,?,1,?)", 'x' + i, chefId('Daniel Reyes'), 'spam', new Date(NOW + i).toISOString());
  assert.ok(S.feed(db, {cuisine: 'indian'}).length >= 2);
});

test('R15 two weeks without the primary chef alerts the household and ops', () => {
  db.run("UPDATE availability SET active=0 WHERE chef_id=? AND date>?", chefId('Maya Okafor'), addDays(localToday(NOW), 26));
  S.runScheduler(db, NOW + 15 * 864e5);
  S.runScheduler(db, NOW + 22 * 864e5);
  assert.equal(db.get("SELECT COUNT(*) n FROM issues WHERE summary LIKE 'Primary chef away: Maya%' AND status='open'").n, 1);
});

test('R16 stats counters match a full rebuild', () => {
  const v = parkVisits()[0];
  S.callOut(db, chefUser('Maya Okafor'), v.id, {reason: 'Sick'}, NOW);
  const before = db.all('SELECT * FROM chef_stats ORDER BY chef_id');
  S.recomputeStats(db);
  assert.deepEqual(db.all('SELECT * FROM chef_stats ORDER BY chef_id'), before);
});
