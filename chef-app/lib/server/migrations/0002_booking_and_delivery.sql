ALTER TABLE login_tokens ADD COLUMN IF NOT EXISTS booking_draft jsonb;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS email_claim text;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS email_claim_until text;
ALTER TABLE visits ADD COLUMN IF NOT EXISTS allergy_recheck integer NOT NULL DEFAULT 0;
