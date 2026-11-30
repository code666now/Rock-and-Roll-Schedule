import { query } from './db'

let schemaReady = false

export async function ensureEventWorkspaceSchema() {
  if (schemaReady) return
  await query(`
    CREATE TABLE IF NOT EXISTS event_activity (
      id SERIAL PRIMARY KEY,
      venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
      event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      actor_type VARCHAR(30) NOT NULL DEFAULT 'admin',
      actor_id INTEGER,
      activity_type VARCHAR(80) NOT NULL,
      message TEXT NOT NULL,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS event_activity_event_idx
      ON event_activity(venue_id, event_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS event_notes (
      id SERIAL PRIMARY KEY,
      venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
      event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      author_type VARCHAR(30) NOT NULL DEFAULT 'admin',
      author_id INTEGER,
      body TEXT NOT NULL,
      visibility VARCHAR(30) NOT NULL DEFAULT 'shared',
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS event_notes_event_idx
      ON event_notes(venue_id, event_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS event_announcements (
      id SERIAL PRIMARY KEY,
      venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
      event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      author_type VARCHAR(30) NOT NULL DEFAULT 'admin',
      author_id INTEGER,
      title VARCHAR(255),
      body TEXT NOT NULL,
      audience VARCHAR(30) NOT NULL DEFAULT 'internal',
      email_sent_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS event_announcements_event_idx
      ON event_announcements(venue_id, event_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS event_updates (
      id SERIAL PRIMARY KEY,
      venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
      event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      author_type VARCHAR(30) NOT NULL DEFAULT 'admin',
      author_id INTEGER,
      category VARCHAR(50) NOT NULL,
      message TEXT NOT NULL,
      target_scope VARCHAR(30) NOT NULL DEFAULT 'roles',
      target_roles TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
      notify BOOLEAN NOT NULL DEFAULT FALSE,
      notified_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS event_updates_event_idx
      ON event_updates(venue_id, event_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS event_updates_roles_idx
      ON event_updates USING GIN(target_roles);
  `)
  schemaReady = true
}

export async function assertEventAccess(eventId: number, venueId: number) {
  await ensureEventWorkspaceSchema()
  const [event] = await query<{ id: number }>(
    'SELECT id FROM events WHERE id=$1 AND venue_id=$2',
    [eventId, venueId]
  )
  return Boolean(event)
}

export async function logEventActivity({
  venueId,
  eventId,
  activityType,
  message,
  actorType = 'admin',
  actorId = null,
  metadata = {},
}: {
  venueId: number
  eventId: number
  activityType: string
  message: string
  actorType?: string
  actorId?: number | null
  metadata?: Record<string, unknown>
}) {
  await ensureEventWorkspaceSchema()
  await query(
    `INSERT INTO event_activity
      (venue_id, event_id, actor_type, actor_id, activity_type, message, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
    [venueId, eventId, actorType, actorId, activityType, message, JSON.stringify(metadata)]
  )
}

const ROLE_LABELS: Record<string, string> = {
  sound_engineer: 'Sound Engineer',
  bar_staff: 'Bar Staff',
  door_staff: 'Door Staff',
  security: 'Security',
}

export function eventRoleLabel(role: string) {
  return ROLE_LABELS[role] || role
}

export async function logAssignmentActivity({
  venueId,
  eventId,
  role,
  activityType,
  message,
  staffId = null,
  previousStaffId = null,
  actorType = 'system',
  actorId = null,
  metadata = {},
}: {
  venueId: number
  eventId: number
  role: string
  activityType: 'assignment_added' | 'assignment_removed' | 'assignment_changed' | 'shift_claimed' | 'coverage_resolved'
  message: string
  staffId?: number | null
  previousStaffId?: number | null
  actorType?: 'admin' | 'staff' | 'system'
  actorId?: number | null
  metadata?: Record<string, unknown>
}) {
  await logEventActivity({
    venueId,
    eventId,
    activityType,
    message: `System: ${message}`,
    actorType,
    actorId,
    metadata: {
      role,
      role_label: eventRoleLabel(role),
      staff_id: staffId,
      previous_staff_id: previousStaffId,
      system_generated: true,
      staff_visible: true,
      ...metadata,
    },
  })
}
