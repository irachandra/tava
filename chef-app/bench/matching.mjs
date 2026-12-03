// CPU per request for the heaviest endpoints, measured the way Workers bill it: process CPU of the app side
// only (the database runs in another process). Workers' free plan allows 10 ms CPU per request.
//   npm run db -- --fresh   (in another terminal)   then   npm run bench
import {openPostgres} from '../lib/server/db.mjs';
import * as S from '../lib/server/services.mjs';
import {localToday, addDays, NEIGHBORHOODS, CUISINES, DIETS} from '../lib/domain.mjs';

const URL = process.env.DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:54329/postgres';
const CHEFS = Number(process.env.CHEFS || 300);
const db = await openPostgres(URL, {max: 1, cacheKey: 'bench'});
const now = Date.now(), today = localToday(now), t = new Date(now).toISOString();
const hoods = Object.keys(NEIGHBORHOODS).slice(0, 4);

const existing = (await db.get("SELECT COUNT(*) n FROM chefs WHERE name LIKE 'Bench %'")).n;
if (existing < CHEFS) {
  console.log(`adding ${CHEFS - existing} bench chefs…`);
  await db.tx(async () => {
    for (let i = existing; i < CHEFS; i++) {
      const uid = crypto.randomUUID(), cid = crypto.randomUUID();
      await db.run("INSERT INTO users(id,name,email,role,created_at) VALUES(?,?,?,'chef',?)", uid, `Bench ${i}`, `bench${i}@example.com`, t);
      await db.run(`INSERT INTO chefs(id,user_id,name,bio,home_neighborhood,neighborhoods,tiers,diets,allergy_safe,hourly_rate,status,background_check,tasting_passed,food_handler,created_at,updated_at)
        VALUES(?,?,?,?,?,?::jsonb,?::jsonb,?::jsonb,?::jsonb,?,'active','clear',1,1,?,?)`, cid, uid, `Bench ${i}`, 'Bench chef', hoods[i % 4], JSON.stringify(hoods),
        JSON.stringify(['prep', 'meal_prep', 'meal_prep_dinner', 'event']), JSON.stringify(DIETS.slice(0, 3)), JSON.stringify(['peanuts', 'tree nuts', 'sesame', 'shellfish']), 4000 + (i % 30) * 100, t, t);
      for (let d = 0; d < 8; d++) await db.run('INSERT INTO dishes(id,chef_id,name,cuisine,tags,allergens,created_at,times_cooked) VALUES(?,?,?,?,?::jsonb,?::jsonb,?,?)',
        crypto.randomUUID(), cid, `Dish ${i}-${d}`, CUISINES[(i + d) % CUISINES.length], JSON.stringify(DIETS.slice(0, d % 3)), '[]', t, d % 3);
      for (let d = 1; d <= 21; d++) await db.run("INSERT INTO availability(id,chef_id,date,start_min,end_min,kind) VALUES(?,?,?,540,1140,'work')", crypto.randomUUID(), cid, addDays(today, d));
    }
  });
}
const user = await db.get("SELECT * FROM users WHERE email='park.rivera@example.com'");
const chef = await db.get("SELECT u.* FROM users u JOIN chefs c ON c.user_id=u.id WHERE c.name='Maya Okafor'");
async function measure(label, fn, n = 60) {
  await fn(); // warm: roster cache, JIT
  const cpu = [], wall = [];
  for (let i = 0; i < n; i++) {
    const c0 = process.cpuUsage(), w0 = performance.now();
    await fn();
    const c = process.cpuUsage(c0); cpu.push((c.user + c.system) / 1000); wall.push(performance.now() - w0);
  }
  const p = (a, q) => a.sort((x, y) => x - y)[Math.floor(q * (a.length - 1))].toFixed(2);
  console.log(`${label.padEnd(38)} CPU p50 ${p(cpu, .5)} ms  p95 ${p(cpu, .95)} ms   wall p50 ${p(wall, .5)} ms`);
}
console.log(`roster: ${(await db.get("SELECT COUNT(*) n FROM chefs WHERE status='active'")).n} active chefs`);
await measure('matches (no preferences)', () => S.matches(db, user, {}, now));
await measure('matches (Tue/Thu mornings)', () => S.matches(db, user, {days: '2,4', from: '540', to: '720'}, now));
await measure('bootstrap (household)', () => S.bootstrap(db, user, now));
await measure('bootstrap (chef)', () => S.bootstrap(db, chef, now));
db.cache.roster = null;
await measure('matches, roster cache cold', async () => { db.cache.roster = null; await S.matches(db, user, {}, now); }, 10);
await db.close();
