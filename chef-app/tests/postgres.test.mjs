// Guarantees that now live in Postgres itself, not only in application checks.
import {test, beforeEach, after} from 'node:test';
import assert from 'node:assert/strict';
import {freshDb} from './_db.mjs';
import * as S from '../lib/server/services.mjs';
import {AppError, addDays, localToday, nextWeekday, slotStart, localToUtc} from '../lib/domain.mjs';

const NOW = Date.parse('2027-03-01T20:00:00Z');
let db;
beforeEach(async () => { await db?.close(); db = await freshDb(NOW); });
after(async () => { await db?.close(); });
const user = email => db.get('SELECT * FROM users WHERE email=?', email);
const chefId = async name => (await db.get('SELECT id FROM chefs WHERE name=?', name)).id;
const is409 = e => e instanceof AppError && e.status === 409;

async function rawVisit(chef, household, date, start, minutes, status = 'scheduled') {
  await db.run(`INSERT INTO visits(id,household_id,chef_id,original_chef_id,tier,grocery_mode,people,date,start_min,minutes,slot_start,status,hourly_rate,labor,fee,reliability_fee,grocery_deposit,grocery_cap,checklist,request_key,created_at,updated_at)
    VALUES(?,?,?,?,'meal_prep','chef_shops',2,?,?,?,?,?,4000,0,0,0,0,0,'{}',?,'t','t')`,
    crypto.randomUUID(), household, chef, chef, date, start, minutes, slotStart(date, start), status, crypto.randomUUID());
}

test('slotStart turns a local date and minute into increasing integers', () => {
  assert.equal(slotStart('2000-01-01', 0), 0);
  assert.equal(slotStart('2000-01-02', 90), 1440 + 90);
  assert.ok(slotStart('2027-03-02', 0) > slotStart('2027-03-01', 1439));
});

test('the database refuses to give a chef two overlapping visits, including the 30-minute travel buffer', async () => {
  const hana = await chefId('Hana Kim');
  const hh = (await db.all('SELECT id FROM households ORDER BY name')).map(r => r.id);
  const date = addDays(localToday(NOW), 20);
  await rawVisit(hana, hh[0], date, 600, 180);                       // 10:00-13:00
  await assert.rejects(rawVisit(hana, hh[1], date, 720, 120), is409);  // overlaps
  await assert.rejects(rawVisit(hana, hh[1], date, 790, 120), is409);  // 13:10 starts inside the travel buffer
  await rawVisit(hana, hh[1], date, 810, 120);                        // 13:30 is fine
  await rawVisit(hana, hh[2], date, 600, 180, 'cancelled');           // cancelled visits don't hold the slot
});

test('the database refuses two live visits for one household at the same time', async () => {
  const [a, b] = [await chefId('Hana Kim'), await chefId('Marcus Bell')];
  const hh = (await db.get('SELECT id FROM households ORDER BY name LIMIT 1')).id;
  const date = addDays(localToday(NOW), 21);
  await rawVisit(a, hh, date, 600, 180);
  await assert.rejects(rawVisit(b, hh, date, 660, 60), is409);
});

test('two households racing for the same chef slot: exactly one booking wins', async () => {
  const marcus = await chefId('Marcus Bell');
  const date = nextWeekday(addDays(localToday(NOW), 3), 3);
  const body = k => ({chef_id: marcus, tier: 'meal_prep', grocery_mode: 'chef_shops', date, start_min: 600, request_key: k});
  const [wei, aisha] = [await user('chen@example.com'), await user('aisha.tom@example.com')];
  const results = await Promise.allSettled([S.bookTrial(db, wei, body('race-a'), NOW), S.bookTrial(db, aisha, body('race-b'), NOW)]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.ok(is409(results.find(r => r.status === 'rejected').reason));
  assert.equal((await db.get(`SELECT COUNT(*) n FROM visits WHERE chef_id=? AND date=? AND status!='cancelled'`, marcus, date)).n, 1);
});

test('two chefs accepting the same late cover request at once: exactly one is assigned', async () => {
  const maya = await db.get("SELECT u.* FROM users u JOIN chefs c ON c.user_id=u.id WHERE c.name='Maya Okafor'");
  const v = (await S.myVisits(db, await user('park.rivera@example.com'), NOW)).find(x => x.plan_id && x.status === 'scheduled');
  const late = localToUtc(v.date, v.start_min) - 3 * 3600e3;  // 3 hours out: offers go to several chefs at once
  await S.callOut(db, maya, v.id, {reason: 'Sick'}, late);
  const offers = await db.all("SELECT o.chef_id, c.user_id FROM cover_offers o JOIN chefs c ON c.id=o.chef_id WHERE o.visit_id=? AND o.status='offered'", v.id);
  assert.ok(offers.length >= 2, 'late call-outs ask several chefs');
  const users = await Promise.all(offers.slice(0, 2).map(o => db.get('SELECT * FROM users WHERE id=?', o.user_id)));
  const results = await Promise.allSettled(users.map(u => S.respondOffer(db, u, v.id, {accept: true}, late)));
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  const after = await db.get('SELECT chef_id, status FROM visits WHERE id=?', v.id);
  assert.ok(offers.slice(0, 2).some(o => o.chef_id === after.chef_id));
  assert.equal((await db.get("SELECT COUNT(*) n FROM cover_offers WHERE visit_id=? AND status='accepted'", v.id)).n, 1);
});

test('the roster cache refreshes when chef data changes (database trigger bumps a version)', async () => {
  const wei = await user('chen@example.com');
  const before = (await S.matches(db, wei, {}, NOW)).results.map(r => r.chef.name);
  assert.ok(before.includes('Hana Kim'));
  await db.run("UPDATE chefs SET status='paused' WHERE name='Hana Kim'");
  const afterNames = (await S.matches(db, wei, {}, NOW)).results.map(r => r.chef.name);
  assert.ok(!afterNames.includes('Hana Kim'));
});

test('the roster version is a random token, so a re-created database never matches a stale cache', async () => {
  const a = (await db.get("SELECT value FROM meta WHERE key='roster'")).value;
  await db.run("UPDATE chefs SET bio = bio WHERE name='Hana Kim'");
  const b = (await db.get("SELECT value FROM meta WHERE key='roster'")).value;
  const other = await freshDb(NOW, {seeded: false});
  const c = (await other.get("SELECT value FROM meta WHERE key='roster'")).value;
  await other.close();
  assert.match(a, /^[0-9a-f-]{36}$/);
  assert.notEqual(a, b);
  assert.notEqual(b, c);
});
