// SQLite storage. Uses node:sqlite locally; the SQL is plain SQLite so it can move to Cloudflare D1 later.
import {DatabaseSync} from 'node:sqlite';

const SCHEMA = `
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('household','chef','ops')), created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires_at TEXT NOT NULL);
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
  photo TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS dishes (
  id TEXT PRIMARY KEY, chef_id TEXT NOT NULL REFERENCES chefs(id), name TEXT NOT NULL, cuisine TEXT NOT NULL,
  tags TEXT NOT NULL DEFAULT '[]', allergens TEXT NOT NULL DEFAULT '[]', times_cooked INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS dishes_chef ON dishes(chef_id);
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
  next_date TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS plans_household ON plans(household_id);
CREATE TABLE IF NOT EXISTS visits (
  id TEXT PRIMARY KEY, plan_id TEXT REFERENCES plans(id), household_id TEXT NOT NULL REFERENCES households(id),
  chef_id TEXT REFERENCES chefs(id), original_chef_id TEXT NOT NULL REFERENCES chefs(id), backup_chef_id TEXT REFERENCES chefs(id),
  tier TEXT NOT NULL, grocery_mode TEXT NOT NULL, people INTEGER NOT NULL, trial INTEGER NOT NULL DEFAULT 0,
  date TEXT NOT NULL, start_min INTEGER NOT NULL, minutes INTEGER NOT NULL, status TEXT NOT NULL,
  hourly_rate INTEGER NOT NULL, labor INTEGER NOT NULL, fee INTEGER NOT NULL, reliability_fee INTEGER NOT NULL,
  grocery_deposit INTEGER NOT NULL, grocery_actual INTEGER NOT NULL DEFAULT 0,
  menu TEXT NOT NULL DEFAULT '[]', menu_note TEXT NOT NULL DEFAULT '', menu_feedback TEXT NOT NULL DEFAULT '',
  checklist TEXT NOT NULL DEFAULT '{}', coverage TEXT NOT NULL DEFAULT 'none'
    CHECK (coverage IN ('none','covered','fallback_offered','fallback_accepted','refunded')),
  cancel_labor INTEGER NOT NULL DEFAULT 0, cancel_reason TEXT NOT NULL DEFAULT '',
  rating INTEGER, review TEXT NOT NULL DEFAULT '', share_consent INTEGER NOT NULL DEFAULT 0,
  request_key TEXT NOT NULL UNIQUE, version INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS visits_household ON visits(household_id, date);
CREATE INDEX IF NOT EXISTS visits_chef ON visits(chef_id, date);
CREATE UNIQUE INDEX IF NOT EXISTS visits_plan_date ON visits(plan_id, date) WHERE plan_id IS NOT NULL AND status != 'cancelled';
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY, visit_id TEXT NOT NULL REFERENCES visits(id), actor_id TEXT NOT NULL, actor_name TEXT NOT NULL,
  kind TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS events_visit ON events(visit_id, created_at);
CREATE TABLE IF NOT EXISTS receipts (
  id TEXT PRIMARY KEY, visit_id TEXT NOT NULL REFERENCES visits(id), amount INTEGER NOT NULL CHECK (amount > 0),
  store TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS issues (
  id TEXT PRIMARY KEY, visit_id TEXT NOT NULL REFERENCES visits(id),
  kind TEXT NOT NULL CHECK (kind IN ('coverage','quality','allergy','other')),
  status TEXT NOT NULL CHECK (status IN ('open','resolved')), priority TEXT NOT NULL DEFAULT 'normal',
  summary TEXT NOT NULL, owner_name TEXT, resolution TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL, created_at TEXT NOT NULL, resolved_at TEXT, version INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS issues_status ON issues(status, created_at);
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), visit_id TEXT, title TEXT NOT NULL, body TEXT NOT NULL,
  created_at TEXT NOT NULL, read_at TEXT);
CREATE INDEX IF NOT EXISTS notifications_user ON notifications(user_id, created_at);
CREATE TABLE IF NOT EXISTS posts (
  id TEXT PRIMARY KEY, chef_id TEXT NOT NULL REFERENCES chefs(id), visit_id TEXT REFERENCES visits(id),
  dish_id TEXT REFERENCES dishes(id), caption TEXT NOT NULL, photo TEXT NOT NULL DEFAULT '', verified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS posts_created ON posts(created_at);
CREATE TABLE IF NOT EXISTS rate_limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires_at INTEGER NOT NULL);
`;

const JSON_COLUMNS = new Set(['diets', 'allergies', 'cuisines', 'neighborhoods', 'tiers', 'allergy_safe', 'tags', 'allergens', 'menu', 'checklist']);

export function decodeRow(row) {
  if (!row) return row;
  const out = {...row};
  for (const k of Object.keys(out)) if (JSON_COLUMNS.has(k) && typeof out[k] === 'string') out[k] = JSON.parse(out[k]);
  return out;
}

export function openDb(file = ':memory:') {
  const raw = new DatabaseSync(file);
  raw.exec(SCHEMA);
  const db = {
    raw,
    all: (sql, ...args) => raw.prepare(sql).all(...args).map(r => decodeRow({...r})),
    get: (sql, ...args) => { const r = raw.prepare(sql).get(...args); return r ? decodeRow({...r}) : undefined; },
    run: (sql, ...args) => raw.prepare(sql).run(...args),
    // Synchronous transaction: either every statement in fn commits or none does.
    tx(fn) {
      raw.exec('BEGIN IMMEDIATE');
      try { const result = fn(); raw.exec('COMMIT'); return result; }
      catch (e) { raw.exec('ROLLBACK'); throw e; }
    },
    close: () => raw.close(),
  };
  return db;
}
export const j = value => JSON.stringify(value ?? []);
