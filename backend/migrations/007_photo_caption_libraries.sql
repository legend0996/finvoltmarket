CREATE TABLE IF NOT EXISTS user_photos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  image_key TEXT NOT NULL UNIQUE,
  image_url TEXT,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS user_photos_user_created_idx ON user_photos(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS user_captions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  caption TEXT NOT NULL CHECK (LENGTH(BTRIM(caption)) > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS user_captions_user_created_idx ON user_captions(user_id, created_at DESC);

ALTER TABLE campaigns
  ADD COLUMN IF NOT EXISTS photo_id UUID REFERENCES user_photos(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS caption_mode VARCHAR(20) NOT NULL DEFAULT 'static',
  ADD COLUMN IF NOT EXISTS caption_ids UUID[] NOT NULL DEFAULT '{}';

ALTER TABLE campaign_targets
  ADD COLUMN IF NOT EXISTS caption_override TEXT;

ALTER TABLE campaigns
  DROP CONSTRAINT IF EXISTS campaigns_caption_mode_check;
ALTER TABLE campaigns
  ADD CONSTRAINT campaigns_caption_mode_check CHECK (caption_mode IN ('static','random_library'));
