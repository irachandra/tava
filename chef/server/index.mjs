// Local entry point: node chef/server/index.mjs  (PORT, DB_FILE, RESET=1 are optional)
import {mkdirSync, rmSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {openDb} from './db.mjs';
import {createApp} from './app.mjs';
import {seed} from './seed.mjs';
import {runScheduler} from './services.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const file = process.env.DB_FILE || join(here, '..', 'data', 'chef.db');
if (file !== ':memory:') mkdirSync(dirname(file), {recursive: true});
if (process.env.RESET === '1' && file !== ':memory:') rmSync(file, {force: true});
const db = openDb(file);
if (seed(db)) console.log('Seeded fictional pilot data.');
runScheduler(db);
setInterval(() => { try { runScheduler(db); } catch (e) { console.error('scheduler', e); } }, 60 * 60 * 1000).unref();
const port = Number(process.env.PORT || 8787);
createApp(db).listen(port, '127.0.0.1', () => console.log(`Tidy Chef running at http://localhost:${port}`));
