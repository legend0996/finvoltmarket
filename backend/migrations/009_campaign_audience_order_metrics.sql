ALTER TABLE campaigns
  ADD COLUMN IF NOT EXISTS audience_options JSONB NOT NULL DEFAULT '{"status":false,"groups":false,"contacts":false}'::jsonb;

UPDATE campaigns c SET audience_options=jsonb_build_object(
  'status', CASE WHEN c.target_mode IS NOT NULL THEN c.target_mode='status' ELSE c.target_type::text='status' END,
  'groups', CASE WHEN c.target_mode IS NOT NULL THEN c.target_mode IN ('all_groups','selected_groups','single_group') ELSE c.target_type::text IN ('all_groups','selected_groups','single_group') END,
  'contacts', CASE WHEN c.target_mode IS NOT NULL THEN c.target_mode IN ('contacts','single_contact') ELSE c.target_type::text IN ('contacts','single_contact') END,
  'group_ids', CASE WHEN c.target_mode='selected_groups' THEN COALESCE((
    SELECT jsonb_agg(t.target_id) FROM campaign_targets t WHERE t.campaign_id=c.id AND t.target_kind='group'
  ),'[]'::jsonb) ELSE '[]'::jsonb END,
  'contact_list_id', NULL,
  'matching_word', (SELECT MAX(t.contact_match_word) FROM campaign_targets t WHERE t.campaign_id=c.id AND t.contact_match_word IS NOT NULL)
)
WHERE c.audience_options='{"status":false,"groups":false,"contacts":false}'::jsonb;

-- Older contact campaigns stored target_type='selected_groups' generically; target_mode is authoritative.
UPDATE campaigns SET audience_options=jsonb_set(audience_options,'{groups}','false'::jsonb)
WHERE target_mode IN ('contacts','single_contact') AND audience_options->>'groups'='true';

ALTER TABLE campaign_targets
  ADD COLUMN IF NOT EXISTS position INTEGER NOT NULL DEFAULT 0;

ALTER TABLE whatsapp_groups
  ADD COLUMN IF NOT EXISTS enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS is_admin_only_restricted BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE whatsapp_groups
SET enabled = NOT never_receive AND postable,
    is_admin_only_restricted = admin_only AND NOT postable;

WITH ordered AS (
  SELECT id, ROW_NUMBER() OVER (PARTITION BY campaign_id ORDER BY scheduled_at, created_at, id)::int AS target_position
  FROM campaign_targets
)
UPDATE campaign_targets t SET position=ordered.target_position
FROM ordered WHERE t.id=ordered.id AND t.position=0;

CREATE INDEX IF NOT EXISTS campaign_targets_campaign_position_idx
  ON campaign_targets(campaign_id, position);
