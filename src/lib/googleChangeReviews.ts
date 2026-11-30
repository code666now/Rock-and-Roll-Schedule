import { query } from './db'

export async function ensureGoogleEventChangesSchema() {
  await query(`
    ALTER TABLE events ADD COLUMN IF NOT EXISTS google_sync_status VARCHAR(50) NOT NULL DEFAULT 'current';
    ALTER TABLE events ADD COLUMN IF NOT EXISTS google_sync_status_updated_at TIMESTAMPTZ;
    ALTER TABLE google_calendar_connections ADD COLUMN IF NOT EXISTS last_change_checked_at TIMESTAMPTZ;
    ALTER TABLE google_calendar_connections ADD COLUMN IF NOT EXISTS last_change_check_status VARCHAR(50);
    ALTER TABLE google_calendar_connections ADD COLUMN IF NOT EXISTS last_change_check_message TEXT;
    ALTER TABLE google_calendar_connections ADD COLUMN IF NOT EXISTS import_mode VARCHAR(50);

    CREATE TABLE IF NOT EXISTS google_event_changes (
      id SERIAL PRIMARY KEY,
      venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
      event_id INTEGER REFERENCES events(id) ON DELETE CASCADE,
      google_imported_event_id INTEGER REFERENCES google_imported_events(id) ON DELETE SET NULL,
      google_calendar_id TEXT NOT NULL,
      google_event_id TEXT NOT NULL,
      change_type VARCHAR(50) NOT NULL,
      summary TEXT NOT NULL,
      status VARCHAR(50) NOT NULL DEFAULT 'pending',
      local_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
      google_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
      diffs JSONB NOT NULL DEFAULT '[]'::jsonb,
      resolution VARCHAR(50),
      notified_count INTEGER NOT NULL DEFAULT 0,
      detected_at TIMESTAMPTZ DEFAULT NOW(),
      resolved_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS google_event_changes_venue_status_idx
      ON google_event_changes(venue_id, status, detected_at DESC);
    CREATE UNIQUE INDEX IF NOT EXISTS google_event_changes_pending_unique_idx
      ON google_event_changes(venue_id, google_calendar_id, google_event_id, change_type)
      WHERE status='pending';
  `)
}
