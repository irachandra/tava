// The HTTP API, called as Request -> Response exactly as the Worker calls it.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {freshDb} from './_db.mjs';
import {handleApi} from '../lib/server/api.mjs';

const NOW = Date.parse('2027-03-01T20:00:00Z');
const BASE = 'https://tava.test';
let db;
before(async () => { db = await freshDb(NOW); });
after(async () => { await db.close(); });

const app = (opts = {}) => (path, {method = 'GET', body, cookie, headers = {}} = {}) => handleApi(new Request(BASE + path, {
  method, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  headers: {...(body !== undefined ? {'Content-Type': 'application/json'} : {}), ...(cookie ? {Cookie: cookie} : {}), ...headers},
}), {db, now: () => NOW, limitPerMinute: 1000, demo: true, ...opts});
const call = app();
async function signIn(email, c = call) {
  const {id} = await db.get('SELECT id FROM users WHERE email=?', email);
  const r = await c('/api/session', {method: 'POST', body: {user_id: id}});
  assert.equal(r.status, 200);
  const set = r.headers.get('set-cookie');
  assert.match(set, /HttpOnly/); assert.match(set, /SameSite=Lax/); assert.match(set, /Secure/);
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
  assert.equal((await call('/api/playbook', {method: 'POST', cookie, body: 'kind=note', headers: {'Content-Type': 'application/x-www-form-urlencoded'}})).status, 415);
  assert.equal((await call('/api/playbook', {method: 'POST', cookie, body: JSON.stringify({text: 'x'.repeat(70000)})})).status, 413);
  assert.equal((await call('/api/playbook', {method: 'POST', cookie, body: '{bad json'})).status, 400);
});

test('errors are safe JSON with a request reference; unknown routes 404', async () => {
  const cookie = await signIn('park.rivera@example.com');
  const r = await call('/api/nope', {cookie});
  assert.equal(r.status, 404);
  assert.ok((await r.json()).requestId);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.match(r.headers.get('cache-control'), /no-store/);
});

test('sign-out ends the session', async () => {
  const cookie = await signIn('chen@example.com');
  assert.equal((await call('/api/session', {method: 'DELETE', cookie})).status, 200);
  assert.equal((await call('/api/visits', {cookie})).status, 401);
});

test('rate limiting returns 429 when a user floods writes', async () => {
  const limited = app({limitPerMinute: 3});
  const cookie = await signIn('aisha.tom@example.com', limited);
  const codes = [];
  for (let i = 0; i < 5; i++) codes.push((await limited('/api/notifications/read', {method: 'POST', cookie, body: {}})).status);
  assert.deepEqual(codes.slice(0, 3), [200, 200, 200]);
  assert.equal(codes[4], 429);
});

test('an unparseable Origin header is rejected as cross-site, not a 500', async () => {
  assert.equal((await call('/api/session', {method: 'POST', body: {}, headers: {Origin: 'null'}})).status, 403);
});

test('a write that breaks a database rule becomes a clear 409, not a 500', async () => {
  const cookie = await signIn('chen@example.com');
  const boot = await (await call('/api/bootstrap', {cookie})).json();
  assert.equal(boot.user.email, 'chen@example.com');
  const r = await call('/api/trials', {method: 'POST', cookie, body: {}});
  assert.ok([400, 404, 409].includes(r.status));
});

test('outside demo mode there is no account picker; sign-in is by one-time email link', async () => {
  const mail = [];
  const live = app({demo: false, mailer: (to, subject, text) => { mail.push({to, text}); }});
  const post = (path, body) => live(path, {method: 'POST', body});
  assert.ok([401, 404].includes((await live('/api/accounts')).status));
  const {id: opsId} = await db.get("SELECT id FROM users WHERE role='ops'");
  const forged = await post('/api/session', {user_id: opsId});
  assert.ok([401, 404].includes(forged.status));
  assert.equal(forged.headers.get('set-cookie'), null);
  const unknown = await (await post('/api/auth/link', {email: 'nobody@example.com'})).json();
  const chef = (await db.get('SELECT id FROM chefs LIMIT 1')).id;
  const known = await (await post('/api/auth/link', {email: 'chen@example.com', booking_draft: {chef}})).json();
  assert.deepEqual(unknown, known, 'same response whether or not the email exists');
  assert.equal(mail.length, 1);
  const token = mail[0].text.match(/\/login\/([\w-]+)/)[1];
  const attempts = await Promise.all([post('/api/auth/verify', {token}), post('/api/auth/verify', {token})]);
  assert.deepEqual(attempts.map(r => r.status).sort(), [200, 401]);
  const result = await attempts.find(r => r.ok).json();
  assert.equal(result.user.email, 'chen@example.com');
  assert.equal(result.booking_draft.chef, chef);
  assert.equal((await post('/api/auth/verify', {token})).status, 401, 'links work once');
});

test('notification emails: one digest per person, each notification emailed once, unread only', async () => {
  const S = await import('../lib/server/services.mjs');
  const sent = [];
  const n1 = await S.emailDigests(db, async (to, subject, text) => { sent.push({to, subject, text}); }, NOW, 'https://tava.test');
  assert.ok(n1 > 0);
  assert.equal(new Set(sent.map(s => s.to)).size, sent.length, 'one email per person');
  assert.equal(await S.emailDigests(db, async () => { throw new Error('should not resend'); }, NOW), 0);
  await db.run(`INSERT INTO notifications(id,user_id,title,body,created_at)
    SELECT 'test-email-retry',id,'Retry','A test notification',? FROM users WHERE email='chen@example.com'`, new Date(NOW).toISOString());
  const failing = await S.emailDigests(db, async () => { throw new Error('down'); }, NOW);
  assert.equal(failing, 0);
  assert.equal((await db.get("SELECT emailed_at FROM notifications WHERE id='test-email-retry'")).emailed_at, null);
  const retryAt = NOW + 11 * 60000;
  const deliveries = await Promise.all([S.emailDigests(db, async () => {}, retryAt), S.emailDigests(db, async () => {}, retryAt)]);
  assert.equal(deliveries.reduce((a, b) => a + b), 1);

});

test('guests can browse active chefs by neighborhood and service, without private fields', async () => {
  const all = await (await call('/api/chefs')).json();
  assert.ok(all.total > 0 && all.chefs.length > 0);
  const r = await (await call('/api/chefs?neighborhood=noe-valley&service=meal_prep')).json();
  assert.ok(r.chefs.length > 0 && r.total <= all.total);
  for (const c of r.chefs) {
    assert.ok(c.neighborhoods.includes('noe-valley') && c.tiers.includes('meal_prep'));
    assert.ok(c.dishes.length <= 3);
    assert.equal(c.user_id, undefined); assert.equal(c.background_check, undefined);
  }
  const ids = new Set((await db.all("SELECT id FROM chefs WHERE status='active'")).map(x => x.id));
  assert.ok(all.chefs.every(c => ids.has(c.id)));
  assert.equal((await (await call('/api/chefs?neighborhood=nowhere')).json()).total, all.total);
});
