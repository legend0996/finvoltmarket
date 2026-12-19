ALTER TABLE redeem_codes
  ADD COLUMN IF NOT EXISTS max_redemptions INTEGER,
  ADD COLUMN IF NOT EXISTS current_redemptions INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS depleted_at TIMESTAMPTZ;

UPDATE redeem_codes
SET max_redemptions=usage_limit,current_redemptions=usage_count,
    depleted_at=CASE WHEN usage_limit IS NOT NULL AND usage_count>=usage_limit THEN NOW() ELSE depleted_at END,
    expires_at=NULL;

UPDATE redeem_codes SET expires_at=NULL;

-- New codes are validated by the issuing API. Preserve older codes/history without
-- changing their primary key, but disable obsolete codes that cannot meet new format.
UPDATE redeem_codes SET active=false
WHERE length(code) NOT BETWEEN 4 AND 6 OR code !~ '[A-Z]' OR code !~ '[0-9]';

CREATE TABLE IF NOT EXISTS unlimited_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  days_delta INTEGER NOT NULL,
  expires_at_after TIMESTAMPTZ,
  transaction_type VARCHAR(24) NOT NULL CHECK (transaction_type IN ('purchase','redeem','admin_adjustment')),
  reference_id UUID,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS unlimited_ledger_user_created_idx ON unlimited_ledger(user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS redeem_codes_depleted_idx ON redeem_codes(depleted_at);

CREATE INDEX IF NOT EXISTS mpesa_purchases_success_confirmed_idx ON mpesa_purchases(confirmed_at) WHERE payment_status='successful';
CREATE INDEX IF NOT EXISTS redeem_redemptions_created_idx ON redeem_redemptions(redeemed_at);
