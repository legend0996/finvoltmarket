ALTER TABLE campaigns
  ADD COLUMN IF NOT EXISTS recurrence_type VARCHAR(20) NOT NULL DEFAULT 'one_time',
  ADD COLUMN IF NOT EXISTS recurrence_count INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS recurrence_end TIMESTAMPTZ;

ALTER TABLE campaigns
  DROP CONSTRAINT IF EXISTS campaigns_recurrence_type_check;
ALTER TABLE campaigns
  ADD CONSTRAINT campaigns_recurrence_type_check
  CHECK (recurrence_type IN ('one_time', 'daily'));

ALTER TABLE campaigns
  DROP CONSTRAINT IF EXISTS campaigns_recurrence_count_check;
ALTER TABLE campaigns
  ADD CONSTRAINT campaigns_recurrence_count_check
  CHECK (recurrence_count BETWEEN 1 AND 365);
