import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {openDb} from '../server/db.mjs';
import {seed} from '../server/seed.mjs';
import {createApp} from '../server/app.mjs';

const NOW = Date.parse('2027-03-01T20:00:00Z');
let server, base, db;
before(async () => {
  db = openDb(':memory:'); seed(db, NOW);
  server = createApp(db, {now: () => NOW, limitPerMinute: 1000});
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const call = (path, {method = 'GET', body, cookie, headers = {}} = {}) => fetch(base + path, {method, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  headers: {...(body !== undefined ? {'Content-Type': 'application/json'} : {}), ...(cookie ? {Cookie: cookie} : {}), ...headers}});
async function signIn(email) {
  const id = db.get('SELECT id FROM users WHERE email=?', email).id;
  const r = await call('/api/session', {method: 'POST', body: {user_id: id}});
  assert.equal(r.status, 200);
  const set = r.headers.get('set-cookie');
  assert.match(set, /HttpOnly/); assert.match(set, /SameSite=Lax/);
  return set.split(';')[0];
}

test('guests get the catalog and the public feed, but not private data', async () => {
  const boot = await (await call('/api/bootstrap')).json();
  assert.equal(boot.user, null);
  assert.ok(boot.catalog.tiers.meal_prep);
  assert.ok((await (await call('/api/feed')).json()).length > 0);
  assert.equal((await call('/api/visits')).status, 401);
});

test('signed-in household sees its own data; ops routes are forbidden', async () => {
  const cookie = await signIn('park.rivera@example.com');
  const boot = await (await call('/api/bootstrap', {cookie})).json();
  assert.equal(boot.user.role, 'household');
  assert.equal(boot.plans.length, 1);
  assert.equal((await call('/api/ops', {cookie})).status, 403);
  const m = await (await call('/api/matches?tier=meal_prep', {cookie})).json();
  assert.ok(m.results.length > 0);
});

test('cross-site and non-JSON writes are rejected; oversized bodies get 413', async () => {
  const cookie = await signIn('park.rivera@example.com');
  assert.equal((await call('/api/playbook', {method: 'POST', cookie, body: {kind: 'note', text: 'x'}, headers: {Origin: 'https://evil.example'}})).status, 403);
  assert.equal((await call('/api/playbook', {method: 'POST', cookie, body: {kind: 'note', text: 'x'}, headers: {'Sec-Fetch-Site': 'cross-site'}})).status, 403);
  assert.equal((await fetch(base + '/api/playbook', {method: 'POST', body: 'kind=note', headers: {Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded'}})).status, 415);
  assert.equal((await call('/api/playbook', {method: 'POST', cookie, body: JSON.stringify({text: 'x'.repeat(70000)})})).status, 413);
  assert.equal((await call('/api/playbook', {method: 'POST', cookie, body: '{bad json'})).status, 400);
});

test('errors are safe JSON with a request reference; unknown routes 404', async () => {
  const cookie = await signIn('park.rivera@example.com');
  const r = await call('/api/nope', {cookie});
  assert.equal(r.status, 404);
  const v = await r.json();
  assert.ok(v.requestId);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
});

test('static files are served and path traversal is refused', async () => {
  const r = await call('/');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
  const t = await fetch(base + '/..%2f..%2fserver%2fdb.mjs');
  assert.ok([403, 404].includes(t.status));
});

test('sign-out ends the session', async () => {
  const cookie = await signIn('chen@example.com');
  assert.equal((await call('/api/session', {method: 'DELETE', cookie})).status, 200);
  assert.equal((await call('/api/visits', {cookie})).status, 401);
});

test('rate limiting returns 429 when a user floods writes', async () => {
  const limited = createApp(db, {now: () => NOW, limitPerMinute: 3});
  await new Promise(r => limited.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${limited.address().port}`;
  const id = db.get("SELECT id FROM users WHERE email='aisha.tom@example.com'").id;
  const s = await fetch(url + '/api/session', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({user_id: id})});
  const cookie = s.headers.get('set-cookie').split(';')[0];
  const codes = [];
  for (let i = 0; i < 5; i++) codes.push((await fetch(url + '/api/notifications/read', {method: 'POST', headers: {'Content-Type': 'application/json', Cookie: cookie}, body: '{}'})).status);
  limited.close();
  assert.deepEqual(codes.slice(0, 3), [200, 200, 200]);
  assert.equal(codes[4], 429);
});
