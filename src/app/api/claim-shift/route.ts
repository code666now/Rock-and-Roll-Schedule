import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { getStaffSession } from '@/lib/staffInvite'
import { sendClaimEmail } from '@/lib/email'
import { logAssignmentActivity, logEventActivity } from '@/lib/eventWorkspace'

function formatEventDate(date: string | Date) {
  const value = date instanceof Date ? date.toISOString() : date
  return value.split('T')[0]
}

// Claim a shift
export async function POST(req: NextRequest) {
  const session = await getStaffSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    const { event_id } = await req.json()
    if (!event_id) return NextResponse.json({ error: 'event_id required' }, { status: 400 })

    // Verify event belongs to staff's venue
    const [event] = await query<{ id: number; name: string; date: string; time: string | null; notes: string | null }>(
      'SELECT id, name, date, time, notes FROM events WHERE id = $1 AND venue_id = $2',
      [event_id, session.venueId]
    )
    if (!event) return NextResponse.json({ error: 'Event not found' }, { status: 404 })

    // Check not already taken
    const [existing] = await query<{ id: number }>(
      "SELECT id FROM assignments WHERE event_id = $1 AND venue_id = $2 AND role = 'sound_engineer'",
      [event_id, session.venueId]
    )
    if (existing) return NextResponse.json({ error: 'Shift already taken' }, { status: 409 })

    // Claim it
    const [assignment] = await query<{ id: number }>(
      `INSERT INTO assignments (event_id, staff_id, venue_id, role, notification_sent)
       VALUES ($1, $2, $3, 'sound_engineer', false) RETURNING id`,
      [event_id, session.staffId, session.venueId]
    )
    await logAssignmentActivity({
      venueId: session.venueId,
      eventId: Number(event_id),
      role: 'sound_engineer',
      activityType: 'shift_claimed',
      staffId: session.staffId,
      actorType: 'staff',
      actorId: session.staffId,
      message: `${session.staffName} claimed Sound Engineer.`,
    })
    let emailStatus: 'sent' | 'off' | 'failed' = 'off'

    // Send confirmation email
    try {
      const [staff] = await query<{ name: string; email: string }>(
        'SELECT name, email FROM staff WHERE id = $1 AND venue_id = $2', [session.staffId, session.venueId]
      )
      const [venue] = await query<{ name: string; logo_url: string | null; accent_color: string | null; email_footer: string | null; email_notifications_enabled: boolean; assignment_emails_enabled: boolean }>(
        'SELECT name, logo_url, accent_color, email_footer, email_notifications_enabled, assignment_emails_enabled FROM venues WHERE id = $1', [session.venueId]
      )
      if (staff && venue?.email_notifications_enabled && venue.assignment_emails_enabled) {
        const sent = await sendClaimEmail({
          to: staff.email,
          staffName: staff.name,
          eventName: event.name,
          eventDate: formatEventDate(event.date),
          eventTime: event.time || '',
          venueName: venue.name,
          venueBrand: {
            name: venue.name,
            logoUrl: venue.logo_url,
            accentColor: venue.accent_color,
            emailFooter: venue.email_footer,
          },
          notes: event.notes || '',
        })
        emailStatus = sent ? 'sent' : 'failed'
        if (sent) {
          await query('UPDATE assignments SET notification_sent=true WHERE id=$1', [assignment.id])
          await logEventActivity({
            venueId: session.venueId,
            eventId: Number(event_id),
            activityType: 'assignment_email_sent',
            actorType: 'system',
            message: `System: Claim confirmation email sent to ${staff.name} for Sound Engineer.`,
            metadata: {
              assignment_id: assignment.id,
              staff_id: session.staffId,
              staff_name: staff.name,
              role: 'sound_engineer',
              role_label: 'Sound Engineer',
              notification_channel: 'email',
              notification_type: 'claim_confirmation',
              system_generated: true,
              notification_audit: true,
              staff_visible: false,
            },
          })
        }
      }
    } catch (emailErr) { console.error('Claim email error:', emailErr) }
    return NextResponse.json({ ok: true, assignment_id: assignment.id, event, email_status: emailStatus })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Failed to claim shift' }, { status: 500 })
  }
}

// Unclaim a shift
export async function DELETE(req: NextRequest) {
  const session = await getStaffSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    const { event_id } = await req.json()
    const result = await query<{ id: number }>(
      "DELETE FROM assignments WHERE event_id = $1 AND staff_id = $2 AND role = 'sound_engineer' RETURNING id",
      [event_id, session.staffId]
    )
    if (result.length) {
      await logAssignmentActivity({
        venueId: session.venueId,
        eventId: Number(event_id),
        role: 'sound_engineer',
        activityType: 'assignment_removed',
        previousStaffId: session.staffId,
        actorType: 'staff',
        actorId: session.staffId,
        message: `${session.staffName} removed themself from Sound Engineer.`,
      })
    }
    return NextResponse.json({ ok: true })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Failed to unclaim shift' }, { status: 500 })
  }
}
