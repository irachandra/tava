-- Tava schema, version 1 (Postgres 15+; Supabase or PGlite).
-- Times are ISO-8601 UTC text; dates are SF-local 'YYYY-MM-DD'; money is integer cents.
-- slot_start = days since 2000-01-01 (local) * 1440 + start_min, so overlaps are plain integer ranges.

CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE IF NOT EXISTS schema_version (version integer PRIMARY KEY, applied_at text NOT NULL);

CREATE TABLE IF NOT EXISTS users (
  id text PRIMARY KEY, name text NOT NULL, email text NOT NULL UNIQUE,
  role text NOT NULL CHECK (role IN ('household','chef','ops')), created_at text NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
  token text PRIMARY KEY, user_id text NOT NULL REFERENCES users(id), expires_at text NOT NULL);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
CREATE TABLE IF NOT EXISTS login_tokens (
  token_hash text PRIMARY KEY, user_id text NOT NULL REFERENCES users(id), expires_at text NOT NULL, used_at text);
CREATE TABLE IF NOT EXISTS households (
  id text PRIMARY KEY, user_id text NOT NULL UNIQUE REFERENCES users(id), name text NOT NULL,
  neighborhood text NOT NULL, address text NOT NULL DEFAULT '', people integer NOT NULL,
  diets jsonb NOT NULL DEFAULT '[]', allergies jsonb NOT NULL DEFAULT '[]', cuisines jsonb NOT NULL DEFAULT '[]',
  dislikes text NOT NULL DEFAULT '', kitchen_notes text NOT NULL DEFAULT '', access_notes text NOT NULL DEFAULT '',
  budget integer NOT NULL DEFAULT 0, tier text NOT NULL DEFAULT 'meal_prep', grocery_mode text NOT NULL DEFAULT 'chef_shops',
  version integer NOT NULL DEFAULT 0, created_at text NOT NULL, updated_at text NOT NULL);
ALTER TABLE households ADD COLUMN IF NOT EXISTS goals jsonb NOT NULL DEFAULT '[]';
CREATE TABLE IF NOT EXISTS waitlist (
  id text PRIMARY KEY, user_id text NOT NULL REFERENCES users(id), neighborhood text NOT NULL, created_at text NOT NULL,
  UNIQUE(user_id, neighborhood));
CREATE TABLE IF NOT EXISTS playbook (
  id text PRIMARY KEY, household_id text NOT NULL REFERENCES households(id),
  kind text NOT NULL CHECK (kind IN ('favorite','avoid','note')), text text NOT NULL,
  author_id text NOT NULL, author_name text NOT NULL, created_at text NOT NULL);
CREATE INDEX IF NOT EXISTS playbook_household ON playbook(household_id, created_at);
CREATE TABLE IF NOT EXISTS chefs (
  id text PRIMARY KEY, user_id text NOT NULL UNIQUE REFERENCES users(id), name text NOT NULL, bio text NOT NULL DEFAULT '',
  home_neighborhood text NOT NULL, neighborhoods jsonb NOT NULL DEFAULT '[]', tiers jsonb NOT NULL DEFAULT '[]',
  diets jsonb NOT NULL DEFAULT '[]', allergy_safe jsonb NOT NULL DEFAULT '[]', hourly_rate integer NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending','active','paused')),
  background_check text NOT NULL DEFAULT 'pending', tasting_passed integer NOT NULL DEFAULT 0, food_handler integer NOT NULL DEFAULT 0,
  pending_changes jsonb NOT NULL DEFAULT '{}',
  photo text NOT NULL DEFAULT '', version integer NOT NULL DEFAULT 0, created_at text NOT NULL, updated_at text NOT NULL);
CREATE INDEX IF NOT EXISTS chefs_status ON chefs(status);
CREATE TABLE IF NOT EXISTS chef_stats (
  chef_id text PRIMARY KEY REFERENCES chefs(id), completed integer NOT NULL DEFAULT 0, call_outs integer NOT NULL DEFAULT 0,
  gaps integer NOT NULL DEFAULT 0, rating_sum integer NOT NULL DEFAULT 0, rating_n integer NOT NULL DEFAULT 0,
  repeat_households integer NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS dishes (
  id text PRIMARY KEY, chef_id text NOT NULL REFERENCES chefs(id), name text NOT NULL, cuisine text NOT NULL,
  tags jsonb NOT NULL DEFAULT '[]', allergens jsonb NOT NULL DEFAULT '[]', times_cooked integer NOT NULL DEFAULT 0,
  active integer NOT NULL DEFAULT 1, created_at text NOT NULL);
CREATE INDEX IF NOT EXISTS dishes_chef ON dishes(chef_id, active);
CREATE TABLE IF NOT EXISTS availability (
  id text PRIMARY KEY, chef_id text NOT NULL REFERENCES chefs(id), date text NOT NULL,
  start_min integer NOT NULL, end_min integer NOT NULL, kind text NOT NULL CHECK (kind IN ('work','standby')),
  active integer NOT NULL DEFAULT 1, CHECK (start_min >= 0 AND end_min <= 1440 AND end_min > start_min));
CREATE INDEX IF NOT EXISTS availability_chef_date ON availability(chef_id, date);
CREATE INDEX IF NOT EXISTS availability_date_kind ON availability(date, kind);
CREATE TABLE IF NOT EXISTS plans (
  id text PRIMARY KEY, household_id text NOT NULL REFERENCES households(id), chef_id text NOT NULL REFERENCES chefs(id),
  backup_chef_id text REFERENCES chefs(id), tier text NOT NULL, grocery_mode text NOT NULL, people integer NOT NULL,
  weekday integer NOT NULL, start_min integer NOT NULL, cadence text NOT NULL CHECK (cadence IN ('weekly','biweekly')),
  reliability integer NOT NULL DEFAULT 1, status text NOT NULL CHECK (status IN ('active','paused','ended')),
  hourly_rate integer NOT NULL DEFAULT 0, anchor_date text NOT NULL DEFAULT '',
  next_date text NOT NULL, version integer NOT NULL DEFAULT 0, created_at text NOT NULL, updated_at text NOT NULL);
CREATE INDEX IF NOT EXISTS plans_household ON plans(household_id);
CREATE INDEX IF NOT EXISTS plans_status ON plans(status);
CREATE TABLE IF NOT EXISTS visits (
  id text PRIMARY KEY, plan_id text REFERENCES plans(id), household_id text NOT NULL REFERENCES households(id),
  chef_id text REFERENCES chefs(id), original_chef_id text NOT NULL REFERENCES chefs(id), backup_chef_id text REFERENCES chefs(id),
  tier text NOT NULL CHECK (tier IN ('prep','meal_prep','meal_prep_dinner','event')),
  grocery_mode text NOT NULL CHECK (grocery_mode IN ('chef_shops','household_provides')),
  people integer NOT NULL CHECK (people BETWEEN 1 AND 20), trial integer NOT NULL DEFAULT 0,
  date text NOT NULL, start_min integer NOT NULL CHECK (start_min BETWEEN 0 AND 1439), minutes integer NOT NULL CHECK (minutes > 0),
  slot_start integer NOT NULL,
  status text NOT NULL CHECK (status IN ('scheduled','menu_proposed','menu_approved','shopping','cooking','completed','cancelled','uncovered')),
  hourly_rate integer NOT NULL, labor integer NOT NULL CHECK (labor >= 0), fee integer NOT NULL CHECK (fee >= 0),
  reliability_fee integer NOT NULL CHECK (reliability_fee >= 0),
  grocery_deposit integer NOT NULL CHECK (grocery_deposit >= 0), grocery_actual integer NOT NULL DEFAULT 0,
  grocery_cap integer NOT NULL DEFAULT 0, grocery_approved integer NOT NULL DEFAULT 0,
  menu jsonb NOT NULL DEFAULT '[]', menu_note text NOT NULL DEFAULT '', menu_feedback text NOT NULL DEFAULT '',
  checklist jsonb NOT NULL DEFAULT '{}', coverage text NOT NULL DEFAULT 'none'
    CHECK (coverage IN ('none','offered','covered','fallback_offered','fallback_accepted','refunded')),
  covering_rate integer, absorbed integer NOT NULL DEFAULT 0, covered_at text,
  cancel_labor integer NOT NULL DEFAULT 0, cancel_reason text NOT NULL DEFAULT '',
  rating integer CHECK (rating IS NULL OR rating BETWEEN 1 AND 5), review text NOT NULL DEFAULT '', share_consent integer NOT NULL DEFAULT 0,
  completed_at text,
  request_key text NOT NULL UNIQUE, version integer NOT NULL DEFAULT 0, created_at text NOT NULL, updated_at text NOT NULL,
  -- A chef can't be in two kitchens at once, including 30 minutes of travel either side.
  CONSTRAINT visits_chef_no_overlap EXCLUDE USING gist (chef_id WITH =, int4range(slot_start, slot_start + minutes + 30) WITH &&)
    WHERE (chef_id IS NOT NULL AND status IN ('scheduled','menu_proposed','menu_approved','shopping','cooking')),
  -- A household can't have two visits at once.
  CONSTRAINT visits_household_no_overlap EXCLUDE USING gist (household_id WITH =, int4range(slot_start, slot_start + minutes) WITH &&)
    WHERE (status IN ('scheduled','menu_proposed','menu_approved','shopping','cooking','uncovered')));
CREATE INDEX IF NOT EXISTS visits_household ON visits(household_id, date);
CREATE INDEX IF NOT EXISTS visits_chef ON visits(chef_id, date);
CREATE INDEX IF NOT EXISTS visits_date_status ON visits(date, status);
CREATE INDEX IF NOT EXISTS visits_status ON visits(status);
CREATE UNIQUE INDEX IF NOT EXISTS visits_plan_date ON visits(plan_id, date) WHERE plan_id IS NOT NULL AND status <> 'cancelled';
CREATE TABLE IF NOT EXISTS cover_offers (
  id text PRIMARY KEY, visit_id text NOT NULL REFERENCES visits(id), chef_id text NOT NULL REFERENCES chefs(id),
  rung text NOT NULL, round integer NOT NULL DEFAULT 1,
  status text NOT NULL CHECK (status IN ('offered','accepted','declined','expired','withdrawn')),
  expires_at text NOT NULL, created_at text NOT NULL, responded_at text);
CREATE INDEX IF NOT EXISTS cover_offers_visit ON cover_offers(visit_id, status);
CREATE INDEX IF NOT EXISTS cover_offers_chef ON cover_offers(chef_id, status);
CREATE INDEX IF NOT EXISTS cover_offers_expiry ON cover_offers(status, expires_at);
-- At most one accepted cover per visit, whatever races happen.
CREATE TABLE IF NOT EXISTS events (
  id text PRIMARY KEY, visit_id text NOT NULL REFERENCES visits(id), actor_id text NOT NULL, actor_name text NOT NULL,
  kind text NOT NULL, message text NOT NULL, created_at text NOT NULL);
CREATE INDEX IF NOT EXISTS events_visit ON events(visit_id, created_at);
CREATE INDEX IF NOT EXISTS events_kind ON events(kind, actor_id);
CREATE TABLE IF NOT EXISTS receipts (
  id text PRIMARY KEY, visit_id text NOT NULL REFERENCES visits(id), amount integer NOT NULL CHECK (amount > 0),
  store text NOT NULL, created_at text NOT NULL);
CREATE INDEX IF NOT EXISTS receipts_visit ON receipts(visit_id);
CREATE TABLE IF NOT EXISTS issues (
  id text PRIMARY KEY, visit_id text NOT NULL REFERENCES visits(id),
  kind text NOT NULL CHECK (kind IN ('coverage','quality','allergy','other')),
  status text NOT NULL CHECK (status IN ('open','resolved')), priority text NOT NULL DEFAULT 'normal',
  summary text NOT NULL, owner_name text, resolution text NOT NULL DEFAULT '',
  created_by text NOT NULL, created_at text NOT NULL, resolved_at text, version integer NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS issues_status ON issues(status, created_at);
CREATE INDEX IF NOT EXISTS issues_visit ON issues(visit_id);
CREATE TABLE IF NOT EXISTS notifications (
  id text PRIMARY KEY, user_id text NOT NULL REFERENCES users(id), visit_id text, title text NOT NULL, body text NOT NULL,
  created_at text NOT NULL, read_at text, emailed_at text);
CREATE INDEX IF NOT EXISTS notifications_user ON notifications(user_id, created_at);
CREATE INDEX IF NOT EXISTS notifications_unread ON notifications(user_id, read_at);
ALTER TABLE visits ADD COLUMN IF NOT EXISTS review_public integer NOT NULL DEFAULT 0;
ALTER TABLE dishes ADD COLUMN IF NOT EXISTS photo text NOT NULL DEFAULT '';
-- Uploaded pictures (chef portraits, dish and post photos), resized in the browser before upload.
-- Kept in Postgres for the pilot; move to object storage (Cloudflare R2) before volume grows.
CREATE TABLE IF NOT EXISTS photos (
  id text PRIMARY KEY, owner_id text NOT NULL REFERENCES users(id), mime text NOT NULL, bytes bytea NOT NULL,
  size integer NOT NULL, created_at text NOT NULL);
CREATE INDEX IF NOT EXISTS photos_owner ON photos(owner_id, created_at);
-- First-party product analytics: anonymous funnel events, no names, emails or free text.
CREATE TABLE IF NOT EXISTS analytics_events (
  id text PRIMARY KEY, name text NOT NULL, anon_id text NOT NULL, user_id text, role text, path text NOT NULL DEFAULT '',
  props jsonb NOT NULL DEFAULT '{}', created_at text NOT NULL);
CREATE INDEX IF NOT EXISTS analytics_name_time ON analytics_events(name, created_at);
CREATE TABLE IF NOT EXISTS posts (
  id text PRIMARY KEY, chef_id text NOT NULL REFERENCES chefs(id), visit_id text REFERENCES visits(id),
  dish_id text REFERENCES dishes(id), caption text NOT NULL, photo text NOT NULL DEFAULT '', verified integer NOT NULL DEFAULT 0,
  created_at text NOT NULL);
CREATE INDEX IF NOT EXISTS posts_created ON posts(verified, created_at);
CREATE INDEX IF NOT EXISTS posts_chef ON posts(chef_id, created_at);
CREATE TABLE IF NOT EXISTS rate_limits (key text PRIMARY KEY, count integer NOT NULL, expires_at bigint NOT NULL);

-- Roster version: bumped on any change to chefs, dishes or chef_stats so in-memory matching caches can't go stale.
CREATE TABLE IF NOT EXISTS meta (key text PRIMARY KEY, value text NOT NULL);
INSERT INTO meta(key, value) VALUES ('roster', gen_random_uuid()::text) ON CONFLICT (key) DO NOTHING;
CREATE OR REPLACE FUNCTION bump_roster() RETURNS trigger LANGUAGE plpgsql AS $$
-- A random token, not a counter: a restored or re-created database can never match a version cached before it.
BEGIN UPDATE meta SET value = gen_random_uuid()::text WHERE key = 'roster'; RETURN NULL; END $$;
DROP TRIGGER IF EXISTS roster_chefs ON chefs;
CREATE TRIGGER roster_chefs AFTER INSERT OR UPDATE OR DELETE ON chefs FOR EACH STATEMENT EXECUTE FUNCTION bump_roster();
DROP TRIGGER IF EXISTS roster_dishes ON dishes;
CREATE TRIGGER roster_dishes AFTER INSERT OR UPDATE OR DELETE ON dishes FOR EACH STATEMENT EXECUTE FUNCTION bump_roster();
DROP TRIGGER IF EXISTS roster_stats ON chef_stats;
CREATE TRIGGER roster_stats AFTER INSERT OR UPDATE OR DELETE ON chef_stats FOR EACH STATEMENT EXECUTE FUNCTION bump_roster();

-- Supabase exposes the public schema through its Data API. Row-level security with no policies makes every table
-- unreadable there; the app's own server connection (table owner) is unaffected.
DO $$ DECLARE t text; BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = current_schema() LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;

INSERT INTO schema_version(version, applied_at) VALUES (1, to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')) ON CONFLICT (version) DO NOTHING;

-- Allergies outside the listed set: free text shown to the chef, who must confirm before sending a menu.
ALTER TABLE households ADD COLUMN IF NOT EXISTS other_allergies text NOT NULL DEFAULT '';

-- When the chef last said their calendar is accurate (shown on their profile, like Rover's confirmed availability).
ALTER TABLE chefs ADD COLUMN IF NOT EXISTS availability_confirmed_at text;
