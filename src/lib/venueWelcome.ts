import { query } from './db'

let columnReady = false

export async function ensureVenueWelcomeColumn() {
  if (columnReady) return
  await query('ALTER TABLE venues ADD COLUMN IF NOT EXISTS welcome_seen_at TIMESTAMPTZ')
  columnReady = true
}
