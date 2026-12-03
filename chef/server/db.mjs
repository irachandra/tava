// SQLite storage (node:sqlite). Plain SQL, versioned with PRAGMA user_version.
// Hot paths use a prepared-statement cache; file databases run in WAL mode.
import {DatabaseSync} from 'node:sqlite';

export const SCHEMA_VERSION = 1;

const VISITS_TABLE = `
CREATE TABLE IF NOT EXISTS visits (
  id TEXT PRIMARY KEY, plan_id TEXT REFERENCES plans(id), household_id TEXT NOT NULL REFERENCES households(id),
  chef_id TEXT REFERENCES chefs(id), original_chef_id TEXT NOT NULL REFERENCES chefs(id), backup_chef_id TEXT REFERENCES chefs(id),
  tier TEXT NOT NULL CHECK (tier IN ('prep','meal_prep','meal_prep_dinner','event')),
  grocery_mode TEXT NOT NULL CHECK (grocery_mode IN ('chef_shops','household_provides')),
  people INTEGER NOT NULL CHECK (people BETWEEN 1 AND 20), trial INTEGER NOT NULL DEFAULT 0,
  date TEXT NOT NULL, start_min INTEGER NOT NULL CHECK (start_min BETWEEN 0 AND 1439), minutes INTEGER NOT NULL CHECK (minutes > 0),
  status TEXT NOT NULL CHECK (status IN ('scheduled','menu_proposed','menu_approved','shopping','cooking','completed','cancelled','uncovered')),
  hourly_rate INTEGER NOT NULL, labor INTEGER NOT NULL CHECK (labor >= 0), fee INTEGER NOT NULL CHECK (fee >= 0),
  reliability_fee INTEGER NOT NULL CHECK (reliability_fee >= 0),
  grocery_deposit INTEGER NOT NULL CHECK (grocery_deposit >= 0), grocery_actual INTEGER NOT NULL DEFAULT 0,
  grocery_cap INTEGER NOT NULL DEFAULT 0, grocery_approved INTEGER NOT NULL DEFAULT 0,
  menu TEXT NOT NULL DEFAULT '[]', menu_note TEXT NOT NULL DEFAULT '', menu_feedback TEXT NOT NULL DEFAULT '',
  checklist TEXT NOT NULL DEFAULT '{}', coverage TEXT NOT NULL DEFAULT 'none'
    CHECK (coverage IN ('none','offered','covered','fallback_offered','fallback_accepted','refunded')),
  covering_rate INTEGER, absorbed INTEGER NOT NULL DEFAULT 0, covered_at TEXT,
  cancel_labor INTEGER NOT NULL DEFAULT 0, cancel_reason TEXT NOT NULL DEFAULT '',
  rating INTEGER CHECK (rating IS NULL OR rating BETWEEN 1 AND 5), review TEXT NOT NULL DEFAULT '', share_consent INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT,
  request_key TEXT NOT NULL UNIQUE, version INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);`;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('household','chef','ops')), created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
CREATE TABLE IF NOT EXISTS login_tokens (
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires_at TEXT NOT NULL, used_at TEXT);
CREATE TABLE IF NOT EXISTS households (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL UNIQUE REFERENCES users(id), name TEXT NOT NULL,
  neighborhood TEXT NOT NULL, address TEXT NOT NULL DEFAULT '', people INTEGER NOT NULL,
  diets TEXT NOT NULL DEFAULT '[]', allergies TEXT NOT NULL DEFAULT '[]', cuisines TEXT NOT NULL DEFAULT '[]',
  dislikes TEXT NOT NULL DEFAULT '', kitchen_notes TEXT NOT NULL DEFAULT '', access_notes TEXT NOT NULL DEFAULT '',
  budget INTEGER NOT NULL DEFAULT 0, tier TEXT NOT NULL DEFAULT 'meal_prep', grocery_mode TEXT NOT NULL DEFAULT 'chef_shops',
  version INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS waitlist (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), neighborhood TEXT NOT NULL, created_at TEXT NOT NULL,
  UNIQUE(user_id, neighborhood));
CREATE TABLE IF NOT EXISTS playbook (
  id TEXT PRIMARY KEY, household_id TEXT NOT NULL REFERENCES households(id),
  kind TEXT NOT NULL CHECK (kind IN ('favorite','avoid','note')), text TEXT NOT NULL,
  author_id TEXT NOT NULL, author_name TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS playbook_household ON playbook(household_id, created_at);
CREATE TABLE IF NOT EXISTS chefs (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL UNIQUE REFERENCES users(id), name TEXT NOT NULL, bio TEXT NOT NULL DEFAULT '',
  home_neighborhood TEXT NOT NULL, neighborhoods TEXT NOT NULL DEFAULT '[]', tiers TEXT NOT NULL DEFAULT '[]',
  diets TEXT NOT NULL DEFAULT '[]', allergy_safe TEXT NOT NULL DEFAULT '[]', hourly_rate INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending','active','paused')),
  background_check TEXT NOT NULL DEFAULT 'pending', tasting_passed INTEGER NOT NULL DEFAULT 0, food_handler INTEGER NOT NULL DEFAULT 0,
  pending_changes TEXT NOT NULL DEFAULT '{}',
  photo TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS chefs_status ON chefs(status);
CREATE TABLE IF NOT EXISTS chef_stats (
  chef_id TEXT PRIMARY KEY REFERENCES chefs(id), completed INTEGER NOT NULL DEFAULT 0, call_outs INTEGER NOT NULL DEFAULT 0,
  gaps INTEGER NOT NULL DEFAULT 0, rating_sum INTEGER NOT NULL DEFAULT 0, rating_n INTEGER NOT NULL DEFAULT 0,
  repeat_households INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS dishes (
  id TEXT PRIMARY KEY, chef_id TEXT NOT NULL REFERENCES chefs(id), name TEXT NOT NULL, cuisine TEXT NOT NULL,
  tags TEXT NOT NULL DEFAULT '[]', allergens TEXT NOT NULL DEFAULT '[]', times_cooked INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS dishes_chef ON dishes(chef_id, active);
CREATE TABLE IF NOT EXISTS availability (
  id TEXT PRIMARY KEY, chef_id TEXT NOT NULL REFERENCES chefs(id), date TEXT NOT NULL,
  start_min INTEGER NOT NULL, end_min INTEGER NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('work','standby')),
  active INTEGER NOT NULL DEFAULT 1, CHECK (start_min >= 0 AND end_min <= 1440 AND end_min > start_min));
CREATE INDEX IF NOT EXISTS availability_chef_date ON availability(chef_id, date);
CREATE INDEX IF NOT EXISTS availability_date_kind ON availability(date, kind);
CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY, household_id TEXT NOT NULL REFERENCES households(id), chef_id TEXT NOT NULL REFERENCES chefs(id),
  backup_chef_id TEXT REFERENCES chefs(id), tier TEXT NOT NULL, grocery_mode TEXT NOT NULL, people INTEGER NOT NULL,
  weekday INTEGER NOT NULL, start_min INTEGER NOT NULL, cadence TEXT NOT NULL CHECK (cadence IN ('weekly','biweekly')),
  reliability INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL CHECK (status IN ('active','paused','ended')),
  hourly_rate INTEGER NOT NULL DEFAULT 0, anchor_date TEXT NOT NULL DEFAULT '',
  next_date TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS plans_household ON plans(household_id);
CREATE INDEX IF NOT EXISTS plans_status ON plans(status);
${VISITS_TABLE}
CREATE INDEX IF NOT EXISTS visits_household ON visits(household_id, date);
CREATE INDEX IF NOT EXISTS visits_chef ON visits(chef_id, date);
CREATE INDEX IF NOT EXISTS visits_date_status ON visits(date, status);
CREATE INDEX IF NOT EXISTS visits_status ON visits(status);
CREATE UNIQUE INDEX IF NOT EXISTS visits_plan_date ON visits(plan_id, date) WHERE plan_id IS NOT NULL AND status != 'cancelled';
CREATE TABLE IF NOT EXISTS cover_offers (
  id TEXT PRIMARY KEY, visit_id TEXT NOT NULL REFERENCES visits(id), chef_id TEXT NOT NULL REFERENCES chefs(id),
  rung TEXT NOT NULL, round INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL CHECK (status IN ('offered','accepted','declined','expired','withdrawn')),
  expires_at TEXT NOT NULL, created_at TEXT NOT NULL, responded_at TEXT);
CREATE INDEX IF NOT EXISTS cover_offers_visit ON cover_offers(visit_id, status);
CREATE INDEX IF NOT EXISTS cover_offers_chef ON cover_offers(chef_id, status);
CREATE INDEX IF NOT EXISTS cover_offers_expiry ON cover_offers(status, expires_at);
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY, visit_id TEXT NOT NULL REFERENCES visits(id), actor_id TEXT NOT NULL, actor_name TEXT NOT NULL,
  kind TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS events_visit ON events(visit_id, created_at);
CREATE INDEX IF NOT EXISTS events_kind ON events(kind, actor_id);
CREATE TABLE IF NOT EXISTS receipts (
  id TEXT PRIMARY KEY, visit_id TEXT NOT NULL REFERENCES visits(id), amount INTEGER NOT NULL CHECK (amount > 0),
  store TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS receipts_visit ON receipts(visit_id);
CREATE TABLE IF NOT EXISTS issues (
  id TEXT PRIMARY KEY, visit_id TEXT NOT NULL REFERENCES visits(id),
  kind TEXT NOT NULL CHECK (kind IN ('coverage','quality','allergy','other')),
  status TEXT NOT NULL CHECK (status IN ('open','resolved')), priority TEXT NOT NULL DEFAULT 'normal',
  summary TEXT NOT NULL, owner_name TEXT, resolution TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL, created_at TEXT NOT NULL, resolved_at TEXT, version INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS issues_status ON issues(status, created_at);
CREATE INDEX IF NOT EXISTS issues_visit ON issues(visit_id);
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), visit_id TEXT, title TEXT NOT NULL, body TEXT NOT NULL,
  created_at TEXT NOT NULL, read_at TEXT);
CREATE INDEX IF NOT EXISTS notifications_user ON notifications(user_id, created_at);
CREATE INDEX IF NOT EXISTS notifications_unread ON notifications(user_id, read_at);
CREATE TABLE IF NOT EXISTS posts (
  id TEXT PRIMARY KEY, chef_id TEXT NOT NULL REFERENCES chefs(id), visit_id TEXT REFERENCES visits(id),
  dish_id TEXT REFERENCES dishes(id), caption TEXT NOT NULL, photo TEXT NOT NULL DEFAULT '', verified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS posts_created ON posts(verified, created_at);
CREATE INDEX IF NOT EXISTS posts_chef ON posts(chef_id, created_at);
CREATE TABLE IF NOT EXISTS rate_limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires_at INTEGER NOT NULL);
-- Roster version: bumped by triggers on any change to chefs, dishes or chef_stats, so the in-memory matching
-- cache can never serve stale data no matter which code path wrote.
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value INTEGER NOT NULL);
INSERT OR IGNORE INTO meta(key, value) VALUES('roster', 0);
${['chefs', 'dishes', 'chef_stats'].flatMap(t => ['INSERT', 'UPDATE', 'DELETE'].map(op =>
  `CREATE TRIGGER IF NOT EXISTS roster_${t}_${op.toLowerCase()} AFTER ${op} ON ${t} BEGIN UPDATE meta SET value=value+1 WHERE key='roster'; END;`)).join('\n')}
`;

// v0 (commit 633fa4c) -> v1. Rebuilds visits so the new CHECK constraints and columns apply to existing rows.
function migrateV0(raw) {
  const cols = t => raw.prepare(`PRAGMA table_info(${t})`).all().map(c => c.name);
  const addCol = (t, def) => { if (!cols(t).includes(def.split(' ')[0])) raw.exec(`ALTER TABLE ${t} ADD COLUMN ${def}`); };
  raw.exec('PRAGMA foreign_keys = OFF');
  raw.exec('BEGIN IMMEDIATE');
  try {
    addCol('chefs', "pending_changes TEXT NOT NULL DEFAULT '{}'");
    addCol('plans', 'hourly_rate INTEGER NOT NULL DEFAULT 0');
    addCol('plans', "anchor_date TEXT NOT NULL DEFAULT ''");
    raw.exec(`UPDATE plans SET hourly_rate=(SELECT hourly_rate FROM chefs WHERE chefs.id=plans.chef_id) WHERE hourly_rate=0`);
    raw.exec(`UPDATE plans SET anchor_date=next_date WHERE anchor_date=''`);
    // SQLite's recommended table rebuild: create new, copy, drop old, rename new. Renaming the *old* table instead
    // would make SQLite repoint other tables' foreign keys at it.
    const old = cols('visits');
    raw.exec(VISITS_TABLE.replace('IF NOT EXISTS visits (', 'visits_v1 ('));
    const shared = old.filter(c => cols('visits_v1').includes(c)).join(',');
    raw.exec(`INSERT INTO visits_v1(${shared}) SELECT ${shared} FROM visits`);
    raw.exec('DROP TABLE visits');
    raw.exec('ALTER TABLE visits_v1 RENAME TO visits');
    if (raw.prepare('PRAGMA foreign_key_check').all().length) throw new Error('Migration v1 broke foreign keys; rolled back.');
    raw.exec(`UPDATE visits SET grocery_cap=CAST(grocery_deposit*1.2 AS INTEGER) WHERE grocery_cap=0`);
    raw.exec(`UPDATE visits SET completed_at=updated_at WHERE status='completed' AND completed_at IS NULL`);
    raw.exec('COMMIT');
  } catch (e) { raw.exec('ROLLBACK'); throw e; }
  finally { raw.exec('PRAGMA foreign_keys = ON'); }
}

const JSON_COLUMNS = new Set(['diets', 'allergies', 'cuisines', 'neighborhoods', 'tiers', 'allergy_safe', 'tags', 'allergens', 'menu', 'checklist', 'pending_changes']);

export function decodeRow(row) {
  if (!row) return row;
  const out = {...row};
  for (const k of Object.keys(out)) if (JSON_COLUMNS.has(k) && typeof out[k] === 'string') out[k] = JSON.parse(out[k]);
  return out;
}

export function openDb(file = ':memory:') {
  const raw = new DatabaseSync(file);
  if (file !== ':memory:') { raw.exec('PRAGMA journal_mode = WAL'); raw.exec('PRAGMA synchronous = NORMAL'); raw.exec('PRAGMA busy_timeout = 5000'); }
  raw.exec('PRAGMA foreign_keys = ON');
  const version = raw.prepare('PRAGMA user_version').get().user_version;
  const hasVisits = raw.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='visits'").get();
  if (version === 0 && hasVisits) migrateV0(raw);
  raw.exec(SCHEMA);
  raw.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);

  const cache = new Map();
  const stmt = sql => { let s = cache.get(sql); if (!s) { s = raw.prepare(sql); cache.set(sql, s); } return s; };
  let depth = 0;
  const db = {
    raw,
    all: (sql, ...args) => stmt(sql).all(...args).map(r => decodeRow({...r})),
    get: (sql, ...args) => { const r = stmt(sql).get(...args); return r ? decodeRow({...r}) : undefined; },
    run: (sql, ...args) => stmt(sql).run(...args),
    // Rows as returned by SQLite, no copying or JSON decoding: for hot paths that read plain columns.
    lean: (sql, ...args) => stmt(sql).all(...args),
    // Synchronous transaction; nested calls join the outer one.
    tx(fn) {
      if (depth > 0) return fn();
      raw.exec('BEGIN IMMEDIATE'); depth++;
      try { const result = fn(); raw.exec('COMMIT'); return result; }
      catch (e) { raw.exec('ROLLBACK'); throw e; }
      finally { depth--; }
    },
    close: () => raw.close(),
  };
  return db;
}
export const j = value => JSON.stringify(value ?? []);
