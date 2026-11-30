import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { getSession } from '@/lib/auth'
import { Assignment } from '@/lib/types'
import { sendAssignmentEmail } from '@/lib/email'
import { ensureNotificationTrackingSchema, recordAssignmentNotification } from '@/lib/notificationTracking'
import { staffActionUrl } from '@/lib/staffInvite'
import { ensureEventStaffingRolesColumn } from '@/lib/eventStaffing'
import { eventRoleLabel, logAssignmentActivity, logEventActivity } from '@/lib/eventWorkspace'
import { maybeMarkPlanningCompleteForVenue, nextMonthValue } from '@/lib/landingRouting'
import { getActiveRoles } from '@/lib/roleConfig'
import { filterActiveRoles } from '@/lib/roles'
import { ensureAssignmentSubRoleSchema, normalizeBarSubRole } from '@/lib/assignmentSchema'

function formatEventDate(date: string | Date) {
  const value = date instanceof Date ? date.toISOString() : date
  return value.split('T')[0]
}

function staffMatchesRole(staffRole: string | null | undefined, assignmentRole: string) {
  const normalize = (value: string | null | undefined) => String(value || '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '_')
    .replace(/-/g, '_')
  const normalizedStaffRole = normalize(staffRole)
  const normalizedAssignmentRole = normalize(assignmentRole)
  if (normalizedAssignmentRole === 'sound_engineer') {
    return normalizedStaffRole === 'sound_engineer' || normalizedStaffRole === 'sound' || normalizedStaffRole === 'engineer'
  }
  if (normalizedAssignmentRole === 'bar_staff') return normalizedStaffRole === 'bar_staff' || normalizedStaffRole === 'bar'
  if (normalizedAssignmentRole === 'door_staff') return normalizedStaffRole === 'door_staff' || normalizedStaffRole === 'door'
  return normalizedStaffRole === normalizedAssignmentRole
}

export async function GET(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    await ensureAssignmentSubRoleSchema()
    await ensureNotificationTrackingSchema()
    const assignments = await query<Assignment>(`
      SELECT a.*, s.name AS staff_name, s.email AS staff_email,
             e.name AS event_name, e.date AS event_date, e.time AS event_time, e.notes AS event_notes,
             (
               SELECT (ea.metadata->>'standing_assignment_id')::int
               FROM event_activity ea
               WHERE ea.venue_id=a.venue_id
                 AND ea.event_id=a.event_id
                 AND ea.activity_type='assignment_added'
                 AND ea.metadata->>'assignment_source'='standing_assignment'
                 AND (ea.metadata->>'assignment_id')::int=a.id
                 AND (ea.metadata->>'staff_id')::int=a.staff_id
                 AND NOT EXISTS (
                   SELECT 1
                   FROM event_activity newer
                   WHERE newer.venue_id=a.venue_id
                     AND newer.event_id=a.event_id
                     AND newer.created_at > ea.created_at
                     AND newer.activity_type IN ('assignment_changed', 'assignment_removed')
                     AND newer.metadata->>'role'=a.role
                 )
               ORDER BY ea.created_at DESC
               LIMIT 1
             ) AS standing_assignment_id,
             (
               SELECT ea.metadata->>'shift_start_time'
               FROM event_activity ea
               WHERE ea.venue_id=a.venue_id
                 AND ea.event_id=a.event_id
                 AND ea.activity_type='assignment_added'
                 AND ea.metadata->>'assignment_source'='standing_assignment'
                 AND (ea.metadata->>'assignment_id')::int=a.id
                 AND (ea.metadata->>'staff_id')::int=a.staff_id
                 AND NOT EXISTS (
                   SELECT 1
                   FROM event_activity newer
                   WHERE newer.venue_id=a.venue_id
                     AND newer.event_id=a.event_id
                     AND newer.created_at > ea.created_at
                     AND newer.activity_type IN ('assignment_changed', 'assignment_removed')
                     AND newer.metadata->>'role'=a.role
                 )
               ORDER BY ea.created_at DESC
               LIMIT 1
             ) AS standing_shift_start_time,
             (
               SELECT ea.metadata->>'shift_end_time'
               FROM event_activity ea
               WHERE ea.venue_id=a.venue_id
                 AND ea.event_id=a.event_id
                 AND ea.activity_type='assignment_added'
                 AND ea.metadata->>'assignment_source'='standing_assignment'
                 AND (ea.metadata->>'assignment_id')::int=a.id
                 AND (ea.metadata->>'staff_id')::int=a.staff_id
                 AND NOT EXISTS (
                   SELECT 1
                   FROM event_activity newer
                   WHERE newer.venue_id=a.venue_id
                     AND newer.event_id=a.event_id
                     AND newer.created_at > ea.created_at
                     AND newer.activity_type IN ('assignment_changed', 'assignment_removed')
                     AND newer.metadata->>'role'=a.role
                 )
               ORDER BY ea.created_at DESC
               LIMIT 1
             ) AS standing_shift_end_time
      FROM assignments a
      JOIN staff s ON s.id = a.staff_id
      JOIN events e ON e.id = a.event_id
      WHERE a.venue_id = $1
      ORDER BY e.date ASC
    `, [session.venueId])
    return NextResponse.json(assignments, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Failed to fetch assignments' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    const { event_id, staff_id, role, notify, sub_role, replace_assignment_id } = await req.json()
    if (!event_id || !staff_id) return NextResponse.json({ error: 'event_id and staff_id required' }, { status: 400 })
    await ensureAssignmentSubRoleSchema()
    await ensureEventStaffingRolesColumn()
    const assignmentRole = role || 'sound_engineer'
    const activeRoles = await getActiveRoles(session.venueId)
    if (!activeRoles.includes(assignmentRole)) {
      return NextResponse.json({ error: 'This role is not active for this venue' }, { status: 400 })
    }
    const [event] = await query<{ staffing_roles: string[] | null; default_shift_roles: string[] }>(
      `SELECT e.staffing_roles, v.default_shift_roles
       FROM events e
       JOIN venues v ON v.id = e.venue_id
       WHERE e.id=$1 AND e.venue_id=$2`,
      [event_id, session.venueId]
    )
    if (!event) return NextResponse.json({ error: 'Event not found' }, { status: 404 })
    const eventRoles = event.staffing_roles !== null && event.staffing_roles !== undefined
      ? filterActiveRoles(event.staffing_roles, activeRoles)
      : filterActiveRoles(event.default_shift_roles, activeRoles)
    if (!eventRoles.includes(assignmentRole)) {
      return NextResponse.json({ error: 'This event does not need that role' }, { status: 400 })
    }
    const requestedSubRole = assignmentRole === 'bar_staff' ? normalizeBarSubRole(sub_role) : null
    const [replacementAssignment] = Number.isInteger(Number(replace_assignment_id))
      ? await query<{ id: number; staff_id: number | null; staff_name: string | null }>(
        `SELECT a.id, a.staff_id, s.name AS staff_name
         FROM assignments a
         LEFT JOIN staff s ON s.id = a.staff_id
         WHERE a.id=$1 AND a.event_id=$2 AND a.venue_id=$3 AND a.role=$4`,
        [Number(replace_assignment_id), event_id, session.venueId, assignmentRole]
      )
      : []
    const [previousAssignment] = replacementAssignment ? [replacementAssignment] : await query<{ staff_id: number | null; staff_name: string | null }>(
      `SELECT a.staff_id, s.name AS staff_name
       FROM assignments a
       LEFT JOIN staff s ON s.id = a.staff_id
       WHERE a.event_id=$1 AND a.venue_id=$2 AND a.role=$3
         AND ($4::text IS NULL OR a.sub_role=$4)
       ORDER BY a.created_at ASC
       LIMIT 1`,
      [event_id, session.venueId, assignmentRole, requestedSubRole]
    )
    const [newStaff] = await query<{ name: string; role: string; sub_role: string | null; status: string }>(
      'SELECT name, role, sub_role, status FROM staff WHERE id=$1 AND venue_id=$2',
      [staff_id, session.venueId]
    )
    if (!newStaff) return NextResponse.json({ error: 'Staff member not found' }, { status: 404 })
    if (!staffMatchesRole(newStaff.role, assignmentRole)) {
      return NextResponse.json({ error: 'Staff member does not match selected role' }, { status: 400 })
    }
    const assignmentSubRole = assignmentRole === 'bar_staff'
      ? requestedSubRole || normalizeBarSubRole(newStaff.sub_role)
      : null
    if (requestedSubRole && normalizeBarSubRole(newStaff.sub_role) !== requestedSubRole) {
      return NextResponse.json({ error: `Staff member is not a ${requestedSubRole === 'bar_back' ? 'bar back' : 'bartender'}` }, { status: 400 })
    }
    if (assignmentRole === 'bar_staff' && !assignmentSubRole) {
      return NextResponse.json({ error: 'Choose bartender or bar back' }, { status: 400 })
    }
    if (replacementAssignment) {
      await query('DELETE FROM assignments WHERE id=$1 AND venue_id=$2', [replacementAssignment.id, session.venueId])
    } else if (assignmentRole !== 'bar_staff' && previousAssignment) {
      await query('DELETE FROM assignments WHERE event_id=$1 AND venue_id=$2 AND role=$3', [event_id, session.venueId, assignmentRole])
    }
    let [assignment] = await query<Assignment>(`
      INSERT INTO assignments (event_id, staff_id, venue_id, role, sub_role, notification_sent, reminder_sent_at)
      VALUES ($1, $2, $3, $4, $5, false, NULL)
      ON CONFLICT DO NOTHING
      RETURNING *
    `, [event_id, staff_id, session.venueId, assignmentRole, assignmentSubRole])
    if (!assignment) {
      ;[assignment] = await query<Assignment>(
        `SELECT * FROM assignments WHERE event_id=$1 AND venue_id=$2 AND staff_id=$3 AND role=$4 LIMIT 1`,
        [event_id, session.venueId, staff_id, assignmentRole]
      )
    }
    if (!assignment) return NextResponse.json({ error: 'Staff member is already assigned to this show' }, { status: 400 })
    if (newStaff && previousAssignment?.staff_id !== staff_id) {
      const roleLabel = eventRoleLabel(assignmentRole)
      await logAssignmentActivity({
        venueId: session.venueId,
        eventId: Number(event_id),
        role: assignmentRole,
        activityType: previousAssignment?.staff_id ? 'assignment_changed' : 'assignment_added',
        staffId: Number(staff_id),
        previousStaffId: previousAssignment?.staff_id ?? null,
        message: previousAssignment?.staff_id
          ? `${roleLabel} changed from ${previousAssignment.staff_name || 'Unassigned'} to ${newStaff.name}.`
          : `${newStaff.name} assigned as ${roleLabel}.`,
      })
    }
    let emailStatus: 'sent' | 'off' | 'failed' = 'off'
    // Admin dropdown assignments are silent by default. Monthly/bulk notifications
    // should go through the explicit Assign & Notify action.
    if (notify === true) try {
      const [details] = await query<Record<string, unknown>>(`
        SELECT s.id AS staff_id, s.name AS staff_name, s.email AS staff_email, s.password_hash AS staff_password_hash,
               e.name AS event_name, e.date AS event_date, e.time AS event_time, e.notes AS event_notes,
               v.name AS venue_name, v.logo_url, v.accent_color, v.email_footer,
               v.email_notifications_enabled, v.assignment_emails_enabled
        FROM assignments a
        JOIN staff s ON s.id = a.staff_id
        JOIN events e ON e.id = a.event_id
        JOIN venues v ON v.id = a.venue_id
        WHERE a.id = $1
      `, [assignment.id])
      if (details?.email_notifications_enabled && details.assignment_emails_enabled && details.staff_email) {
        const myShiftsUrl = await staffActionUrl({
          staffId: details.staff_id as number,
          hasPasscode: Boolean(details.staff_password_hash),
        })
        const sent = await sendAssignmentEmail({
          to: details.staff_email as string,
          staffName: details.staff_name as string,
          eventName: details.event_name as string,
          eventDate: formatEventDate(details.event_date as string | Date),
          eventTime: details.event_time as string || '',
          venueName: details.venue_name as string,
          venueBrand: {
            name: details.venue_name as string,
            logoUrl: details.logo_url as string | null,
            accentColor: details.accent_color as string | null,
            emailFooter: details.email_footer as string | null,
          },
          notes: details.event_notes as string || '',
          myShiftsUrl,
        })
        emailStatus = sent ? 'sent' : 'failed'
        await recordAssignmentNotification([assignment.id], sent ? 'sent' : 'failed')
        if (sent) {
          await logEventActivity({
            venueId: session.venueId,
            eventId: Number(event_id),
            activityType: 'assignment_email_sent',
            actorType: 'system',
            message: `System: Assignment email sent to ${details.staff_name as string} for ${eventRoleLabel(assignmentRole)}.`,
            metadata: {
              assignment_id: assignment.id,
              staff_id: details.staff_id,
              staff_name: details.staff_name,
              role: assignmentRole,
              role_label: eventRoleLabel(assignmentRole),
              notification_channel: 'email',
              notification_type: 'assignment',
              system_generated: true,
              notification_audit: true,
              staff_visible: false,
            },
          })
        }
      }
    } catch (emailErr) { console.error('Email error:', emailErr) }
    await maybeMarkPlanningCompleteForVenue(session.venueId, nextMonthValue(new Date())).catch(error => {
      console.error('Planning completion check failed:', error)
    })
    return NextResponse.json({ ...assignment, email_status: emailStatus }, { status: 201 })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Failed to create assignment' }, { status: 500 })
  }
}
