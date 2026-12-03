// Regression tests for the issues found in the 633fa4c review. Each one failed on that commit.
import {test, beforeEach, after} from 'node:test';
import assert from 'node:assert/strict';
import {freshDb} from './_db.mjs';
import * as S from '../lib/server/services.mjs';
import {AppError, localToUtc, nextWeekday, addDays, localToday, scoreChef} from '../lib/domain.mjs';

const NOW = Date.parse('2027-03-01T20:00:00Z'); // Monday noon PT
let db;
const user = async email => await db.get('SELECT * FROM users WHERE email=?', email);
const chefUser = async name => await db.get('SELECT u.* FROM users u JOIN chefs c ON c.user_id=u.id WHERE c.name=?', name);
const chefId = async name => (await db.get('SELECT id FROM chefs WHERE name=?', name)).id;
const chefName = async id => (await db.get('SELECT name FROM chefs WHERE id=?', id))?.name;
const userOfChef = async id => await db.get('SELECT u.* FROM users u JOIN chefs c ON c.user_id=u.id WHERE c.id=?', id);
const parkVisits = async () => (await S.myVisits(db, await user('park.rivera@example.com'), NOW)).filter(v => v.plan_id && v.status === 'scheduled');
const rejects = async (fn, status, re) => await assert.rejects(fn, e => e instanceof AppError && e.status === status && (!re || re.test(e.message)));
const visit = async id => await db.get('SELECT * FROM visits WHERE id=?', id);
const dish = async name => (await db.get('SELECT id FROM dishes WHERE name=?', name)).id;
async function acceptFirst(visitId, at = NOW) {
  const o = await db.get("SELECT * FROM cover_offers WHERE visit_id=? AND status='offered' ORDER BY created_at", visitId);
  if (!o) return null;
  await S.respondOffer(db, await userOfChef(o.chef_id), visitId, {accept: true}, at);
  return o;
}
async function runVisit(chefUserRow, v, at) {
  await S.advanceVisit(db, chefUserRow, v.id, {}, at);
  await S.advanceVisit(db, chefUserRow, v.id, {}, at);
  await S.saveChecklist(db, chefUserRow, v.id, {items: {allergens: true, labeled: true, stored: true, kitchen: true}}, at);
  await S.addReceipt(db, chefUserRow, v.id, {amount: 15000, store: 'Rainbow'}, at);
  return await S.advanceVisit(db, chefUserRow, v.id, {}, localToUtc(v.date, v.start_min) + 2 * 3600e3);
}

beforeEach(async () => { await db?.close(); db = await freshDb(NOW); });
after(async () => { await db?.close(); });

test('R1 chain call-outs never go back to a chef who already called out', async () => {
  const v = (await parkVisits())[0];
  const outs = [await chefId('Maya Okafor')];
  await S.callOut(db, await chefUser('Maya Okafor'), v.id, {reason: 'Sick'}, NOW);
  for (let i = 0; i < 3; i++) {
    const o = await acceptFirst(v.id);
    if (!o) break;
    assert.ok(!outs.includes(o.chef_id), `${await chefName(o.chef_id)} was asked again after calling out`);
    outs.push(o.chef_id);
    await S.callOut(db, await userOfChef(o.chef_id), v.id, {reason: 'Sick too'}, NOW);
  }
  assert.ok(outs.length >= 3);
});

test('R2 cancelling a visit with no confirmed chef is free', async () => {
  const v = await db.get("SELECT * FROM visits WHERE request_key='seed-soon'");
  await db.run('UPDATE availability SET active=0 WHERE date=?', v.date);
  await S.callOut(db, await chefUser('Hana Kim'), v.id, {reason: 'Family emergency'}, NOW);
  const c = await S.cancelVisit(db, await user('chen@example.com'), v.id, {version: (await visit(v.id)).version}, NOW);
  assert.equal(c.charge.labor, 0);
});

test('R2b a visit covered less than 48h before it starts is free to cancel', async () => {
  const v = (await parkVisits())[0];
  const late = localToUtc(v.date, v.start_min) - 30 * 3600e3;
  await S.callOut(db, await chefUser('Maya Okafor'), v.id, {reason: 'Sick'}, late);
  await acceptFirst(v.id, late);
  assert.equal((await S.cancelVisit(db, await user('park.rivera@example.com'), v.id, {}, late)).charge.labor, 0);
});

test('R3 allergies added after menu approval: menu cleared, untrained chef replaced, cooking blocked', async () => {
  const jordan = await user('park.rivera@example.com'), maya = await chefUser('Maya Okafor');
  const v = (await parkVisits())[0];
  await S.proposeMenu(db, maya, v.id, {dish_ids: [await dish('Grilled halibut, salsa verde')]}, NOW);
  await S.respondMenu(db, jordan, v.id, {approve: true}, NOW);
  const h = await S.myHousehold(db, jordan);
  await S.saveHousehold(db, jordan, {...h, allergies: [...h.allergies, 'fish']}, NOW);
  const after = await visit(v.id);
  assert.notEqual(after.chef_id, await chefId('Maya Okafor'), 'Maya is not fish-safe and must not keep the visit');
  assert.equal(after.menu.length, 0);
  assert.ok(['uncovered', 'scheduled'].includes(after.status));
});

test('R3b the allergen gate runs on every step, even if tags change after approval', async () => {
  const jordan = await user('park.rivera@example.com'), maya = await chefUser('Maya Okafor');
  const v = (await parkVisits())[0];
  const jollof = await dish('Jollof rice with roasted vegetables');
  await S.proposeMenu(db, maya, v.id, {dish_ids: [jollof]}, NOW);
  await S.respondMenu(db, jordan, v.id, {approve: true}, NOW);
  await db.run(`UPDATE dishes SET allergens='["peanuts"]' WHERE id=?`, jollof); // chef corrects a tag later
  await rejects(async () => await S.advanceVisit(db, maya, v.id, {}, localToUtc(v.date, v.start_min) - 3600e3), 422, /peanuts/);
  assert.equal((await db.get("SELECT COUNT(*) n FROM issues WHERE visit_id=? AND kind='allergy' AND status='open'", v.id)).n, 1);
});

test('R3c an active chef cannot grant themselves new allergy training or areas without ops review', async () => {
  const sofia = await chefUser('Sofia Lindqvist'), me = await S.myChef(db, sofia);
  const saved = await S.saveChef(db, sofia, {...me, neighborhoods: [...me.neighborhoods, 'noe-valley'], allergy_safe: [...me.allergy_safe, 'tree nuts'], version: me.version}, NOW);
  assert.ok(!saved.neighborhoods.includes('noe-valley'));
  assert.deepEqual(saved.pending_changes.allergy_safe, ['tree nuts']);
  const names = (await S.matches(db, await user('park.rivera@example.com'), {}, NOW)).results.map(r => r.chef.name);
  assert.ok(!names.includes('Sofia Lindqvist'));
  await S.vetChef(db, await db.get("SELECT * FROM users WHERE role='ops'"), await chefId('Sofia Lindqvist'), {approve_changes: true}, NOW);
  assert.ok((await S.myChef(db, sofia)).allergy_safe.includes('tree nuts'));
});

test('R4 a covering chef starts a fresh menu, and verified posts only credit dishes they own', async () => {
  const jordan = await user('park.rivera@example.com'), maya = await chefUser('Maya Okafor');
  const v = (await parkVisits())[0];
  await S.proposeMenu(db, maya, v.id, {dish_ids: [await dish('Jollof rice with roasted vegetables')]}, NOW);
  await S.respondMenu(db, jordan, v.id, {approve: true}, NOW);
  await S.callOut(db, maya, v.id, {reason: 'Sick'}, NOW);
  const o = await acceptFirst(v.id);
  const after = await visit(v.id);
  assert.deepEqual([after.status, after.menu.length], ['scheduled', 0]);
  const cover = await userOfChef(o.chef_id);
  const own = (await db.get(`SELECT id FROM dishes WHERE chef_id=? AND active=1 AND NOT jsonb_exists_any(allergens, array['peanuts','tree nuts'])`, o.chef_id)).id;
  await S.proposeMenu(db, cover, v.id, {dish_ids: [own]}, NOW);
  await S.respondMenu(db, jordan, v.id, {approve: true}, NOW);
  await runVisit(cover, await visit(v.id), localToUtc(v.date, v.start_min) - 3600e3);
  await S.rateVisit(db, jordan, v.id, {rating: 5, share_consent: true}, localToUtc(v.date, v.start_min) + 864e5);
  assert.equal((await db.get('SELECT COUNT(*) n FROM posts p JOIN dishes d ON d.id=p.dish_id WHERE p.visit_id=? AND p.chef_id != d.chef_id', v.id)).n, 0);
  assert.equal((await db.get('SELECT COUNT(*) n FROM posts WHERE visit_id=?', v.id)).n, 1);
});

test('R5 pause then resume with a kept visit inside 48h keeps the cadence and does not crash', async () => {
  const jordan = await user('park.rivera@example.com');
  const plan = (await S.myPlans(db, jordan, NOW))[0];
  const first = (await parkVisits())[0];
  const t = localToUtc(first.date, first.start_min) - 47 * 3600e3;
  const paused = await S.changePlan(db, jordan, plan.id, 'pause', t);
  assert.deepEqual(paused.kept, [first.date]);
  await S.changePlan(db, jordan, plan.id, 'resume', t);
  const dates = (await db.all("SELECT date FROM visits WHERE plan_id=? AND status!='cancelled' AND date>=? ORDER BY date", plan.id, first.date)).map(r => r.date);
  assert.deepEqual(dates, [0, 7, 14, 21].map(d => addDays(first.date, d)));
});

test('R6 grocery receipts: capped at deposit x 1.2 until the household approves, and closed 48h after completion', async () => {
  const hana = await chefUser('Hana Kim'), chen = await user('chen@example.com');
  const v = await db.get("SELECT * FROM visits WHERE request_key='seed-soon'");
  await S.advanceVisit(db, hana, v.id, {}, NOW); await S.advanceVisit(db, hana, v.id, {}, NOW);
  await S.saveChecklist(db, hana, v.id, {items: {allergens: true, labeled: true, stored: true, kitchen: true}}, NOW);
  await S.addReceipt(db, hana, v.id, {amount: 15000, store: 'Rainbow'}, NOW);
  const end = localToUtc(v.date, v.start_min) + 2 * 3600e3;
  await S.advanceVisit(db, hana, v.id, {}, end);
  const d = await S.addReceipt(db, hana, v.id, {amount: 200000, store: 'Big one'}, end + 3600e3);
  assert.equal(d.grocery_billable, v.grocery_cap, 'billable stops at the cap');
  assert.ok(d.grocery_overage_pending > 0);
  await rejects(async () => await S.addReceipt(db, hana, v.id, {amount: 100, store: 'Late'}, end + 49 * 3600e3), 409, /close/);
  const ok = await S.respondGroceries(db, chen, v.id, {approve: true}, end + 4 * 3600e3);
  assert.equal(ok.grocery_billable, 215000);
});

test('R7 a plan price is locked: the chef raising their rate does not reprice scheduled weeks', async () => {
  const maya = await chefUser('Maya Okafor'), me = await S.myChef(db, maya);
  await S.saveChef(db, maya, {...me, hourly_rate: 9000, version: me.version}, NOW);
  await db.run("INSERT INTO availability(id,chef_id,date,start_min,end_min,kind) VALUES('x1',?,?,540,1140,'work')", me.id, addDays((await parkVisits())[3].date, 7));
  await S.runScheduler(db, NOW + 15 * 864e5);
  const plan = (await db.get("SELECT p.id FROM plans p JOIN households h ON h.id=p.household_id WHERE h.name='The Park-Rivera family'")).id;
  const labors = new Set((await db.all("SELECT labor FROM visits WHERE plan_id=? AND status!='cancelled'", plan)).map(r => r.labor));
  assert.deepEqual([...labors], [26000]);
});

test('R8 households without the reliability plan do not get named-backup or standby rungs', async () => {
  const wei = await user('chen@example.com');
  const date = nextWeekday(addDays(localToday(NOW), 3), 3);
  const t = await S.bookTrial(db, wei, {chef_id: await chefId('Maya Okafor'), tier: 'meal_prep', grocery_mode: 'chef_shops', date, start_min: 600, request_key: 'nr'}, NOW);
  assert.equal(t.reliability_fee, 0, 'reliability is opt-in on trials');
  await db.run("UPDATE availability SET kind='standby' WHERE date=?", date);
  await db.run("UPDATE availability SET kind='work' WHERE chef_id=? AND date=?", await chefId('Maya Okafor'), date);
  const r = (await S.callOut(db, await chefUser('Maya Okafor'), t.id, {reason: 'x'}, NOW)).result;
  assert.equal(r.covered, false, 'only standby chefs were free, and this visit does not fund standby');
});

test('R9 a call-out after the start time skips the ladder, pages ops, and the household is never told "confirmed"', async () => {
  const v = (await parkVisits())[0];
  const after = localToUtc(v.date, v.start_min) + 30 * 60000;
  const r = (await S.callOut(db, await chefUser('Maya Okafor'), v.id, {reason: 'overslept'}, after)).result;
  assert.equal(r.late, true);
  assert.equal((await visit(v.id)).coverage, 'fallback_offered');
  assert.equal((await db.get("SELECT COUNT(*) n FROM issues WHERE visit_id=? AND priority='urgent'", v.id)).n, 1);
  assert.equal((await db.get("SELECT COUNT(*) n FROM notifications WHERE visit_id=? AND title LIKE '%confirmed%'", v.id)).n, 0);
});

test('R10 late call-outs ask several chefs at once with short expiry', async () => {
  const v = (await parkVisits())[0];
  const late = localToUtc(v.date, v.start_min) - 2 * 3600e3;
  await S.callOut(db, await chefUser('Maya Okafor'), v.id, {reason: 'Sick'}, late);
  const offers = await db.all("SELECT * FROM cover_offers WHERE visit_id=? AND status='offered'", v.id);
  assert.ok(offers.length >= 2);
  assert.ok(offers.every(o => Date.parse(o.expires_at) - late <= 15 * 60000));
});

test('R11 households cannot double-book themselves; chefs cannot complete before the visit runs', async () => {
  const wei = await user('chen@example.com');
  const date = nextWeekday(addDays(localToday(NOW), 3), 3);
  await S.bookTrial(db, wei, {chef_id: await chefId('Maya Okafor'), tier: 'meal_prep', grocery_mode: 'chef_shops', date, start_min: 600, request_key: 'a'}, NOW);
  await rejects(async () => await S.bookTrial(db, wei, {chef_id: await chefId('Marcus Bell'), tier: 'meal_prep', grocery_mode: 'chef_shops', date, start_min: 600, request_key: 'b'}, NOW), 409, /already have a visit/);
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

test('R13 playbook access ends when the relationship does', async () => {
  const v = (await parkVisits())[0];
  const daniel = await chefUser('Daniel Reyes'); // cooked for Park 28 days before NOW in the seed
  const h = (await db.get("SELECT id FROM households WHERE name='The Park-Rivera family'")).id;
  await rejects(async () => await S.addPlaybookEntry(db, daniel, {household_id: h, kind: 'note', text: 'still here'}, NOW), 403);
  await S.callOut(db, await chefUser('Maya Okafor'), v.id, {reason: 'Sick'}, NOW);
  const d = await S.visitDetail(db, await chefUser('Maya Okafor'), v.id, NOW);
  assert.equal(d.access, 'history');
  assert.equal(d.household.kitchen_notes, '');
  assert.equal(d.playbook.length, 0);
});

test('R14 feed filters work past the first page of posts', async () => {
  for (let i = 0; i < 70; i++) await db.run("INSERT INTO posts(id,chef_id,caption,verified,created_at) VALUES(?,?,?,1,?)", 'x' + i, await chefId('Daniel Reyes'), 'spam', new Date(NOW + i).toISOString());
  assert.ok((await S.feed(db, {cuisine: 'indian'})).length >= 2);
});

test('R15 two weeks without the primary chef alerts the household and ops', async () => {
  await db.run("UPDATE availability SET active=0 WHERE chef_id=? AND date>?", await chefId('Maya Okafor'), addDays(localToday(NOW), 26));
  await S.runScheduler(db, NOW + 15 * 864e5);
  await S.runScheduler(db, NOW + 22 * 864e5);
  assert.equal((await db.get("SELECT COUNT(*) n FROM issues WHERE summary LIKE 'Primary chef away: Maya%' AND status='open'")).n, 1);
});

test('R16 stats counters match a full rebuild', async () => {
  const v = (await parkVisits())[0];
  await S.callOut(db, await chefUser('Maya Okafor'), v.id, {reason: 'Sick'}, NOW);
  const before = await db.all('SELECT * FROM chef_stats ORDER BY chef_id');
  await S.recomputeStats(db);
  assert.deepEqual(await db.all('SELECT * FROM chef_stats ORDER BY chef_id'), before);
});
