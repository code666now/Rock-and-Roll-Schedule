import { query } from './db'

export async function ensureCoverageRequestSchema() {
  await query(`
    ALTER TABLE staff ADD COLUMN IF NOT EXISTS status VARCHAR(50) NOT NULL DEFAULT 'active';

    CREATE TABLE IF NOT EXISTS coverage_requests (
      id SERIAL PRIMARY KEY,
      assignment_id INTEGER REFERENCES assignments(id) ON DELETE SET NULL,
      event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
      role VARCHAR(100) NOT NULL DEFAULT 'sound_engineer',
      original_staff_id INTEGER REFERENCES staff(id) ON DELETE SET NULL,
      note TEXT,
      status VARCHAR(50) NOT NULL DEFAULT 'coverage_needed',
      approved_volunteer_staff_id INTEGER REFERENCES staff(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW(),
      resolved_at TIMESTAMPTZ
    );

    CREATE UNIQUE INDEX IF NOT EXISTS coverage_requests_open_assignment_idx
      ON coverage_requests(assignment_id)
      WHERE status='coverage_needed' AND assignment_id IS NOT NULL;

    CREATE TABLE IF NOT EXISTS coverage_volunteers (
      id SERIAL PRIMARY KEY,
      coverage_request_id INTEGER NOT NULL REFERENCES coverage_requests(id) ON DELETE CASCADE,
      staff_id INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
      venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
      note TEXT,
      status VARCHAR(50) NOT NULL DEFAULT 'volunteer',
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(coverage_request_id, staff_id)
    );
  `)
}
