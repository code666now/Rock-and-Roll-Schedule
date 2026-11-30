import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { createVenueMagicToken, getSession } from '@/lib/auth'
import { sendAvailabilityRequestEmail, sendBulkAssignmentEmail, BulkAssignmentShift } from '@/lib/email'
import { getStaffSession, staffActionUrl } from '@/lib/staffInvite'
import { ensureEventStaffingRolesColumn } from '@/lib/eventStaffing'
import { getCanonicalPublicAppUrl } from '@/lib/appUrl'
import { logAssignmentActivity, logEventActivity } from '@/lib/eventWorkspace'
import { getActiveRoles } from '@/lib/roleConfig'
import { filterActiveRoles } from '@/lib/roles'

function formatEventDate(date: string | Date) {
  const value = date instanceof Date ? date.toISOString() : date
  return value.split('T')[0]
}

const ROLE_LABELS: Record<string, string> = {
  sound_engineer: 'Sound Engineer',
  bar_staff: 'Bar Staff',
  door_staff: 'Door Staff',
  security: 'Security',
}

export async function GET(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const requests = await query(`
    SELECT
      sr.id,
      sr.shift_id,
      sr.staff_id,
      sr.role,
      sr.status,
      sr.created_at,
      s.name AS staff_name,
      s.email AS staff_email,
      e.name AS event_name,
      e.date AS event_date,
      e.time AS event_time
    FROM shift_requests sr
    JOIN staff s ON s.id = sr.staff_id
    JOIN events e ON e.id = sr.shift_id
    WHERE sr.venue_id=$1
    ORDER BY e.date ASC, e.time ASC, sr.created_at ASC
  `, [session.venueId])
  return NextResponse.json(requests)
}

export async function POST(req: NextRequest) {
  const session = await getStaffSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { shift_id, shift_ids, role } = await req.json()
  const requestedIds = Array.isArray(shift_ids) ? shift_ids : [shift_id]
  const shiftIds = Array.from(new Set(requestedIds.map(Number).filter(Number.isInteger)))
  const requestRole = typeof role === 'string' ? role : 'sound_engineer'
  if (!shiftIds.length) return NextResponse.json({ error: 'Select at least one shift' }, { status: 400 })
  await ensureEventStaffingRolesColumn()
  const activeRoles = await getActiveRoles(session.venueId)
  if (!activeRoles.includes(requestRole)) {
    return NextResponse.json({ error: 'This role is not active for this venue' }, { status: 400 })
  }

  const [staff] = await query<{ id: number; name: string; role: string }>(
    'SELECT id, name, role FROM staff WHERE id=$1 AND venue_id=$2',
    [session.staffId, session.venueId]
  )
  if (!staff) return NextResponse.json({ error: 'Staff not found' }, { status: 404 })
  if (staff.role !== requestRole && !(requestRole === 'sound_engineer' && staff.role === 'sound engineer')) {
    return NextResponse.json({ error: 'This shift is not for your role' }, { status: 400 })
  }

  const events = await query<{
    id: number
    name: string
    date: string | Date
    time: string | null
    notes: string | null
    staffing_roles: string[] | null
    default_shift_roles: string[]
    assigned_id: number | null
  }>(
    `SELECT e.id, e.name, e.date, e.time, e.notes, e.staffing_roles, v.default_shift_roles, a.id AS assigned_id
     FROM events e
     JOIN venues v ON v.id = e.venue_id
     LEFT JOIN assignments a ON a.event_id=e.id AND a.venue_id=e.venue_id AND a.role=$3
     WHERE e.id = ANY($1::int[]) AND e.venue_id=$2 AND e.date >= CURRENT_DATE`,
    [shiftIds, session.venueId, requestRole]
  )
  const validEvents = events.filter(event => {
    const eventRoles = event.staffing_roles !== null && event.staffing_roles !== undefined
      ? filterActiveRoles(event.staffing_roles, activeRoles)
      : filterActiveRoles(event.default_shift_roles, activeRoles)
    return eventRoles.includes(requestRole) && !event.assigned_id
  })
  if (!validEvents.length) return NextResponse.json({ error: 'No open shifts found for your role' }, { status: 404 })

  const created: Array<{ id: number; shift_id: number; staff_id: number; role: string; status: string; created_at: string }> = []
  for (const event of validEvents) {
    const [request] = await query<{
      id: number
      shift_id: number
      staff_id: number
      role: string
      status: string
      created_at: string
    }>(
      `INSERT INTO shift_requests (shift_id, staff_id, venue_id, role, status)
       VALUES ($1, $2, $3, $4, 'requested')
       ON CONFLICT (shift_id, staff_id, role)
       DO UPDATE SET status='requested', updated_at=NOW()
       WHERE shift_requests.status = 'declined'
       RETURNING id, shift_id, staff_id, role, status, created_at`,
      [event.id, session.staffId, session.venueId, requestRole]
    )
    if (request) created.push(request)
  }
  if (!created.length) return NextResponse.json({ error: 'You already requested those shifts' }, { status: 409 })

  let manager_email_status: 'sent' | 'off' | 'failed' = 'off'
  try {
    const [venue] = await query<{
      name: string
      slug: string
      contact_email: string | null
      logo_url: string | null
      accent_color: string | null
      email_footer: string | null
    }>(
      'SELECT name, slug, contact_email, logo_url, accent_color, email_footer FROM venues WHERE id=$1',
      [session.venueId]
    )
    const savedContact = venue?.contact_email && !venue.contact_email.includes('example.com') ? venue.contact_email : ''
    const configuredManagerEmail = process.env.MANAGER_NOTIFICATION_EMAIL?.trim()
    const to = configuredManagerEmail || savedContact
    if (venue && to) {
      const origin = getCanonicalPublicAppUrl()
      const token = createVenueMagicToken(session.venueId, venue.slug)
      const reviewUrl = `${origin}/manager/magic?token=${encodeURIComponent(token)}&next=${encodeURIComponent('/schedule')}`
      const createdIds = new Set(created.map(item => item.shift_id))
      const shifts: BulkAssignmentShift[] = validEvents
        .filter(event => createdIds.has(event.id))
        .map(event => ({
          eventName: event.name,
          eventDate: formatEventDate(event.date),
          eventTime: event.time || '',
          notes: event.notes || '',
        }))
      const sent = await sendAvailabilityRequestEmail({
        to,
        staffName: staff.name,
        roleLabel: ROLE_LABELS[requestRole] || requestRole,
        shifts,
        venueBrand: {
          name: venue.name,
          logoUrl: venue.logo_url,
          accentColor: venue.accent_color,
          emailFooter: venue.email_footer,
        },
        reviewUrl,
      })
      manager_email_status = sent ? 'sent' : 'failed'
    }
  } catch (emailError) {
    console.error('Availability manager email error:', emailError)
    manager_email_status = 'failed'
  }

  return NextResponse.json(
    {
      ok: true,
      requested: created.length,
      skipped: shiftIds.length - created.length,
      manager_email_status,
      requests: created,
    },
    { status: 201 }
  )
}

export async function PATCH(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { request_id, request_ids, status } = await req.json()
  const rawRequestIds = Array.isArray(request_ids) ? request_ids : [request_id]
  const requestIds = Array.from(new Set(rawRequestIds.map(Number).filter(Number.isInteger)))
  if (!requestIds.length || !['approved', 'declined'].includes(status)) {
    return NextResponse.json({ error: 'Invalid request update' }, { status: 400 })
  }

  const requests = await query<{
    id: number
    shift_id: number
    staff_id: number
    role: string
    staff_name: string
    staff_email: string
    staff_password_hash: string | null
    event_name: string
    event_date: string | Date
    event_time: string | null
    event_notes: string | null
    venue_name: string
    logo_url: string | null
    accent_color: string | null
    email_footer: string | null
    email_notifications_enabled: boolean
    assignment_emails_enabled: boolean
  }>(`
    SELECT
      sr.id,
      sr.shift_id,
      sr.staff_id,
      sr.role,
      s.name AS staff_name,
      s.email AS staff_email,
      s.password_hash AS staff_password_hash,
      e.name AS event_name,
      e.date AS event_date,
      e.time AS event_time,
      e.notes AS event_notes,
      v.name AS venue_name,
      v.logo_url,
      v.accent_color,
      v.email_footer,
      v.email_notifications_enabled,
      v.assignment_emails_enabled
    FROM shift_requests sr
    JOIN staff s ON s.id = sr.staff_id
    JOIN events e ON e.id = sr.shift_id
    JOIN venues v ON v.id = sr.venue_id
    WHERE sr.id = ANY($1::int[]) AND sr.venue_id=$2 AND sr.status='requested'
    ORDER BY e.date ASC, e.time ASC, sr.created_at ASC
  `, [requestIds, session.venueId])
  if (!requests.length) return NextResponse.json({ error: 'Request not found' }, { status: 404 })

  if (status === 'declined') {
    const updated = await query(
      `UPDATE shift_requests SET status='declined', updated_at=NOW()
       WHERE id = ANY($1::int[]) AND venue_id=$2
       RETURNING id, status`,
      [requests.map(request => request.id), session.venueId]
    )
    return NextResponse.json({ ok: true, updated: updated.length, email_status: 'off' })
  }

  const approved: Array<(typeof requests)[number] & { assignment_id: number }> = []
  const conflicts: number[] = []

  for (const request of requests) {
    const [assignment] = await query<{ id: number }>(
      `INSERT INTO assignments (event_id, staff_id, venue_id, role, notification_sent, reminder_sent_at)
       VALUES ($1, $2, $3, $4, false, NULL)
       ON CONFLICT DO NOTHING
       RETURNING id`,
      [request.shift_id, request.staff_id, session.venueId, request.role]
    )

    if (!assignment) {
      conflicts.push(request.id)
      continue
    }

    approved.push({ ...request, assignment_id: assignment.id })
    await logAssignmentActivity({
      venueId: session.venueId,
      eventId: request.shift_id,
      role: request.role,
      activityType: 'assignment_added',
      staffId: request.staff_id,
      message: `${request.staff_name} approved and assigned as ${ROLE_LABELS[request.role] || request.role}.`,
    })
    await query(
      `UPDATE shift_requests
       SET status=CASE WHEN id=$1 THEN 'approved' ELSE 'declined' END, updated_at=NOW()
       WHERE venue_id=$2 AND shift_id=$3 AND role=$4 AND status='requested'`,
      [request.id, session.venueId, request.shift_id, request.role]
    )
  }

  if (!approved.length) {
    return NextResponse.json({ error: 'Selected shifts already have someone assigned' }, { status: 409 })
  }

  let emailStatus: 'sent' | 'off' | 'failed' = 'off'
  let emailsSent = 0
  let emailsFailed = 0
  const groups = new Map<string, typeof approved>()
  for (const request of approved) {
    const key = `${request.staff_id}:${request.role}`
    groups.set(key, [...(groups.get(key) || []), request])
  }

  for (const group of Array.from(groups.values())) {
    const first = group[0]
    if (!first.email_notifications_enabled || !first.assignment_emails_enabled) continue

    const myShiftsUrl = await staffActionUrl({
      staffId: first.staff_id,
      hasPasscode: Boolean(first.staff_password_hash),
    })
    const sent = await sendBulkAssignmentEmail({
      to: first.staff_email,
      staffName: first.staff_name,
      roleLabel: ROLE_LABELS[first.role] || first.role,
      shifts: group.map(request => ({
        eventName: request.event_name,
        eventDate: formatEventDate(request.event_date),
        eventTime: request.event_time || '',
        notes: request.event_notes || '',
      })),
      venueBrand: {
        name: first.venue_name,
        logoUrl: first.logo_url,
        accentColor: first.accent_color,
        emailFooter: first.email_footer,
      },
      myShiftsUrl,
    })

    if (sent) {
      emailsSent += 1
      await query(
        'UPDATE assignments SET notification_sent=true WHERE id = ANY($1::int[])',
        [group.map(request => request.assignment_id)]
      )
      for (const request of group) {
        await logEventActivity({
          venueId: session.venueId,
          eventId: request.shift_id,
          activityType: 'assignment_email_sent',
          actorType: 'system',
          message: `System: Assignment email sent to ${request.staff_name} for ${ROLE_LABELS[request.role] || request.role}.`,
          metadata: {
            assignment_id: request.assignment_id,
            shift_request_id: request.id,
            staff_id: request.staff_id,
            staff_name: request.staff_name,
            role: request.role,
            role_label: ROLE_LABELS[request.role] || request.role,
            notification_channel: 'email',
            notification_type: 'approved_open_shift',
            system_generated: true,
            notification_audit: true,
            staff_visible: false,
          },
        })
      }
    } else {
      emailsFailed += 1
    }
  }

  if (emailsSent > 0 && emailsFailed === 0) emailStatus = 'sent'
  else if (emailsFailed > 0) emailStatus = 'failed'

  return NextResponse.json({
    ok: true,
    approved: approved.length,
    conflicts: conflicts.length,
    emails_sent: emailsSent,
    email_status: emailStatus,
  })
}
