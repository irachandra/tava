// Each test gets its own Postgres (PGlite) cloned from one seeded template, so tests stay isolated and fast.
// TEST_DRIVER=postgres runs the same tests through postgres.js over a socket: the driver used in production.
import {PGLiteSocketServer} from '@electric-sql/pglite-socket';
import {openPglite, openPostgres} from '../lib/server/db.mjs';
import {seed} from '../lib/server/seed.mjs';

const templates = new Map();
let port = 55400;
export async function freshDb(now, {seeded = true} = {}) {
  const key = seeded ? `seed:${now}` : 'empty';
  if (!templates.has(key)) templates.set(key, (async () => {
    const db = await openPglite();
    if (seeded) await seed(db, now);
    const dump = await db.pglite.dumpDataDir('none');
    await db.close();
    return dump;
  })());
  const local = await openPglite({loadDataDir: await templates.get(key), schema: false});
  if (process.env.TEST_DRIVER !== 'postgres') return local;
  const p = port++;
  const server = new PGLiteSocketServer({db: local.pglite, port: p, host: '127.0.0.1'});
  await server.start();
  const db = await openPostgres(`postgres://postgres@127.0.0.1:${p}/postgres`, {max: 1, cacheKey: 'test-' + p});
  db.pglite = local.pglite;
  const close = db.close;
  db.close = async () => { await close(); await server.stop(); await local.close(); };
  return db;
}
