import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { getSession } from '@/lib/auth'
import { Assignment } from '@/lib/types'
import { sendAssignmentRemovalEmail } from '@/lib/email'
import { ensureNotificationTrackingSchema } from '@/lib/notificationTracking'
import { eventRoleLabel, logAssignmentActivity } from '@/lib/eventWorkspace'
import { staffActionUrl } from '@/lib/staffInvite'

function formatEventDate(date: string | Date) {
  const value = date instanceof Date ? date.toISOString() : date
  return value.split('T')[0]
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await req.json()
  await ensureNotificationTrackingSchema()
  const [a] = await query<Assignment>(
    `UPDATE assignments
        SET notification_sent=COALESCE($1,notification_sent),
            notification_sent_at = CASE WHEN $1 IS TRUE THEN NOW() ELSE notification_sent_at END,
            notification_status = CASE WHEN $1 IS TRUE THEN 'sent' ELSE notification_status END
      WHERE id=$2 AND venue_id=$3 RETURNING *`,
    [body.notification_sent ?? null, params.id, session.venueId]
  )
  if (!a) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json(a)
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const notifySoundRemoved = req.nextUrl.searchParams.get('notify_sound_removed') === '1'
  const [assignment] = await query<{
    event_id: number
    staff_id: number | null
    role: string
    staff_name: string | null
    staff_email: string | null
    staff_password_hash: string | null
    event_name: string
    event_date: string | Date
    event_time: string | null
    venue_name: string
    venue_contact_name: string | null
    logo_url: string | null
    accent_color: string | null
    email_footer: string | null
    email_notifications_enabled: boolean
    assignment_emails_enabled: boolean
  }>(
    `SELECT a.event_id, a.staff_id, a.role,
            s.name AS staff_name, s.email AS staff_email, s.password_hash AS staff_password_hash,
            e.name AS event_name, e.date AS event_date, e.time AS event_time,
            v.name AS venue_name, COALESCE(NULLIF(e.venue_contact_name, ''), v.venue_contact_name) AS venue_contact_name,
            v.logo_url, v.accent_color, v.email_footer,
            v.email_notifications_enabled, v.assignment_emails_enabled
     FROM assignments a
     LEFT JOIN staff s ON s.id = a.staff_id
     JOIN events e ON e.id = a.event_id
     JOIN venues v ON v.id = a.venue_id
     WHERE a.id=$1 AND a.venue_id=$2`,
    [params.id, session.venueId]
  )
  await query('DELETE FROM assignments WHERE id=$1 AND venue_id=$2', [params.id, session.venueId])
  let emailStatus: 'sent' | 'off' | 'failed' = 'off'
  if (
    notifySoundRemoved &&
    assignment?.role === 'sound_engineer' &&
    assignment.staff_id &&
    assignment.staff_email &&
    assignment.email_notifications_enabled &&
    assignment.assignment_emails_enabled
  ) {
    try {
      const myShiftsUrl = await staffActionUrl({
        staffId: assignment.staff_id,
        hasPasscode: Boolean(assignment.staff_password_hash),
      })
      const sent = await sendAssignmentRemovalEmail({
        to: assignment.staff_email,
        staffName: assignment.staff_name || 'there',
        eventName: assignment.event_name,
        eventDate: formatEventDate(assignment.event_date),
        eventTime: assignment.event_time || '',
        venueBrand: {
          name: assignment.venue_name,
          logoUrl: assignment.logo_url,
          accentColor: assignment.accent_color,
          emailFooter: assignment.email_footer,
        },
        managerName: assignment.venue_contact_name,
        myShiftsUrl,
      })
      emailStatus = sent ? 'sent' : 'failed'
    } catch (emailErr) {
      console.error('Sound removal email error:', emailErr)
      emailStatus = 'failed'
    }
  }
  if (assignment?.staff_id) {
    await logAssignmentActivity({
      venueId: session.venueId,
      eventId: assignment.event_id,
      role: assignment.role,
      activityType: 'assignment_removed',
      previousStaffId: assignment.staff_id,
      message: `${assignment.staff_name || 'Staff'} removed from ${eventRoleLabel(assignment.role)}.`,
    })
  }
  return NextResponse.json({ ok: true, email_status: emailStatus })
}
