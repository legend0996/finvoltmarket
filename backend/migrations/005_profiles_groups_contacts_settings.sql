ALTER TYPE account_status ADD VALUE IF NOT EXISTS 'banned';

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS reset_code_hash TEXT,
  ADD COLUMN IF NOT EXISTS reset_code_expires_at TIMESTAMPTZ;

UPDATE users SET username=UPPER(TRIM(username));
CREATE UNIQUE INDEX IF NOT EXISTS users_username_upper_uidx ON users (UPPER(username));

CREATE TABLE IF NOT EXISTS whatsapp_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  jid TEXT NOT NULL,
  name TEXT,
  participant_count INTEGER NOT NULL DEFAULT 0,
  admin_only BOOLEAN NOT NULL DEFAULT FALSE,
  postable BOOLEAN NOT NULL DEFAULT TRUE,
  never_receive BOOLEAN NOT NULL DEFAULT FALSE,
  last_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id,jid)
);

CREATE TABLE IF NOT EXISTS whatsapp_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  jid TEXT NOT NULL,
  name TEXT,
  phone TEXT,
  reachable BOOLEAN NOT NULL DEFAULT TRUE,
  last_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id,jid)
);

CREATE TABLE IF NOT EXISTS contact_lists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS contact_list_members (
  list_id UUID NOT NULL REFERENCES contact_lists(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES whatsapp_contacts(id) ON DELETE CASCADE,
  PRIMARY KEY(list_id,contact_id)
);

CREATE TABLE IF NOT EXISTS campaign_settings (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  default_matching_word TEXT,
  default_contact_list_id UUID REFERENCES contact_lists(id) ON DELETE SET NULL,
  default_send_interval_seconds INTEGER NOT NULL DEFAULT 120 CHECK (default_send_interval_seconds > 30),
  default_target_mode TEXT DEFAULT 'status',
  exclude_never_receive BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE campaigns
  ADD COLUMN IF NOT EXISTS send_interval_seconds INTEGER NOT NULL DEFAULT 120,
  ADD COLUMN IF NOT EXISTS run_times JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS target_mode TEXT;

ALTER TABLE campaign_targets
  ADD COLUMN IF NOT EXISTS target_mode TEXT,
  ADD COLUMN IF NOT EXISTS contact_match_word TEXT;
