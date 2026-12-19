ALTER TABLE whatsapp_sessions
  ADD COLUMN IF NOT EXISTS pairing_code_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_connection_error TEXT,
  ADD COLUMN IF NOT EXISTS qr_generated_at TIMESTAMPTZ;
