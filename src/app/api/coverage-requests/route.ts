import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { createVenueMagicToken, getSession } from '@/lib/auth'
import { ensureCoverageRequestSchema } from '@/lib/coverageRequests'
import { sendCoverageRequestEmail, sendCoverageResolvedEmail } from '@/lib/email'
import { getStaffSession, staffActionUrl } from '@/lib/staffInvite'
import { getCanonicalPublicAppUrl, getPublicAppUrl } from '@/lib/appUrl'
import { logAssignmentActivity } from '@/lib/eventWorkspace'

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

export async function GET(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  await ensureCoverageRequestSchema()
  const requests = await query(`
    SELECT
      cr.id,
      cr.assignment_id,
      cr.event_id,
      cr.role,
      cr.note,
      cr.status,
      cr.created_at,
      os.name AS original_staff_name,
      os.email AS original_staff_email,
      e.name AS event_name,
      e.date AS event_date,
      e.time AS event_time,
      COALESCE(
        json_agg(
          json_build_object(
            'id', cv.id,
            'staff_id', cv.staff_id,
            'staff_name', vs.name,
            'staff_email', vs.email,
            'status', cv.status,
            'created_at', cv.created_at
          )
          ORDER BY cv.created_at ASC
        ) FILTER (WHERE cv.id IS NOT NULL),
        '[]'
      ) AS volunteers
    FROM coverage_requests cr
    JOIN events e ON e.id=cr.event_id
    LEFT JOIN staff os ON os.id=cr.original_staff_id
    LEFT JOIN coverage_volunteers cv ON cv.coverage_request_id=cr.id
    LEFT JOIN staff vs ON vs.id=cv.staff_id
    WHERE cr.venue_id=$1
    GROUP BY cr.id, os.name, os.email, e.name, e.date, e.time
    ORDER BY CASE WHEN cr.status='coverage_needed' THEN 0 ELSE 1 END, e.date ASC, e.time ASC
  `, [session.venueId])
  return NextResponse.json(requests)
}

export async function POST(req: NextRequest) {
  const session = await getStaffSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  await ensureCoverageRequestSchema()
  const { assignment_id, note } = await req.json()
  const assignmentId = Number(assignment_id)
  if (!Number.isInteger(assignmentId)) return NextResponse.json({ error: 'Assignment required' }, { status: 400 })

  const [details] = await query<{
    assignment_id: number
    event_id: number
    role: string
    staff_id: number
    staff_name: string
    event_name: string
    event_date: string | Date
    event_time: string | null
    venue_name: string
    slug: string
    logo_url: string | null
    accent_color: string | null
    email_footer: string | null
    email_notifications_enabled: boolean
    assignment_emails_enabled: boolean
    assistant_prep_notes: string | null
    engineer_notes: string | null
    estimated_setup: string | null
  }>(`
    SELECT
      a.id AS assignment_id,
      a.event_id,
      a.role,
      a.staff_id,
      s.name AS staff_name,
      e.name AS event_name,
      e.date AS event_date,
      e.time AS event_time,
      e.assistant_prep_notes,
      e.engineer_notes,
      e.estimated_setup,
      v.name AS venue_name,
      v.slug,
      v.logo_url,
      v.accent_color,
      v.email_footer,
      v.email_notifications_enabled,
      v.assignment_emails_enabled
    FROM assignments a
    JOIN staff s ON s.id=a.staff_id
    JOIN events e ON e.id=a.event_id
    JOIN venues v ON v.id=a.venue_id
    WHERE a.id=$1 AND a.venue_id=$2 AND a.staff_id=$3
  `, [assignmentId, session.venueId, session.staffId])
  if (!details) return NextResponse.json({ error: 'Shift assignment not found' }, { status: 404 })

  const [coverage] = await query<{ id: number }>(
    `INSERT INTO coverage_requests (assignment_id, event_id, venue_id, role, original_staff_id, note, status)
     VALUES ($1,$2,$3,$4,$5,$6,'coverage_needed')
     ON CONFLICT (assignment_id) WHERE status='coverage_needed'
     DO UPDATE SET note=EXCLUDED.note, updated_at=NOW()
     RETURNING id`,
    [details.assignment_id, details.event_id, session.venueId, details.role, session.staffId, typeof note === 'string' ? note.trim() || null : null]
  )

  let notified = 0
  let emailStatus: 'sent' | 'off' | 'failed' = 'off'
  if (details.email_notifications_enabled && details.assignment_emails_enabled) {
    const available = await query<{ staff_id: number }>(
      `SELECT staff_id FROM shift_requests
       WHERE venue_id=$1 AND shift_id=$2 AND role=$3 AND status IN ('requested','approved')`,
      [session.venueId, details.event_id, details.role]
    )
    const availableIds = available.map(row => row.staff_id)
    const eligible = await query<{ id: number; name: string; email: string; password_hash: string | null }>(
      `SELECT id, name, email, password_hash
       FROM staff
       WHERE venue_id=$1
         AND id <> $2
         AND COALESCE(status, 'active')='active'
         AND (role=$3 OR ($3='sound_engineer' AND role='sound engineer'))
         AND ($4::int[] IS NULL OR id = ANY($4::int[]))
       ORDER BY name ASC`,
      [session.venueId, session.staffId, details.role, availableIds.length ? availableIds : null]
    )
    const staffToEmail = eligible.length ? eligible : await query<{ id: number; name: string; email: string; password_hash: string | null }>(
      `SELECT id, name, email, password_hash
       FROM staff
       WHERE venue_id=$1
         AND id <> $2
         AND COALESCE(status, 'active')='active'
         AND (role=$3 OR ($3='sound_engineer' AND role='sound engineer'))
       ORDER BY name ASC`,
      [session.venueId, session.staffId, details.role]
    )
    for (const staff of staffToEmail) {
      const magicUrl = await staffActionUrl({ staffId: staff.id, hasPasscode: Boolean(staff.password_hash) })
      const token = new URL(magicUrl).searchParams.get('token') || ''
      const coverUrl = `${getCanonicalPublicAppUrl()}/coverage/volunteer?request=${coverage.id}&token=${encodeURIComponent(token)}`
      const declineUrl = `${getCanonicalPublicAppUrl()}/coverage/decline?request=${coverage.id}&token=${encodeURIComponent(token)}`
      const prepNotes = [
        details.assistant_prep_notes ? `Assistant prep:\n${details.assistant_prep_notes}` : '',
        details.engineer_notes ? `Engineer notes:\n${details.engineer_notes}` : '',
        details.estimated_setup ? `Estimated setup:\n${details.estimated_setup}` : '',
      ].filter(Boolean).join('\n\n')
      const sent = await sendCoverageRequestEmail({
        to: staff.email,
        staffName: staff.name,
        eventName: details.event_name,
        eventDate: formatEventDate(details.event_date),
        eventTime: details.event_time || '',
        venueBrand: {
          name: details.venue_name,
          logoUrl: details.logo_url,
          accentColor: details.accent_color,
          emailFooter: details.email_footer,
        },
        roleLabel: ROLE_LABELS[details.role] || details.role,
        originalStaffName: details.staff_name,
        note: typeof note === 'string' ? note : '',
        prepNotes,
        coverUrl,
        declineUrl,
      })
      if (sent) notified += 1
    }
    emailStatus = notified > 0 ? 'sent' : 'failed'
  }

  try {
    const token = createVenueMagicToken(session.venueId, details.slug)
    const managerUrl = `${getPublicAppUrl(req)}/manager/magic?token=${encodeURIComponent(token)}&next=${encodeURIComponent('/schedule')}`
    // Keep the manager notification lightweight for now; eligible staff get the main blast.
    void managerUrl
  } catch {}

  return NextResponse.json({ ok: true, coverage_request_id: coverage.id, notified, email_status: emailStatus }, { status: 201 })
}

export async function PATCH(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  await ensureCoverageRequestSchema()
  const { coverage_request_id, volunteer_staff_id } = await req.json()
  const requestId = Number(coverage_request_id)
  const volunteerStaffId = Number(volunteer_staff_id)
  if (!Number.isInteger(requestId) || !Number.isInteger(volunteerStaffId)) {
    return NextResponse.json({ error: 'Coverage request and volunteer are required' }, { status: 400 })
  }

  const [request] = await query<{
    id: number
    assignment_id: number | null
    event_id: number
    role: string
    original_staff_id: number | null
    original_staff_name: string | null
    original_staff_email: string | null
    volunteer_name: string
    volunteer_email: string
    event_name: string
    event_date: string | Date
    event_time: string | null
    venue_name: string
    logo_url: string | null
    accent_color: string | null
    email_footer: string | null
  }>(`
    SELECT
      cr.id,
      cr.assignment_id,
      cr.event_id,
      cr.role,
      cr.original_staff_id,
      os.name AS original_staff_name,
      os.email AS original_staff_email,
      vs.name AS volunteer_name,
      vs.email AS volunteer_email,
      e.name AS event_name,
      e.date AS event_date,
      e.time AS event_time,
      v.name AS venue_name,
      v.logo_url,
      v.accent_color,
      v.email_footer
    FROM coverage_requests cr
    JOIN coverage_volunteers cv ON cv.coverage_request_id=cr.id AND cv.staff_id=$3 AND cv.status='volunteer'
    JOIN staff vs ON vs.id=cv.staff_id
    LEFT JOIN staff os ON os.id=cr.original_staff_id
    JOIN events e ON e.id=cr.event_id
    JOIN venues v ON v.id=cr.venue_id
    WHERE cr.id=$1 AND cr.venue_id=$2 AND cr.status='coverage_needed'
  `, [requestId, session.venueId, volunteerStaffId])
  if (!request) return NextResponse.json({ error: 'Coverage volunteer not found' }, { status: 404 })

  const [assignment] = await query<{ id: number }>(
    `INSERT INTO assignments (event_id, staff_id, venue_id, role, notification_sent, reminder_sent_at)
     VALUES ($1,$2,$3,$4,false,NULL)
     ON CONFLICT (event_id, role)
     DO UPDATE SET staff_id=EXCLUDED.staff_id, notification_sent=false, reminder_sent_at=NULL
     RETURNING id`,
    [request.event_id, volunteerStaffId, session.venueId, request.role]
  )
  await logAssignmentActivity({
    venueId: session.venueId,
    eventId: request.event_id,
    role: request.role,
    activityType: 'coverage_resolved',
    staffId: volunteerStaffId,
    previousStaffId: request.original_staff_id,
    message: `Coverage approved. ${request.volunteer_name} replaced ${request.original_staff_name || 'the original staff member'} as ${ROLE_LABELS[request.role] || request.role}.`,
  })

  await query(
    `UPDATE coverage_requests
     SET status='resolved', approved_volunteer_staff_id=$1, assignment_id=$2, updated_at=NOW(), resolved_at=NOW()
     WHERE id=$3 AND venue_id=$4`,
    [volunteerStaffId, assignment.id, request.id, session.venueId]
  )
  await query(
    `UPDATE coverage_volunteers
     SET status=CASE WHEN staff_id=$1 THEN 'approved' ELSE 'declined' END, updated_at=NOW()
     WHERE coverage_request_id=$2 AND venue_id=$3`,
    [volunteerStaffId, request.id, session.venueId]
  )

  const venueBrand = {
    name: request.venue_name,
    logoUrl: request.logo_url,
    accentColor: request.accent_color,
    emailFooter: request.email_footer,
  }
  let emailsSent = 0
  const eventDate = formatEventDate(request.event_date)
  const eventTime = request.event_time || ''
  const newSent = await sendCoverageResolvedEmail({
    to: request.volunteer_email,
    staffName: request.volunteer_name,
    eventName: request.event_name,
    eventDate,
    eventTime,
    venueBrand,
    message: 'Coverage approved. This shift is now assigned to you:',
  })
  if (newSent) emailsSent += 1
  if (request.original_staff_email && request.original_staff_name) {
    const originalSent = await sendCoverageResolvedEmail({
      to: request.original_staff_email,
      staffName: request.original_staff_name,
      eventName: request.event_name,
      eventDate,
      eventTime,
      venueBrand,
      message: 'Coverage approved. You have been removed from this shift:',
    })
    if (originalSent) emailsSent += 1
  }

  return NextResponse.json({ ok: true, assignment_id: assignment.id, emails_sent: emailsSent })
}
