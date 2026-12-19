ALTER TABLE campaigns
  ALTER COLUMN caption DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS post_type VARCHAR(20);

UPDATE campaigns
SET post_type = CASE
  WHEN image_key IS NOT NULL AND NULLIF(BTRIM(COALESCE(caption, '')), '') IS NOT NULL THEN 'image_caption'
  WHEN image_key IS NOT NULL THEN 'image'
  WHEN NULLIF(BTRIM(COALESCE(caption, '')), '') IS NOT NULL THEN 'text'
  ELSE NULL
END
WHERE post_type IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'campaigns_post_type_check'
      AND conrelid = 'campaigns'::regclass
  ) THEN
    ALTER TABLE campaigns
      ADD CONSTRAINT campaigns_post_type_check
      CHECK (post_type IS NULL OR post_type IN ('text', 'image', 'image_caption'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'campaigns_has_content_check'
      AND conrelid = 'campaigns'::regclass
  ) THEN
    ALTER TABLE campaigns
      ADD CONSTRAINT campaigns_has_content_check
      CHECK (
        image_key IS NOT NULL
        OR NULLIF(BTRIM(COALESCE(caption, '')), '') IS NOT NULL
      );
  END IF;
END $$;
