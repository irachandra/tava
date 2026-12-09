// Round-2 UX fixes that change server rules: other allergies, dish undo, the trial -> weekly plan invitation, offered goals.
import {test, beforeEach, after} from 'node:test';
import assert from 'node:assert/strict';
import {freshDb} from './_db.mjs';
import * as S from '../lib/server/services.mjs';
import {AppError, localToUtc} from '../lib/domain.mjs';

const NOW = Date.parse('2027-03-01T20:00:00Z'); // Monday noon in San Francisco
let db;
const user = async email => await db.get('SELECT * FROM users WHERE email=?', email);
const chefUser = async name => await db.get('SELECT u.* FROM users u JOIN chefs c ON c.user_id=u.id WHERE c.name=?', name);
const rejects = async (fn, status, re) => await assert.rejects(fn, e => e instanceof AppError && e.status === status && (!re || re.test(e.message)));
const parkVisits = async () => (await S.myVisits(db, await user('park.rivera@example.com'), NOW)).filter(v => v.plan_id && v.status === 'scheduled');

beforeEach(async () => { await db?.close(); db = await freshDb(NOW); });
after(async () => { await db?.close(); });

test('other allergies reach the chef brief, must be confirmed before a menu, and re-notify the chef when they change', async () => {
  const park = await user('park.rivera@example.com');
  const h = await S.myHousehold(db, park);
  const saved = await S.saveHousehold(db, park, {...h, other_allergies: 'mustard, kiwi', version: h.version}, NOW);
  assert.equal(saved.other_allergies, 'mustard, kiwi');

  const maya = await chefUser('Maya Okafor');
  const v = (await parkVisits())[0];
  const brief = await S.visitDetail(db, maya, v.id, NOW);
  assert.equal(brief.household.other_allergies, 'mustard, kiwi');

  const jollof = (await db.get("SELECT id FROM dishes WHERE name='Jollof rice with roasted vegetables'")).id;
  await rejects(async () => await S.proposeMenu(db, maya, v.id, {dish_ids: [jollof]}, NOW), 422, /mustard, kiwi/);
  const ok = await S.proposeMenu(db, maya, v.id, {dish_ids: [jollof], ack_other_allergies: true}, NOW);
  assert.equal(ok.visit.status, 'menu_proposed');
  assert.ok(ok.visit.events.some(e => /confirmed none contain: mustard, kiwi/.test(e.message)), 'the confirmation is on the visit record');

  // Changing them sends the visit back for a fresh menu and tells the chef.
  const h2 = await S.myHousehold(db, park);
  await S.saveHousehold(db, park, {...h2, other_allergies: 'mustard, kiwi, celery', version: h2.version}, NOW + 1000);
  const after = await db.get('SELECT status, menu_feedback FROM visits WHERE id=?', v.id);
  assert.equal(after.status, 'scheduled');
  assert.match(after.menu_feedback, /Allergies were updated/);
  assert.ok(await db.get("SELECT 1 FROM notifications WHERE user_id=? AND title='Allergies updated' AND body LIKE '%celery%'", maya.id));
});

test('households without other allergies are not asked to confirm anything extra', async () => {
  const maya = await chefUser('Maya Okafor');
  const v = (await parkVisits())[0];
  const jollof = (await db.get("SELECT id FROM dishes WHERE name='Jollof rice with roasted vegetables'")).id;
  const ok = await S.proposeMenu(db, maya, v.id, {dish_ids: [jollof]}, NOW);
  assert.equal(ok.visit.status, 'menu_proposed');
});

test('a removed dish can be restored, by its own chef only', async () => {
  const maya = await chefUser('Maya Okafor');
  const c = await db.get('SELECT id FROM chefs WHERE user_id=?', maya.id); const before = await db.all('SELECT id FROM dishes WHERE chef_id=? AND active=1', c.id);
  const d = before[0].id;
  await S.removeDish(db, maya, d);
  assert.equal((await db.get('SELECT active FROM dishes WHERE id=?', d)).active, 0);
  await rejects(async () => await S.restoreDish(db, await chefUser('Hana Kim'), d), 404);
  await S.restoreDish(db, maya, d);
  assert.equal((await db.get('SELECT active FROM dishes WHERE id=?', d)).active, 1);
});

test('finishing a trial invites the household to keep the chef weekly, at the same day and time', async () => {
  const hana = await chefUser('Hana Kim');
  const v = (await S.myVisits(db, hana, NOW)).find(x => x.status === 'menu_approved');
  await db.run('UPDATE visits SET trial=1 WHERE id=?', v.id);
  await S.advanceVisit(db, hana, v.id, {}, NOW);
  await S.advanceVisit(db, hana, v.id, {}, NOW);
  await S.saveChecklist(db, hana, v.id, {items: {allergens: true, labeled: true, stored: true, kitchen: true}}, NOW);
  await S.addReceipt(db, hana, v.id, {amount: 17125, store: 'Rainbow Grocery'}, NOW);
  await S.advanceVisit(db, hana, v.id, {}, localToUtc(v.date, v.start_min) + 2 * 3600e3);
  const hUser = (await db.get('SELECT h.user_id FROM visits v JOIN households h ON h.id=v.household_id WHERE v.id=?', v.id)).user_id;
  const n = await db.get('SELECT title, body FROM notifications WHERE user_id=? AND visit_id=? ORDER BY created_at DESC LIMIT 1', hUser, v.id);
  assert.equal(n.title, 'Keep Hana every week?');
  assert.match(n.body, /weekly plan with Hana on \w+days at /);
});

test('the duplicate "high protein" goal is no longer offered, but profiles that have it still save', async () => {
  const park = await user('park.rivera@example.com');
  const boot = await S.bootstrap(db, park, NOW);
  assert.ok(!boot.catalog.goals.includes('high protein'));
  assert.ok(boot.catalog.goals.includes('build muscle'));
  const h = await S.myHousehold(db, park);
  const saved = await S.saveHousehold(db, park, {...h, goals: ['high protein'], version: h.version}, NOW);
  assert.deepEqual(saved.goals, ['high protein']);
});

// ---------- Calendar and plan perk (Dec 5) ----------
import {addDays, localToday, nextWeekday, weekday, PLAN_BACKUP_INCLUDED} from '../lib/domain.mjs';

test('usual week adds blocks on the chosen weekdays and skips days that already overlap', async () => {
  const maya = await chefUser('Maya Okafor');
  const c = await db.get('SELECT id FROM chefs WHERE user_id=?', maya.id);
  await db.run('UPDATE availability SET active=0 WHERE chef_id=?', c.id);
  const from = addDays(localToday(NOW), 1);
  await S.addAvailability(db, maya, {date: nextWeekday(from, 2), start_min: 600, end_min: 900, kind: 'work'}, NOW); // one Tuesday already set
  const r = await S.setUsualWeek(db, maya, {weekdays: [2, 4], start_min: 540, end_min: 1020, kind: 'work', weeks: 2, from}, NOW);
  assert.equal(r.added + r.skipped, 4, 'two Tuesdays and two Thursdays in two weeks');
  assert.equal(r.skipped, 1);
  assert.ok(r.availability.every(a => [2, 4].includes(weekday(a.date))));
  await assert.rejects(S.setUsualWeek(db, maya, {weekdays: [], start_min: 540, end_min: 1020}, NOW), e => e instanceof AppError && e.status === 400);
});

test('marking days off clears their hours but keeps days with a booked visit', async () => {
  const hana = await chefUser('Hana Kim');
  const c = await db.get('SELECT id FROM chefs WHERE user_id=?', hana.id);
  const booked = (await S.myVisits(db, hana, NOW)).find(v => v.relation === 'assigned' && ['scheduled', 'menu_proposed', 'menu_approved'].includes(v.status)).date;
  const free = (await db.get("SELECT date FROM availability a WHERE chef_id=? AND active=1 AND NOT EXISTS (SELECT 1 FROM visits v WHERE v.chef_id=a.chef_id AND v.date=a.date) ORDER BY date LIMIT 1", c.id)).date;
  const r = await S.clearDays(db, hana, {dates: [booked, free]}, NOW);
  assert.deepEqual(r.kept, [booked]);
  assert.equal((await db.get('SELECT COUNT(*) n FROM availability WHERE chef_id=? AND date=? AND active=1', c.id, free)).n, 0);
  assert.ok((await db.get('SELECT COUNT(*) n FROM availability WHERE chef_id=? AND date=? AND active=1', c.id, booked)).n > 0);
});

test('confirming the calendar is shown on the public profile', async () => {
  const maya = await chefUser('Maya Okafor');
  await S.confirmCalendar(db, maya, NOW);
  const c = await db.get('SELECT id FROM chefs WHERE user_id=?', maya.id);
  assert.equal((await S.publicChef(db, c.id)).availability_confirmed_at, new Date(NOW).toISOString());
});

test('the pilot uses best-effort replacement without a separate charge', async () => {
  assert.equal(PLAN_BACKUP_INCLUDED, true);
  const wei = await user('chen@example.com');
  await db.run("UPDATE plans SET status='ended' WHERE household_id=(SELECT id FROM households WHERE user_id=?)", wei.id);
  await db.run("UPDATE visits SET status='cancelled' WHERE household_id=(SELECT id FROM households WHERE user_id=?) AND status IN ('scheduled','menu_proposed','menu_approved')", wei.id);
  const hanaId = (await db.get("SELECT id FROM chefs WHERE name='Hana Kim'")).id;
  // Give Hana four free Wednesdays at 9am-5pm so the plan can be booked.
  const first = nextWeekday(addDays(localToday(NOW), 3), 3);
  for (let w = 0; w < 4; w++) {
    const d = addDays(first, 7 * w);
    await db.run("UPDATE availability SET active=0 WHERE chef_id=? AND date=?", hanaId, d);
    await db.run("INSERT INTO availability(id,chef_id,date,start_min,end_min,kind) VALUES(?,?,?,540,1020,'work')", 'perk' + w, hanaId, d);
  }
  await S.startPlan(db, wei, {chef_id: hanaId, tier: 'meal_prep', grocery_mode: 'chef_shops', first_date: first, start_min: 600, reliability: false, request_key: 'perk1'}, NOW);
  const p = await db.get("SELECT * FROM plans WHERE household_id=(SELECT id FROM households WHERE user_id=?) ORDER BY created_at DESC LIMIT 1", wei.id);
  assert.equal(p.reliability, 1, 'the guarantee is on even if the form said no');
  const fees = await db.all('SELECT reliability_fee FROM visits WHERE plan_id=?', p.id);
  assert.ok(fees.length >= 1 && fees.every(f => f.reliability_fee === 0), 'no backup charge on plan visits');
  const q = await S.quoteFor(db, wei, {chef_id: hanaId, tier: 'meal_prep', grocery_mode: 'chef_shops', reliability: true});
  assert.equal(q.reliabilityFee, 0, 'trial quotes omit the paid add-on');
  const preview = await S.planPreview(db, wei, {chef_id: hanaId, tier: 'meal_prep', grocery_mode: 'chef_shops', first_date: first, start_min: 600, cadence: 'weekly'}, NOW);
  assert.equal(preview.length, 4);
  assert.ok(preview.every(d => d.householdConflict), 'the preview surfaces the overlapping booked plan');
});
