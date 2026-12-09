// Guest matching, photos, public review quotes and first-party analytics, through the HTTP API.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {freshDb} from './_db.mjs';
import {handleApi} from '../lib/server/api.mjs';

const NOW = Date.parse('2027-03-01T20:00:00Z');
const BASE = 'https://tava.test';
let db;
before(async () => { db = await freshDb(NOW); });
after(async () => { await db.close(); });

const call = (path, {method = 'GET', body, cookie, headers = {}, raw} = {}) => handleApi(new Request(BASE + path, {
  method, body: raw !== undefined ? raw : body === undefined ? undefined : JSON.stringify(body),
  headers: {...(body !== undefined ? {'Content-Type': 'application/json'} : {}), ...(cookie ? {Cookie: cookie} : {}), ...headers},
}), {db, now: () => NOW, limitPerMinute: 1000, demo: true, ip: 'test-ip'});
async function signIn(email) {
  const {id} = await db.get('SELECT id FROM users WHERE email=?', email);
  const r = await call('/api/session', {method: 'POST', body: {user_id: id}});
  return r.headers.get('set-cookie').split(';')[0];
}
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);

test('guests see matches with prices and openings, and allergies stay a hard filter', async () => {
  const r = await call('/api/guest/matches?neighborhood=glen-park&tier=meal_prep&people=2&allergies=sesame');
  assert.equal(r.status, 200);
  const m = await r.json();
  assert.equal(m.waitlisted, false);
  assert.ok(m.results.length > 0);
  for (const x of m.results) {
    assert.ok(x.chef.allergy_safe.includes('sesame'), `${x.chef.name} must be set up for sesame`);
    assert.ok(x.quote.total > 0);
    assert.ok(Array.isArray(x.openings));
  }
  const none = await (await call('/api/guest/matches?neighborhood=mission&tier=meal_prep')).json();
  assert.equal(none.waitlisted, true);
  assert.equal((await call('/api/guest/matches?neighborhood=nowhere')).status, 400);
  assert.equal((await call('/api/guest/matches?neighborhood=glen-park&allergies=gluten')).status, 400);
});

test('chefs upload a checked picture and attach it; households cannot upload; others cannot reuse it', async () => {
  const chef = await signIn('maya.okafor@example.com');
  const up = await call('/api/photos', {method: 'POST', raw: JPEG, cookie: chef, headers: {'Content-Type': 'image/jpeg'}});
  assert.equal(up.status, 200);
  const {url} = await up.json();
  assert.match(url, /^\/api\/photos\/[0-9a-f-]{36}$/);
  const got = await call(url);
  assert.equal(got.status, 200);
  assert.equal(got.headers.get('content-type'), 'image/jpeg');
  assert.deepEqual(new Uint8Array(await got.arrayBuffer()), JPEG);
  // a text file named as a picture is refused by its bytes
  const fake = await call('/api/photos', {method: 'POST', raw: new TextEncoder().encode('hello'), cookie: chef, headers: {'Content-Type': 'image/png'}});
  assert.equal(fake.status, 415);
  const hh = await signIn('park.rivera@example.com');
  assert.equal((await call('/api/photos', {method: 'POST', raw: JPEG, cookie: hh, headers: {'Content-Type': 'image/jpeg'}})).status, 403);
  assert.equal((await call('/api/photos', {method: 'POST', raw: JPEG, headers: {'Content-Type': 'image/jpeg'}})).status, 401);
  // attach to profile and to a dish
  const me = await (await call('/api/chef/photo', {method: 'POST', body: {photo: url}, cookie: chef})).json();
  assert.equal(me.photo, url);
  const dish = me.dishes[0];
  const dishes = await (await call(`/api/dishes/${dish.id}/photo`, {method: 'POST', body: {photo: url}, cookie: chef})).json();
  assert.equal(dishes.find(d => d.id === dish.id).photo, url);
  // saving the profile form (no photo field) keeps the photo
  const saved = await call('/api/chef', {method: 'PUT', cookie: chef, body: {name: me.name, bio: me.bio, home_neighborhood: me.home_neighborhood, neighborhoods: me.neighborhoods,
    tiers: me.tiers, diets: me.diets, allergy_safe: me.allergy_safe, hourly_rate: me.hourly_rate, version: me.version}});
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).photo, url);
  // another chef can't attach Maya's upload
  const other = await signIn('marcus.bell@example.com');
  assert.equal((await call('/api/chef/photo', {method: 'POST', body: {photo: url}, cookie: other})).status, 403);
  // the picture shows up publicly
  const pub = await (await call(`/api/chefs/${me.id}`)).json();
  assert.equal(pub.photo, url);
});

test('only reviews the household agreed to show are public, with no names', async () => {
  const chef = await db.get("SELECT id FROM chefs WHERE name='Daniel Reyes'");
  const pub = await (await call(`/api/chefs/${chef.id}`)).json();
  assert.ok(pub.reviews.length > 0, 'seeded reviews are public');
  for (const r of pub.reviews) { assert.ok(r.text); assert.ok(r.neighborhood); assert.equal(r.name, undefined); }
  await db.run('UPDATE visits SET review_public=0 WHERE chef_id=?', chef.id);
  const hidden = await (await call(`/api/chefs/${chef.id}`)).json();
  assert.equal(hidden.reviews.length, 0);
});

test('analytics accepts only known events and properties, and never blocks sign-in', async () => {
  for (let i = 0; i < 40; i++) {
    const r = await call('/api/track', {method: 'POST', body: {name: 'landing_view', anon: 'abcdef12-3456', path: '/?email=x@y.z', props: {source: 'test', email: 'x@y.z'}}});
    assert.equal(r.status, 200);
  }
  const row = await db.get("SELECT * FROM analytics_events WHERE name='landing_view' LIMIT 1");
  assert.equal(row.path, '/');
  assert.equal(row.props.email, undefined);
  assert.equal((await call('/api/track', {method: 'POST', body: {name: 'steal_data', anon: 'abcdef12'}})).status, 400);
  // 40 beacons from one address did not use up its sign-in allowance (30 a minute)
  assert.equal((await call('/api/auth/link', {method: 'POST', body: {email: 'nobody@example.com'}})).status, 200);
  const ops = await signIn('ops@example.com');
  const board = await (await call('/api/ops', {cookie: ops})).json();
  assert.equal(board.funnel.steps[0].label, 'Visited the home page');
  assert.equal(board.funnel.steps[0].n, 1);
});
