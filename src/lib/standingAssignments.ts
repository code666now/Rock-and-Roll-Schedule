import { query } from './db'
import { eventRoleLabel, logAssignmentActivity, logEventActivity } from './eventWorkspace'
import { getActiveRoles } from './roleConfig'
import { filterActiveRoles } from './roles'
import { ensureAssignmentSubRoleSchema, normalizeBarSubRole } from './assignmentSchema'

export const STANDING_ASSIGNMENT_ROLES = [
  { value: 'bar_staff', label: 'Bar' },
  { value: 'door_staff', label: 'Door' },
  { value: 'security', label: 'Security' },
] as const

export type StandingAssignmentRole = typeof STANDING_ASSIGNMENT_ROLES[number]['value']

const STANDING_ROLE_VALUES = new Set<string>(STANDING_ASSIGNMENT_ROLES.map(role => role.value))

let schemaReady = false

export function normalizeStandingAssignmentRole(value: unknown): StandingAssignmentRole | null {
  const normalized = typeof value === 'string'
    ? value.trim().toLowerCase().replace(/\s+/g, '_').replace(/-/g, '_')
    : ''
  if (normalized === 'bar') return 'bar_staff'
  if (normalized === 'door') return 'door_staff'
  if (STANDING_ROLE_VALUES.has(normalized)) return normalized as StandingAssignmentRole
  return null
}

function eventDayOfWeek(date: string | Date) {
  const value = date instanceof Date ? date.toISOString().split('T')[0] : date.split('T')[0]
  return new Date(`${value}T12:00:00`).getDay()
}

function eventDateValue(date: string | Date) {
  return date instanceof Date ? date.toISOString().split('T')[0] : date.split('T')[0]
}

function staffMatchesRole(staffRole: string | null | undefined, assignmentRole: string) {
  const normalize = (value: string | null | undefined) => String(value || '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '_')
    .replace(/-/g, '_')
  const normalizedStaffRole = normalize(staffRole)
  const normalizedAssignmentRole = normalize(assignmentRole)
  if (normalizedAssignmentRole === 'bar_staff') return normalizedStaffRole === 'bar_staff' || normalizedStaffRole === 'bar'
  if (normalizedAssignmentRole === 'door_staff') return normalizedStaffRole === 'door_staff' || normalizedStaffRole === 'door'
  return normalizedStaffRole === normalizedAssignmentRole
}

function dayName(day: number) {
  return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][day] || `Day ${day}`
}

function dayListLabel(days: number[]) {
  const labels = Array.from(new Set(days)).sort((a, b) => a - b).map(dayName)
  if (labels.length <= 1) return labels[0] || ''
  if (labels.length === 2) return `${labels[0]} and ${labels[1]}`
  return `${labels.slice(0, -1).join(', ')}, and ${labels[labels.length - 1]}`
}

export async function ensureStandingAssignmentsSchema() {
  if (schemaReady) return
  await ensureAssignmentSubRoleSchema()
  await query(`
    CREATE TABLE IF NOT EXISTS standing_assignments (
      id SERIAL PRIMARY KEY,
      venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
      staff_id INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
      role VARCHAR(100) NOT NULL,
      day_of_week INTEGER NOT NULL CHECK (day_of_week >= 0 AND day_of_week <= 6),
      shift_start_time TIME,
      shift_end_time TIME,
      active_from DATE,
      active_until DATE,
      created_by INTEGER,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
    ALTER TABLE standing_assignments ADD COLUMN IF NOT EXISTS shift_start_time TIME;
    ALTER TABLE standing_assignments ADD COLUMN IF NOT EXISTS shift_end_time TIME;
    CREATE INDEX IF NOT EXISTS standing_assignments_venue_day_idx
      ON standing_assignments(venue_id, day_of_week, role);
    CREATE INDEX IF NOT EXISTS standing_assignments_staff_idx
      ON standing_assignments(venue_id, staff_id);
  `)
  schemaReady = true
}

export async function applyStandingAssignmentsForEvent({
  venueId,
  eventId,
  eventDate,
  staffingRoles,
  createdBy,
}: {
  venueId: number
  eventId: number
  eventDate: string | Date
  staffingRoles: string[]
  createdBy?: number | null
}) {
  await ensureStandingAssignmentsSchema()
  const activeRoles = await getActiveRoles(venueId)
  const roles = filterActiveRoles(staffingRoles, activeRoles).filter(role => STANDING_ROLE_VALUES.has(role))
  if (!roles.length) return { assigned: 0, skipped: 0 }

  const dateValue = eventDateValue(eventDate)
  const dayOfWeek = eventDayOfWeek(eventDate)
  const rules = await query<{
    id: number
    staff_id: number
    staff_name: string
    staff_role: string
    staff_sub_role: string | null
    role: string
    shift_start_time: string | null
    shift_end_time: string | null
  }>(
    `SELECT sa.id, sa.staff_id, sa.role, sa.shift_start_time::text, sa.shift_end_time::text,
            s.name AS staff_name, s.role AS staff_role, s.sub_role AS staff_sub_role
     FROM standing_assignments sa
     JOIN staff s ON s.id=sa.staff_id AND s.venue_id=sa.venue_id
     WHERE sa.venue_id=$1
       AND s.status='active'
       AND sa.day_of_week=$2
       AND sa.role = ANY($3::text[])
       AND (sa.active_from IS NULL OR sa.active_from <= $4::date)
       AND (sa.active_until IS NULL OR sa.active_until >= $4::date)
     ORDER BY sa.created_at ASC, sa.id ASC`,
    [venueId, dayOfWeek, roles, dateValue]
  )

  let assigned = 0
  let skipped = 0
  for (const rule of rules) {
    if (!staffMatchesRole(rule.staff_role, rule.role)) continue

    if (rule.role !== 'bar_staff') {
      const [existing] = await query<{ id: number }>(
        'SELECT id FROM assignments WHERE event_id=$1 AND venue_id=$2 AND role=$3',
        [eventId, venueId, rule.role]
      )
      if (existing) continue
    }

    const [unavailable] = await query<{ id: number }>(
      `SELECT id
       FROM shift_requests
       WHERE venue_id=$1
         AND shift_id=$2
         AND staff_id=$3
         AND role=$4
         AND status='declined'
       LIMIT 1`,
      [venueId, eventId, rule.staff_id, rule.role]
    )
    if (unavailable) {
      skipped += 1
      continue
    }

    const [assignment] = await query<{ id: number }>(
      `INSERT INTO assignments (event_id, staff_id, venue_id, role, sub_role, notification_sent, reminder_sent_at)
       VALUES ($1, $2, $3, $4, $5, false, NULL)
       ON CONFLICT DO NOTHING
       RETURNING id`,
      [eventId, rule.staff_id, venueId, rule.role, rule.role === 'bar_staff' ? normalizeBarSubRole(rule.staff_sub_role) : null]
    )
    if (!assignment) continue
    assigned += 1
    await logAssignmentActivity({
      venueId,
      eventId,
      role: rule.role,
      activityType: 'assignment_added',
      staffId: rule.staff_id,
      actorId: createdBy ?? null,
      message: `${rule.staff_name} assigned as ${eventRoleLabel(rule.role)} from standing assignment.`,
      metadata: {
        assignment_id: assignment.id,
        standing_assignment_id: rule.id,
        assignment_source: 'standing_assignment',
        sub_role: rule.role === 'bar_staff' ? normalizeBarSubRole(rule.staff_sub_role) : null,
        shift_start_time: rule.shift_start_time,
        shift_end_time: rule.shift_end_time,
      },
    })
  }

  return { assigned, skipped }
}

export async function applyStandingAssignmentRulesToUpcomingEvents({
  venueId,
  staffId,
  role,
  days,
  createdBy,
}: {
  venueId: number
  staffId: number
  role: StandingAssignmentRole
  days: number[]
  createdBy?: number | null
}) {
  await ensureStandingAssignmentsSchema()
  const activeRoles = await getActiveRoles(venueId)
  if (!activeRoles.includes(role)) return { assigned: 0, skipped: 0, days: [], staff_name: null as string | null }
  const cleanDays = Array.from(new Set(days.filter(day => Number.isInteger(day) && day >= 0 && day <= 6)))
  if (!cleanDays.length) return { assigned: 0, skipped: 0, days: cleanDays, staff_name: null as string | null }

  const [staff] = await query<{ id: number; name: string; role: string; sub_role: string | null; status: string }>(
    'SELECT id, name, role, sub_role, status FROM staff WHERE id=$1 AND venue_id=$2',
    [staffId, venueId]
  )
  if (!staff || staff.status !== 'active' || !staffMatchesRole(staff.role, role)) {
    return { assigned: 0, skipped: 0, days: cleanDays, staff_name: staff?.name || null }
  }

  const events = await query<{
    id: number
    name: string
    date: string
    staffing_roles: string[] | null
    default_shift_roles: string[]
    rule_id: number | null
    shift_start_time: string | null
    shift_end_time: string | null
  }>(
    `SELECT e.id, e.name, e.date::text, e.staffing_roles, v.default_shift_roles,
            sa.id AS rule_id, sa.shift_start_time::text, sa.shift_end_time::text
     FROM events e
     JOIN venues v ON v.id=e.venue_id
     LEFT JOIN standing_assignments sa
       ON sa.venue_id=e.venue_id
      AND sa.staff_id=$2
      AND sa.role=$3
      AND sa.day_of_week=EXTRACT(DOW FROM e.date)::int
      AND (sa.active_from IS NULL OR sa.active_from <= e.date)
      AND (sa.active_until IS NULL OR sa.active_until >= e.date)
     WHERE e.venue_id=$1
       AND e.date >= CURRENT_DATE
       AND EXTRACT(DOW FROM e.date)::int = ANY($4::int[])
       AND $3 = ANY(COALESCE(e.staffing_roles, v.default_shift_roles))
     ORDER BY e.date ASC, e.time ASC, e.id ASC`,
    [venueId, staffId, role, cleanDays]
  )

  let assigned = 0
  let skipped = 0
  const assignedEventIds: number[] = []

  for (const event of events) {
    if (role !== 'bar_staff') {
      const [existing] = await query<{ id: number }>(
        'SELECT id FROM assignments WHERE event_id=$1 AND venue_id=$2 AND role=$3',
        [event.id, venueId, role]
      )
      if (existing) continue
    }

    const [unavailable] = await query<{ id: number }>(
      `SELECT id
       FROM shift_requests
       WHERE venue_id=$1
         AND shift_id=$2
         AND staff_id=$3
         AND role=$4
         AND status='declined'
       LIMIT 1`,
      [venueId, event.id, staffId, role]
    )
    if (unavailable) {
      skipped += 1
      continue
    }

    const [assignment] = await query<{ id: number }>(
      `INSERT INTO assignments (event_id, staff_id, venue_id, role, sub_role, notification_sent, reminder_sent_at)
       VALUES ($1, $2, $3, $4, $5, false, NULL)
       ON CONFLICT DO NOTHING
       RETURNING id`,
      [event.id, staffId, venueId, role, role === 'bar_staff' ? normalizeBarSubRole(staff.sub_role) : null]
    )
    if (!assignment) continue
    assigned += 1
    assignedEventIds.push(event.id)
  }

  if (assigned > 0 && assignedEventIds[0]) {
    const dayText = dayListLabel(cleanDays)
    await logEventActivity({
      venueId,
      eventId: assignedEventIds[0],
      activityType: 'standing_assignment_bulk_applied',
      actorType: 'system',
      actorId: createdBy ?? null,
      message: `${staff.name} assigned to ${assigned} ${dayText} show${assigned === 1 ? '' : 's'} via recurring schedule.`,
      metadata: {
        staff_id: staffId,
        staff_name: staff.name,
        role,
        role_label: eventRoleLabel(role),
        days: cleanDays,
        assigned_count: assigned,
        skipped_count: skipped,
        event_ids: assignedEventIds,
        assignment_source: 'standing_assignment',
        bulk_applied: true,
      },
    })
  }

  return { assigned, skipped, days: cleanDays, staff_name: staff.name }
}

export async function standingAssignmentSkipsForEvents(venueId: number, eventIds: number[]) {
  await ensureStandingAssignmentsSchema()
  if (!eventIds.length) return new Map<number, Array<{ role: string; staff_name: string; message: string }>>()
  const activeRoles = await getActiveRoles(venueId)

  const rows = await query<{ event_id: number; role: string; staff_name: string }>(
    `SELECT e.id AS event_id, sa.role, s.name AS staff_name
     FROM events e
     JOIN venues v ON v.id=e.venue_id
     JOIN standing_assignments sa
       ON sa.venue_id=e.venue_id
      AND sa.day_of_week=EXTRACT(DOW FROM e.date)::int
      AND sa.role = ANY(COALESCE(e.staffing_roles, v.default_shift_roles))
      AND (sa.active_from IS NULL OR sa.active_from <= e.date)
      AND (sa.active_until IS NULL OR sa.active_until >= e.date)
     JOIN staff s ON s.id=sa.staff_id AND s.venue_id=sa.venue_id
     JOIN shift_requests sr
       ON sr.venue_id=e.venue_id
      AND sr.shift_id=e.id
      AND sr.staff_id=sa.staff_id
      AND sr.role=sa.role
      AND sr.status='declined'
     LEFT JOIN assignments a
       ON a.event_id=e.id
      AND a.venue_id=e.venue_id
      AND a.role=sa.role
     WHERE e.venue_id=$1
       AND e.id = ANY($2::int[])
       AND sa.role = ANY($3::text[])
       AND a.id IS NULL
     ORDER BY e.id ASC, sa.role ASC`,
    [venueId, eventIds, activeRoles]
  )

  const byEvent = new Map<number, Array<{ role: string; staff_name: string; message: string }>>()
  for (const row of rows) {
    byEvent.set(row.event_id, [
      ...(byEvent.get(row.event_id) || []),
      {
        role: row.role,
        staff_name: row.staff_name,
        message: `Auto-fill skipped — ${row.staff_name} unavailable`,
      },
    ])
  }
  return byEvent
}
