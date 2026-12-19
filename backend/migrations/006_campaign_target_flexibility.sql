ALTER TYPE target_type ADD VALUE IF NOT EXISTS 'contacts';
ALTER TYPE target_type ADD VALUE IF NOT EXISTS 'single_group';
ALTER TYPE target_type ADD VALUE IF NOT EXISTS 'single_contact';

ALTER TABLE campaigns
  ADD COLUMN IF NOT EXISTS send_interval_seconds INTEGER NOT NULL DEFAULT 120,
  ADD COLUMN IF NOT EXISTS run_times JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS target_mode TEXT;

ALTER TABLE campaign_targets
  ADD COLUMN IF NOT EXISTS target_mode TEXT,
  ADD COLUMN IF NOT EXISTS contact_match_word TEXT;

ALTER TABLE campaigns
  DROP CONSTRAINT IF EXISTS campaigns_send_interval_check;
ALTER TABLE campaigns
  ADD CONSTRAINT campaigns_send_interval_check CHECK (send_interval_seconds > 30);
