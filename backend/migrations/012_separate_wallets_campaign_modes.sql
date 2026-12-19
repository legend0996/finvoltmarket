ALTER TABLE users
  ADD COLUMN IF NOT EXISTS group_extract_token_balance INTEGER NOT NULL DEFAULT 0 CHECK (group_extract_token_balance >= 0),
  ADD COLUMN IF NOT EXISTS group_extract_unlimited_expires_at TIMESTAMPTZ;

ALTER TABLE billing_settings
  ADD COLUMN IF NOT EXISTS group_extract_tokens INTEGER NOT NULL DEFAULT 50 CHECK (group_extract_tokens >= 0);

CREATE TABLE IF NOT EXISTS group_extraction_packages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  days INTEGER NOT NULL UNIQUE CHECK (days > 0),
  price NUMERIC(12,2) NOT NULL CHECK (price > 0),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO group_extraction_packages(days,price) VALUES (1,50),(7,300)
ON CONFLICT(days) DO NOTHING;

ALTER TABLE mpesa_purchases DROP CONSTRAINT IF EXISTS mpesa_purchases_purchase_type_check;
ALTER TABLE mpesa_purchases ADD CONSTRAINT mpesa_purchases_purchase_type_check
  CHECK (purchase_type IN ('tokens','unlimited','group_tokens','group_unlimited'));

ALTER TABLE token_ledger ADD COLUMN IF NOT EXISTS wallet_type VARCHAR(24) NOT NULL DEFAULT 'messaging';
ALTER TABLE token_ledger ADD COLUMN IF NOT EXISTS paying_phone VARCHAR(16);
ALTER TABLE token_ledger ADD COLUMN IF NOT EXISTS mpesa_receipt_number VARCHAR(32);
ALTER TABLE token_ledger DROP CONSTRAINT IF EXISTS token_ledger_transaction_type_check;
ALTER TABLE token_ledger ADD CONSTRAINT token_ledger_transaction_type_check
  CHECK (transaction_type IN ('registration_bonus','purchase','redeem','redeem_code','campaign_send','admin_adjustment','group_extract_send'));
ALTER TABLE token_ledger DROP CONSTRAINT IF EXISTS token_ledger_wallet_type_check;
ALTER TABLE token_ledger ADD CONSTRAINT token_ledger_wallet_type_check
  CHECK (wallet_type IN ('messaging','group_extraction'));

ALTER TABLE unlimited_ledger ADD COLUMN IF NOT EXISTS wallet_type VARCHAR(24) NOT NULL DEFAULT 'messaging';
ALTER TABLE unlimited_ledger ADD COLUMN IF NOT EXISTS paying_phone VARCHAR(16);
ALTER TABLE unlimited_ledger ADD COLUMN IF NOT EXISTS mpesa_receipt_number VARCHAR(32);
ALTER TABLE unlimited_ledger DROP CONSTRAINT IF EXISTS unlimited_ledger_transaction_type_check;
ALTER TABLE unlimited_ledger ADD CONSTRAINT unlimited_ledger_transaction_type_check CHECK (transaction_type IN ('purchase','redeem','redeem_code','admin_adjustment'));
ALTER TABLE unlimited_ledger DROP CONSTRAINT IF EXISTS unlimited_ledger_wallet_type_check;
ALTER TABLE unlimited_ledger ADD CONSTRAINT unlimited_ledger_wallet_type_check
  CHECK (wallet_type IN ('messaging','group_extraction'));

ALTER TABLE redeem_codes ADD COLUMN IF NOT EXISTS group_token_amount INTEGER;
ALTER TABLE redeem_codes ADD COLUMN IF NOT EXISTS group_days INTEGER;
ALTER TABLE redeem_codes DROP CONSTRAINT IF EXISTS redeem_codes_reward_type_check;
ALTER TABLE redeem_codes DROP CONSTRAINT IF EXISTS redeem_codes_check;
ALTER TABLE redeem_codes ADD CONSTRAINT redeem_codes_reward_type_check
  CHECK (reward_type IN ('tokens','unlimited','group_tokens','group_unlimited'));
ALTER TABLE redeem_codes ADD CONSTRAINT redeem_codes_reward_shape_check CHECK (
  (reward_type='tokens' AND token_amount > 0 AND days IS NULL AND group_token_amount IS NULL AND group_days IS NULL) OR
  (reward_type='unlimited' AND days > 0 AND token_amount IS NULL AND group_token_amount IS NULL AND group_days IS NULL) OR
  (reward_type='group_tokens' AND group_token_amount > 0 AND token_amount IS NULL AND days IS NULL AND group_days IS NULL) OR
  (reward_type='group_unlimited' AND group_days > 0 AND token_amount IS NULL AND days IS NULL AND group_token_amount IS NULL)
);

ALTER TABLE redeem_redemptions ADD COLUMN IF NOT EXISTS group_token_amount INTEGER;
ALTER TABLE redeem_redemptions ADD COLUMN IF NOT EXISTS group_days INTEGER;

ALTER TABLE campaigns
  ADD COLUMN IF NOT EXISTS pacing_mode VARCHAR(16) NOT NULL DEFAULT 'staggered',
  ADD COLUMN IF NOT EXISTS batch_size INTEGER,
  ADD COLUMN IF NOT EXISTS batch_delay_seconds INTEGER NOT NULL DEFAULT 0;
ALTER TABLE campaigns DROP CONSTRAINT IF EXISTS campaigns_pacing_mode_check;
ALTER TABLE campaigns ADD CONSTRAINT campaigns_pacing_mode_check CHECK (pacing_mode IN ('staggered','burst','batches'));
ALTER TABLE campaigns DROP CONSTRAINT IF EXISTS campaigns_batch_size_check;
ALTER TABLE campaigns ADD CONSTRAINT campaigns_batch_size_check CHECK (batch_size IS NULL OR batch_size > 0);
ALTER TABLE campaigns DROP CONSTRAINT IF EXISTS campaigns_batch_delay_seconds_check;
ALTER TABLE campaigns ADD CONSTRAINT campaigns_batch_delay_seconds_check CHECK (batch_delay_seconds >= 0);

ALTER TABLE campaign_settings
  ADD COLUMN IF NOT EXISTS default_pacing_mode VARCHAR(16) NOT NULL DEFAULT 'staggered',
  ADD COLUMN IF NOT EXISTS default_batch_size INTEGER,
  ADD COLUMN IF NOT EXISTS default_batch_delay_seconds INTEGER NOT NULL DEFAULT 0;
ALTER TABLE campaign_settings DROP CONSTRAINT IF EXISTS campaign_settings_default_pacing_mode_check;
ALTER TABLE campaign_settings ADD CONSTRAINT campaign_settings_default_pacing_mode_check CHECK (default_pacing_mode IN ('staggered','burst','batches'));
ALTER TABLE campaign_settings DROP CONSTRAINT IF EXISTS campaign_settings_default_batch_size_check;
ALTER TABLE campaign_settings ADD CONSTRAINT campaign_settings_default_batch_size_check CHECK (default_batch_size IS NULL OR default_batch_size > 0);
ALTER TABLE campaign_settings DROP CONSTRAINT IF EXISTS campaign_settings_default_batch_delay_seconds_check;
ALTER TABLE campaign_settings ADD CONSTRAINT campaign_settings_default_batch_delay_seconds_check CHECK (default_batch_delay_seconds >= 0);

CREATE TABLE IF NOT EXISTS whatsapp_group_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  group_jid TEXT NOT NULL,
  jid TEXT NOT NULL,
  display_name TEXT,
  phone TEXT NOT NULL,
  is_admin BOOLEAN NOT NULL DEFAULT FALSE,
  last_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id,group_jid,jid)
);
ALTER TABLE whatsapp_groups ADD COLUMN IF NOT EXISTS announce_only BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE whatsapp_groups ADD COLUMN IF NOT EXISTS linked_user_is_admin BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS whatsapp_group_contacts_group_idx ON whatsapp_group_contacts(user_id,group_jid);

CREATE TABLE IF NOT EXISTS group_extract_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  transaction_type VARCHAR(24) NOT NULL CHECK (transaction_type IN ('purchase','redeem','redeem_code','group_extract','admin_adjustment')),
  reference_id UUID,
  paying_phone VARCHAR(16),
  mpesa_receipt_number VARCHAR(32),
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS group_extract_ledger_user_created_idx ON group_extract_ledger(user_id,created_at DESC);
CREATE TABLE IF NOT EXISTS group_extract_unlimited_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  days_delta INTEGER NOT NULL,
  expires_at_after TIMESTAMPTZ,
  transaction_type VARCHAR(24) NOT NULL CHECK (transaction_type IN ('purchase','redeem','redeem_code','admin_adjustment')),
  reference_id UUID,
  paying_phone VARCHAR(16),
  mpesa_receipt_number VARCHAR(32),
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS group_extract_unlimited_ledger_user_created_idx ON group_extract_unlimited_ledger(user_id,created_at DESC);
