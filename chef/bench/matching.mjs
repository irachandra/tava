// Latency benchmark: GET /matches and a call-out (backup ladder) at growing roster and history sizes.
// Run: node --no-warnings=ExperimentalWarning bench/matching.mjs
import {openDb} from '../server/db.mjs';
import {seed} from '../server/seed.mjs';
import * as S from '../server/services.mjs';
import {randomUUID as id} from 'node:crypto';
import {addDays, localToday} from '../public/domain.mjs';

const NOW = Date.parse('2027-03-01T20:00:00Z');
const sizes = process.argv[2] ? [process.argv[2].split('x').map(Number)] : [[7, 0], [70, 10000], [700, 100000]];
const pct = (xs, p) => xs.sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))];
for (const [chefs, visits] of sizes) {
  const db = openDb(':memory:'); seed(db, NOW);
  const tmpl = db.get("SELECT * FROM chefs WHERE name='Maya Okafor'");
  const hh = db.get('SELECT id FROM households LIMIT 1').id;
  const today = localToday(NOW);
  db.tx(() => {
    const ids = [];
    for (let i = 0; i < chefs; i++) {
      const u = id(), c = id(); ids.push(c);
      db.run("INSERT INTO users(id,name,email,role,created_at) VALUES(?,?,?,'chef','x')", u, 'c' + i, u + '@x.co');
      db.run(`INSERT INTO chefs(id,user_id,name,home_neighborhood,neighborhoods,tiers,diets,allergy_safe,hourly_rate,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,'active','x','x')`,
        c, u, 'c' + i, 'noe-valley', JSON.stringify(tmpl.neighborhoods), JSON.stringify(tmpl.tiers), JSON.stringify(tmpl.diets), JSON.stringify(tmpl.allergy_safe), 4000 + (i % 30) * 100);
      for (let k = 0; k < 6; k++) db.run("INSERT INTO dishes(id,chef_id,name,cuisine,times_cooked,created_at) VALUES(?,?,?,?,?,'x')", id(), c, 'd' + k, ['mexican', 'californian', 'italian'][k % 3], k % 2);
      for (let d = 1; d <= 30; d++) db.run("INSERT INTO availability(id,chef_id,date,start_min,end_min,kind) VALUES(?,?,?,540,1140,?)", id(), c, addDays(today, d), d % 7 === 2 && i % 10 === 0 ? 'standby' : 'work');
    }
    for (let v = 0; v < visits; v++) {
      const c = ids[v % ids.length], vid = id(), future = v % 50 === 0;
      db.run(`INSERT INTO visits(id,household_id,chef_id,original_chef_id,tier,grocery_mode,people,date,start_min,minutes,status,hourly_rate,labor,fee,reliability_fee,grocery_deposit,request_key,created_at,updated_at)
        VALUES(?,?,?,?,'meal_prep','chef_shops',2,?,600,300,?,5000,25000,3750,2000,9000,?,'x','x')`, vid, hh, c, c, future ? addDays(today, 1 + v % 28) : '2026-01-01', future ? 'scheduled' : 'completed', vid);
      db.run("INSERT INTO events(id,visit_id,actor_id,actor_name,kind,message,created_at) VALUES(?,?,'x','x','completed','x','x')", id(), vid);
    }
  });
  S.recomputeStats(db);
  const u = db.get("SELECT * FROM users WHERE email='park.rivera@example.com'");
  const times = [];
  for (let i = 0; i < 20; i++) { const t0 = performance.now(); S.matches(db, u, {days: '2,4', from: '540', to: '780'}, NOW); times.push(performance.now() - t0); }
  const m = S.matches(db, u, {}, NOW);
  // Call-out latency: the visit goes down the ladder (candidate search + first offer).
  const v = S.myVisits(db, u, NOW).find(x => x.plan_id && x.status === 'scheduled');
  const maya = db.get("SELECT u.* FROM users u JOIN chefs c ON c.user_id=u.id WHERE c.name='Maya Okafor'");
  const t1 = performance.now(); S.callOut(db, maya, v.id, {reason: 'bench'}, NOW); const co = performance.now() - t1;
  console.log(`${String(chefs + 7).padStart(4)} chefs, ${String(visits).padStart(6)} visits: /matches p50 ${pct(times, .5).toFixed(1)} ms, p95 ${pct(times, .95).toFixed(1)} ms (${m.total} eligible); call-out ${co.toFixed(1)} ms`);
}
