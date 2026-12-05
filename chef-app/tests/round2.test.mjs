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
