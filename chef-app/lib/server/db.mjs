// Postgres access with one small interface for the services: get / all / lean / run / tx.
// Production: postgres.js over Cloudflare Hyperdrive (Supabase). Tests and local dev: PGlite (Postgres in WebAssembly).
// SQL is written with `?` placeholders; they become $1..$n here. Queries made inside tx() run on that
// transaction's connection automatically (AsyncLocalStorage), so helpers never need a separate handle.
import {AsyncLocalStorage} from 'node:async_hooks';
import {AppError} from '../domain.mjs';

const converted = new Map();
export function toPg(text) {
  let out = converted.get(text);
  if (out) return out;
  let n = 0, quote = null; out = '';
  for (const ch of text) {
    if (quote) { out += ch; if (ch === quote) quote = null; }
    else if (ch === "'" || ch === '"') { quote = ch; out += ch; }
    else if (ch === '?') out += '$' + (++n);
    else out += ch;
  }
  converted.set(text, out);
  return out;
}

// Database errors the product explains in words. Everything else stays a 500.
function mapError(e) {
  if (e instanceof AppError) return e;
  if (e?.code === '23P01') return new AppError('That time overlaps another visit. Choose another opening.', 409);
  if (e?.code === '23505') return new AppError('That was just saved by another request. Refresh and try again.', 409);
  return e;
}

// Per-database caches (the matching roster) live as long as the process or Worker isolate.
const caches = new Map();

function createDb(backend, cacheKey) {
  const store = new AsyncLocalStorage();
  const query = async (text, args) => {
    const conn = store.getStore() || backend.root;
    try { return await backend.query(conn, toPg(text), args.map(a => a === undefined ? null : a)); }
    catch (e) { throw mapError(e); }
  };
  if (!caches.has(cacheKey)) caches.set(cacheKey, {});
  return {
    cache: caches.get(cacheKey),
    get: async (text, ...args) => (await query(text, args)).rows[0],
    all: async (text, ...args) => (await query(text, args)).rows,
    lean: async (text, ...args) => (await query(text, args)).rows,
    run: async (text, ...args) => ({changes: (await query(text, args)).count}),
    // One transaction; nested calls join the outer one.
    async tx(fn) {
      if (store.getStore()) return fn();
      try { return await backend.transaction(conn => store.run(conn, fn)); }
      catch (e) { throw mapError(e); }
    },
    exec: text => backend.exec(store.getStore() || backend.root, text),
    close: () => backend.close(),
  };
}

// --- postgres.js (production and local dev against a Postgres URL) ---
const PG_TYPES = {
  bigint: {to: 20, from: [20], serialize: x => String(x), parse: x => Number(x)},
  numeric: {to: 1700, from: [1700], serialize: x => String(x), parse: x => Number(x)},
  // fetch_types:false (no catalog round trip per connection) means json/jsonb must be parsed explicitly.
  json: {to: 3802, from: [114, 3802], serialize: x => typeof x === 'string' ? x : JSON.stringify(x), parse: x => JSON.parse(x)},
};
export async function openPostgres(url, {max = 5, cacheKey = url} = {}) {
  const {default: postgres} = await import('postgres');
  // prepare:false: Hyperdrive pools in transaction mode, where named prepared statements are not supported.
  const sql = postgres(url, {max, prepare: false, fetch_types: false, types: PG_TYPES, onnotice: () => {}, idle_timeout: 20});
  return createDb({
    root: sql,
    query: async (conn, text, args) => { const r = await conn.unsafe(text, args); return {rows: [...r], count: r.count}; },
    transaction: fn => sql.begin(t => fn(t)),
    exec: (conn, text) => conn.unsafe(text).simple(),
    close: () => sql.end({timeout: 5}),
  }, cacheKey);
}

// --- PGlite (tests, benchmarks, local dev server) ---
let counter = 0;
export async function openPglite({schema = true, loadDataDir, dataDir} = {}) {
  const {PGlite, types} = await import('@electric-sql/pglite');
  const {btree_gist} = await import('@electric-sql/pglite/contrib/btree_gist');
  const pg = await PGlite.create({dataDir, loadDataDir, extensions: {btree_gist}, parsers: {[types.INT8]: Number, [types.NUMERIC]: Number}});
  const db = createDb({
    root: pg,
    query: async (conn, text, args) => { const r = await conn.query(text, args); return {rows: r.rows, count: r.affectedRows ?? 0}; },
    transaction: fn => pg.transaction(t => fn(t)),
    exec: (conn, text) => conn.exec(text),
    close: () => pg.close(),
  }, 'pglite-' + (++counter));
  db.pglite = pg;
  if (schema) await migrate(db);
  return db;
}

export async function schemaSql() {
  const {readFile} = await import('node:fs/promises');
  return readFile(new URL('./schema.sql', import.meta.url), 'utf8');
}
export async function migrate(db) {
  const {readFile} = await import('node:fs/promises');
  const migrations = [
    ['0001', await schemaSql()],
    ['0002', await readFile(new URL('./migrations/0002_booking_and_delivery.sql', import.meta.url), 'utf8')],
  ];
  await db.tx(async () => {
    await db.run('SELECT pg_advisory_xact_lock(74462001)');
    await db.run('CREATE TABLE IF NOT EXISTS tava_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    await db.run('ALTER TABLE tava_migrations ENABLE ROW LEVEL SECURITY');
    for (const [version, sql] of migrations) {
      if (await db.get('SELECT version FROM tava_migrations WHERE version=?', version)) continue;
      await db.exec(sql);
      await db.run('INSERT INTO tava_migrations(version) VALUES(?)', version);
    }
  });
}

export const j = value => JSON.stringify(value ?? []);
