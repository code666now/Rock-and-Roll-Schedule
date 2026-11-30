import { NextRequest, NextResponse } from 'next/server'
import { pool, query } from '@/lib/db'
import { getSession } from '@/lib/auth'
import { sendBulkAssignmentEmail, BulkAssignmentShift } from '@/lib/email'
import { recordAssignmentNotification } from '@/lib/notificationTracking'
import { staffActionUrl } from '@/lib/staffInvite'
import { ensureEventStaffingRolesColumn } from '@/lib/eventStaffing'
import { logEventActivity, logAssignmentActivity } from '@/lib/eventWorkspace'
import { maybeMarkPlanningCompleteForVenue, nextMonthValue } from '@/lib/landingRouting'
import { getActiveRoles } from '@/lib/roleConfig'
import { filterActiveRoles } from '@/lib/roles'
import { ensureAssignmentSubRoleSchema, normalizeBarSubRole } from '@/lib/assignmentSchema'

const ROLE_LABELS: Record<string, string> = {
  sound_engineer: 'Sound Engineer',
  bar_staff: 'Bar Staff',
  door_staff: 'Door Staff',
  security: 'Security',
}

function formatEventDate(date: string | Date) {
  const value = date instanceof Date ? date.toISOString() : date
  return value.split('T')[0]
}

function staffMatchesRole(staffRole: string | null | undefined, assignmentRole: string) {
  const normalizedStaffRole = String(staffRole || '').toLowerCase().trim().replace(/\s+/g, '_').replace(/-/g, '_')
  if (assignmentRole === 'sound_engineer') return normalizedStaffRole === 'sound_engineer' || normalizedStaffRole === 'sound' || normalizedStaffRole === 'engineer'
  if (assignmentRole === 'bar_staff') return normalizedStaffRole === 'bar_staff' || normalizedStaffRole === 'bar'
  if (assignmentRole === 'door_staff') return normalizedStaffRole === 'door_staff' || normalizedStaffRole === 'door'
  return normalizedStaffRole === assignmentRole
}

function monthLabelForEvents(events: EventRow[]) {
  const first = events[0]
  if (!first) return ''
  const date = new Date(formatEventDate(first.date) + 'T12:00:00')
  return date.toLocaleDateString('en-US', { month: 'long' })
}

function roleNoun(role: string) {
  if (role === 'bar_staff') return 'bar'
  if (role === 'door_staff') return 'door'
  if (role === 'sound_engineer') return 'sound'
  return 'security'
}

function weekdayName(day: number) {
  const anchor = new Date(2026, 5, 7 + day)
  return anchor.toLocaleDateString('en-US', { weekday: 'long' })
}

type EventRow = {
  id: number
  name: string
  date: string | Date
  time: string | null
  notes: string | null
  staffing_roles: string[] | null
  default_shift_roles: string[]
}

type ExistingAssignment = {
  id: number
  event_id: number
  staff_id: number | null
  notification_sent: boolean
}

export async function POST(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json()
  const eventIds = Array.isArray(body.event_ids)
    ? Array.from(new Set<number>(body.event_ids.map((id: unknown) => Number(id)).filter(Number.isInteger)))
    : []
  const staffId = Number(body.staff_id)
  const role = typeof body.role === 'string' ? body.role : 'sound_engineer'
  const shouldNotify = body.notify !== false

  if (!eventIds.length) return NextResponse.json({ error: 'Select at least one shift' }, { status: 400 })
  if (!Number.isInteger(staffId)) return NextResponse.json({ error: 'Select a staff member' }, { status: 400 })
  if (!ROLE_LABELS[role]) return NextResponse.json({ error: 'Invalid role' }, { status: 400 })
  await ensureAssignmentSubRoleSchema()
  await ensureEventStaffingRolesColumn()
  const activeRoles = await getActiveRoles(session.venueId)
  if (!activeRoles.includes(role)) {
    return NextResponse.json({ error: 'This role is not active for this venue' }, { status: 400 })
  }

  const [staff] = await query<{ id: number; name: string; email: string; role: string; sub_role: string | null; status: string; password_hash: string | null }>(
    'SELECT id, name, email, role, sub_role, status, password_hash FROM staff WHERE id=$1 AND venue_id=$2',
    [staffId, session.venueId]
  )
  if (!staff) return NextResponse.json({ error: 'Staff member not found' }, { status: 404 })
  if (!staffMatchesRole(staff.role, role)) {
    return NextResponse.json({ error: 'Staff member does not match selected role' }, { status: 400 })
  }
  const assignmentSubRole = role === 'bar_staff' ? normalizeBarSubRole(body.sub_role) || normalizeBarSubRole(staff.sub_role) : null

  const events = await query<EventRow>(
    `SELECT e.id, e.name, e.date, e.time, e.notes, e.staffing_roles, v.default_shift_roles
     FROM events e
     JOIN venues v ON v.id = e.venue_id
     WHERE e.venue_id=$1 AND e.id = ANY($2::int[])
     ORDER BY date ASC, time ASC`,
    [session.venueId, eventIds]
  )
  if (!events.length) return NextResponse.json({ error: 'No matching shifts found' }, { status: 404 })
  const staffableEvents = events.filter(event => {
    const eventRoles = event.staffing_roles !== null && event.staffing_roles !== undefined
      ? filterActiveRoles(event.staffing_roles, activeRoles)
      : filterActiveRoles(event.default_shift_roles, activeRoles)
    return eventRoles.includes(role)
  })
  if (!staffableEvents.length) {
    return NextResponse.json({ error: 'None of the selected events need that role' }, { status: 400 })
  }

  const existing = await query<ExistingAssignment>(
    `SELECT id, event_id, staff_id, notification_sent
     FROM assignments
     WHERE venue_id=$1 AND role=$2 AND event_id = ANY($3::int[])`,
    [session.venueId, role, eventIds]
  )
  const existingByEvent = new Map(existing.map(item => [item.event_id, item.staff_id]))
  const toAssign = staffableEvents.filter(event => !existingByEvent.has(event.id))
  const duplicates = staffableEvents.filter(event => existingByEvent.get(event.id) === staffId).map(event => event.id)
  const conflicts = staffableEvents.filter(event => {
    const assignedStaffId = existingByEvent.get(event.id)
    return assignedStaffId !== undefined && assignedStaffId !== staffId
  }).map(event => event.id)

  const client = await pool.connect()
  const assignedIds: number[] = []
  const assignedEventIds: number[] = []
  try {
    await client.query('BEGIN')
    for (const event of toAssign) {
      const result = await client.query<{ id: number }>(
        `INSERT INTO assignments (event_id, staff_id, venue_id, role, sub_role, notification_sent, reminder_sent_at)
         VALUES ($1, $2, $3, $4, $5, false, NULL)
         ON CONFLICT DO NOTHING
         RETURNING id`,
        [event.id, staffId, session.venueId, role, assignmentSubRole]
      )
      if (result.rows[0]) {
        assignedIds.push(result.rows[0].id)
        assignedEventIds.push(event.id)
      }
    }
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK')
    console.error(error)
    return NextResponse.json({ error: 'Bulk assignment failed' }, { status: 500 })
  } finally {
    client.release()
  }

  const assignedEventIdSet = new Set(assignedEventIds)
  for (const event of staffableEvents.filter(event => assignedEventIdSet.has(event.id))) {
    await logAssignmentActivity({
      venueId: session.venueId,
      eventId: event.id,
      role,
      activityType: 'assignment_added',
      staffId: staff.id,
      message: `${staff.name} assigned as ${ROLE_LABELS[role]}.`,
    })
  }

  const unnotifiedExistingEventIds = new Set(
    existing
      .filter(item => item.staff_id === staffId && !item.notification_sent)
      .map(item => item.event_id)
  )
  const notifiableEvents = staffableEvents.filter(event =>
    assignedEventIdSet.has(event.id) || unnotifiedExistingEventIds.has(event.id)
  )
  let emailStatus: 'sent' | 'off' | 'failed' = 'off'
  let notified = 0

  if (shouldNotify && notifiableEvents.length) {
    try {
      const [venue] = await query<{
        name: string
        logo_url: string | null
        accent_color: string | null
        email_footer: string | null
        email_notifications_enabled: boolean
        assignment_emails_enabled: boolean
      }>(
        'SELECT name, logo_url, accent_color, email_footer, email_notifications_enabled, assignment_emails_enabled FROM venues WHERE id=$1',
        [session.venueId]
      )
      const standingRules = await query<{ day_of_week: number }>(
        `SELECT day_of_week
         FROM standing_assignments
         WHERE venue_id=$1 AND staff_id=$2 AND role=$3
           AND (active_until IS NULL OR active_until >= CURRENT_DATE)
         ORDER BY day_of_week`,
        [session.venueId, staff.id, role]
      )
      const standingRuleText = standingRules.length
        ? `You're on ${roleNoun(role)} every ${standingRules.map(rule => weekdayName(rule.day_of_week)).join(', ')} at ${venue?.name || 'the venue'}.`
        : null
      if (venue?.email_notifications_enabled && venue.assignment_emails_enabled && staff.email) {
        const shifts: BulkAssignmentShift[] = notifiableEvents.map(event => ({
          eventName: event.name,
          eventDate: formatEventDate(event.date),
          eventTime: event.time || '',
          notes: event.notes || '',
        }))
        const myShiftsUrl = await staffActionUrl({
          staffId: staff.id,
          hasPasscode: Boolean(staff.password_hash),
        })
        const sent = await sendBulkAssignmentEmail({
          to: staff.email,
          staffName: staff.name,
          roleLabel: ROLE_LABELS[role],
          shifts,
          venueBrand: {
            name: venue.name,
            logoUrl: venue.logo_url,
            accentColor: venue.accent_color,
            emailFooter: venue.email_footer,
          },
          myShiftsUrl,
          monthLabel: monthLabelForEvents(notifiableEvents),
          standingRuleText,
        })
        emailStatus = sent ? 'sent' : 'failed'
        const notificationEventIds = notifiableEvents.map(event => event.id)
        const notificationAssignments = await query<{ id: number }>(
          `SELECT id
           FROM assignments
           WHERE venue_id=$1 AND role=$2 AND staff_id=$3 AND event_id = ANY($4::int[])`,
          [session.venueId, role, staff.id, notificationEventIds]
        )
        const notificationAssignmentIds = notificationAssignments.map(item => item.id)
        await recordAssignmentNotification(notificationAssignmentIds, sent ? 'sent' : 'failed')
        if (sent) {
          notified = notifiableEvents.length
          for (const event of notifiableEvents) {
            await logEventActivity({
              venueId: session.venueId,
              eventId: event.id,
              activityType: 'assignment_email_sent',
              actorType: 'system',
              message: `System: Assignment email sent to ${staff.name} for ${ROLE_LABELS[role]}.`,
              metadata: {
                staff_id: staff.id,
                staff_name: staff.name,
                role,
                role_label: ROLE_LABELS[role],
                notification_channel: 'email',
                notification_type: 'bulk_assignment',
                system_generated: true,
                notification_audit: true,
                staff_visible: false,
              },
            })
          }
        }
      }
    } catch (emailError) {
      console.error('Bulk email error:', emailError)
      emailStatus = 'failed'
    }
  }

  await maybeMarkPlanningCompleteForVenue(session.venueId, nextMonthValue(new Date())).catch(error => {
    console.error('Planning completion check failed:', error)
  })

  return NextResponse.json({
    ok: true,
    selected: eventIds.length,
    matched: staffableEvents.length,
    assigned: assignedIds.length,
    duplicates: duplicates.length,
    conflicts: conflicts.length,
    notified,
    duplicate_event_ids: duplicates,
    conflict_event_ids: conflicts,
    assigned_events: staffableEvents
      .filter(event => assignedEventIdSet.has(event.id))
      .map(event => ({
        id: event.id,
        name: event.name,
        date: formatEventDate(event.date),
        time: event.time,
      })),
    email_status: emailStatus,
  })
}
