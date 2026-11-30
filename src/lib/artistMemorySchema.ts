import { query } from './db'

let schemaReady = false

export async function ensureArtistMemorySchema() {
  if (schemaReady) return
  await query(`
    ALTER TABLE events ADD COLUMN IF NOT EXISTS assistant_prep_notes TEXT;
    ALTER TABLE events ADD COLUMN IF NOT EXISTS engineer_notes TEXT;
    ALTER TABLE events ADD COLUMN IF NOT EXISTS bar_notes TEXT;
    ALTER TABLE events ADD COLUMN IF NOT EXISTS door_notes TEXT;
    ALTER TABLE events ADD COLUMN IF NOT EXISTS estimated_setup TEXT;
    ALTER TABLE events ADD COLUMN IF NOT EXISTS prep_confidence VARCHAR(20) NOT NULL DEFAULT 'medium';
    ALTER TABLE events ADD COLUMN IF NOT EXISTS public_event_description TEXT;
    ALTER TABLE events ADD COLUMN IF NOT EXISTS ticket_url TEXT;
    ALTER TABLE events ADD COLUMN IF NOT EXISTS ticket_price_note TEXT;
    ALTER TABLE events ADD COLUMN IF NOT EXISTS hospitality_notes TEXT;
    ALTER TABLE events ADD COLUMN IF NOT EXISTS venue_rules TEXT;

    CREATE TABLE IF NOT EXISTS artists (
      id SERIAL PRIMARY KEY,
      venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
      name VARCHAR(255) NOT NULL,
      aliases TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
      instagram_handle VARCHAR(255),
      tiktok_url TEXT,
      spotify_url TEXT,
      bandcamp_url TEXT,
      website_url TEXT,
      usual_setup TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS artists_venue_lower_name_idx
      ON artists(venue_id, LOWER(name));
    ALTER TABLE artists ADD COLUMN IF NOT EXISTS instagram_handle VARCHAR(255);
    ALTER TABLE artists ADD COLUMN IF NOT EXISTS tiktok_url TEXT;
    ALTER TABLE artists ADD COLUMN IF NOT EXISTS spotify_url TEXT;
    ALTER TABLE artists ADD COLUMN IF NOT EXISTS bandcamp_url TEXT;
    ALTER TABLE artists ADD COLUMN IF NOT EXISTS website_url TEXT;

    CREATE TABLE IF NOT EXISTS event_artists (
      id SERIAL PRIMARY KEY,
      event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      artist_id INTEGER NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(event_id, artist_id)
    );

    CREATE TABLE IF NOT EXISTS event_prep_notes (
      id SERIAL PRIMARY KEY,
      event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
      staff_id INTEGER REFERENCES staff(id) ON DELETE SET NULL,
      note_type VARCHAR(50) NOT NULL DEFAULT 'engineer',
      body TEXT NOT NULL,
      confidence VARCHAR(20),
      created_by VARCHAR(255),
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS artist_notes (
      id SERIAL PRIMARY KEY,
      artist_id INTEGER NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
      venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
      body TEXT NOT NULL,
      source_event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
      created_by VARCHAR(255),
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `)
  schemaReady = true
}
