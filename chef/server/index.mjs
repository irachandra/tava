// Local entry point: node chef/server/index.mjs
// Env: PORT, DB_FILE, RESET=1, DEMO=1 (fictional account picker; default on for the pilot), BASE_URL, TRUST_PROXY=1, SECURE_COOKIE=1
import {mkdirSync, rmSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {openDb} from './db.mjs';
import {createApp} from './app.mjs';
import {seed} from './seed.mjs';
import {runScheduler, sweepOffers, recomputeStats} from './services.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const file = process.env.DB_FILE || join(here, '..', 'data', 'chef.db');
if (file !== ':memory:') mkdirSync(dirname(file), {recursive: true});
if (process.env.RESET === '1' && file !== ':memory:') for (const f of [file, file + '-wal', file + '-shm']) rmSync(f, {force: true});
const db = openDb(file);
if (seed(db)) console.log('Seeded fictional pilot data.');
recomputeStats(db);
runScheduler(db);
const every = (ms, name, fn) => setInterval(() => { try { fn(); } catch (e) { console.error(name, e); } }, ms).unref();
every(60 * 1000, 'offers', () => sweepOffers(db));
every(60 * 60 * 1000, 'scheduler', () => runScheduler(db));
// A bug in one request must never take the whole service down.
process.on('unhandledRejection', e => console.error('unhandledRejection', e));
process.on('uncaughtException', e => console.error('uncaughtException', e));
const port = Number(process.env.PORT || 8787);
const demo = process.env.DEMO !== '0';
createApp(db, {demo, baseUrl: process.env.BASE_URL || `http://localhost:${port}`, trustProxy: process.env.TRUST_PROXY === '1', secureCookie: process.env.SECURE_COOKIE === '1'})
  .listen(port, '127.0.0.1', () => console.log(`Tidy Chef running at http://localhost:${port}${demo ? ' (demo mode: fictional account picker on)' : ''}`));
