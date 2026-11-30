import { query } from './db'

let columnReady = false

export async function ensureVenueBriefColumn() {
  if (columnReady) return
  await query('ALTER TABLE venues ADD COLUMN IF NOT EXISTS brief_token VARCHAR(255)')
  await query('CREATE UNIQUE INDEX IF NOT EXISTS venues_brief_token_idx ON venues(brief_token) WHERE brief_token IS NOT NULL')
  columnReady = true
}
