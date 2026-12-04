// Local Postgres for development: PGlite (real Postgres compiled to WebAssembly) behind a TCP socket,
// seeded with the demo data. `npm run dev` reaches it through the Hyperdrive binding's local connection string.
//   npm run db            keep data in ./data/pg between runs
//   npm run db -- --fresh start from a newly seeded database
import {mkdirSync, rmSync} from 'node:fs';
import {PGLiteSocketServer} from '@electric-sql/pglite-socket';
import {openPglite} from '../lib/server/db.mjs';
import {seed} from '../lib/server/seed.mjs';

const dataDir = new URL('../data/pg', import.meta.url).pathname;
const port = Number(process.env.PGPORT || 54329);
if (process.argv.includes('--fresh')) rmSync(dataDir, {recursive: true, force: true});
mkdirSync(dataDir, {recursive: true});   // a fresh clone has no data/ folder yet
const db = await openPglite({dataDir});
const seeded = await seed(db);
const server = new PGLiteSocketServer({db: db.pglite, port, host: '127.0.0.1'});
await server.start();
console.log(`Postgres (PGlite) on postgres://postgres:postgres@127.0.0.1:${port}/postgres${seeded ? ' — seeded demo data' : ''}`);
const stop = async () => { await server.stop(); await db.close(); process.exit(0); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
