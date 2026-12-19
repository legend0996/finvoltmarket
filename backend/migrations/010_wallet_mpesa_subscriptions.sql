ALTER TABLE users
  ADD COLUMN IF NOT EXISTS token_balance INTEGER NOT NULL DEFAULT 0 CHECK (token_balance >= 0),
  ADD COLUMN IF NOT EXISTS unlimited_expires_at TIMESTAMPTZ;

ALTER TYPE target_status ADD VALUE IF NOT EXISTS 'skipped_insufficient_balance';

CREATE TABLE IF NOT EXISTS billing_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id=1),
  group_tokens INTEGER NOT NULL DEFAULT 2 CHECK (group_tokens >= 0),
  status_tokens INTEGER NOT NULL DEFAULT 1 CHECK (status_tokens >= 0),
  contact_tokens INTEGER NOT NULL DEFAULT 1 CHECK (contact_tokens >= 0),
  rate_tokens INTEGER NOT NULL DEFAULT 20 CHECK (rate_tokens > 0),
  rate_amount NUMERIC(12,2) NOT NULL DEFAULT 5 CHECK (rate_amount > 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO billing_settings(id) VALUES(1) ON CONFLICT(id) DO NOTHING;

CREATE TABLE IF NOT EXISTS subscription_packages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  days INTEGER NOT NULL UNIQUE CHECK (days > 0),
  price NUMERIC(12,2) NOT NULL CHECK (price > 0),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO subscription_packages(days,price) VALUES (1,30),(7,150),(30,500)
ON CONFLICT(days) DO NOTHING;

CREATE TABLE IF NOT EXISTS mpesa_purchases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purchase_type VARCHAR(16) NOT NULL CHECK (purchase_type IN ('tokens','unlimited')),
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  tokens_credited INTEGER,
  days_credited INTEGER,
  paying_phone VARCHAR(16) NOT NULL,
  account_reference VARCHAR(64) NOT NULL,
  merchant_request_id TEXT,
  checkout_request_id TEXT UNIQUE,
  mpesa_receipt_number VARCHAR(32) UNIQUE,
  payment_status VARCHAR(16) NOT NULL DEFAULT 'initiating' CHECK (payment_status IN ('initiating','pending','successful','failed')),
  result_code TEXT,
  result_description TEXT,
  callback_payload JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  confirmed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS mpesa_purchases_user_created_idx ON mpesa_purchases(user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS mpesa_purchases_status_created_idx ON mpesa_purchases(payment_status,created_at);

CREATE TABLE IF NOT EXISTS token_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  transaction_type VARCHAR(24) NOT NULL CHECK (transaction_type IN ('registration_bonus','purchase','redeem','campaign_send','admin_adjustment')),
  reference_id UUID,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS token_ledger_user_created_idx ON token_ledger(user_id,created_at DESC);

CREATE TABLE IF NOT EXISTS redeem_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(32) NOT NULL UNIQUE,
  reward_type VARCHAR(16) NOT NULL CHECK (reward_type IN ('tokens','unlimited')),
  token_amount INTEGER,
  days INTEGER,
  usage_limit INTEGER CHECK (usage_limit IS NULL OR usage_limit > 0),
  usage_count INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((reward_type='tokens' AND token_amount > 0 AND days IS NULL) OR (reward_type='unlimited' AND days > 0 AND token_amount IS NULL))
);
CREATE INDEX IF NOT EXISTS redeem_codes_active_idx ON redeem_codes(active,expires_at);

CREATE TABLE IF NOT EXISTS redeem_redemptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code_id UUID NOT NULL REFERENCES redeem_codes(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reward_type VARCHAR(16) NOT NULL,
  token_amount INTEGER,
  days INTEGER,
  redeemed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(code_id,user_id)
);
CREATE INDEX IF NOT EXISTS redeem_redemptions_user_idx ON redeem_redemptions(user_id,redeemed_at DESC);

