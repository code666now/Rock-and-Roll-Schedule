import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { getSession } from '@/lib/auth'
import { sendSoundShiftOfferEmail } from '@/lib/email'
import { createShiftOfferToken, shiftOfferResponseUrl } from '@/lib/shiftOfferTokens'
import { logEventActivity } from '@/lib/eventWorkspace'

function formatEventDate(date: string | Date) {
  const value = date instanceof Date ? date.toISOString() : date
  return value.split('T')[0]
}

function isSoundRole(role: string | null | undefined) {
  const normalized = String(role || '').toLowerCase().trim().replace(/\s+/g, '_').replace(/-/g, '_')
  return normalized === 'sound_engineer' || normalized === 'sound' || normalized === 'engineer'
}

export async function POST(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  try {
    const { event_id, staff_id } = await req.json()
    if (!event_id || !staff_id) return NextResponse.json({ error: 'event_id and staff_id required' }, { status: 400 })

    const [event] = await query<Record<string, unknown>>(
      `SELECT e.id, e.name, e.date, e.time, e.notes, e.staffing_roles,
              v.name AS venue_name, v.default_shift_roles, v.logo_url, v.accent_color, v.email_footer,
              v.email_notifications_enabled, v.assignment_emails_enabled
       FROM events e
       JOIN venues v ON v.id = e.venue_id
       WHERE e.id=$1 AND e.venue_id=$2`,
      [event_id, session.venueId]
    )
    if (!event) return NextResponse.json({ error: 'Event not found' }, { status: 404 })

    const eventRoles = Array.isArray(event.staffing_roles)
      ? event.staffing_roles as string[]
      : Array.isArray(event.default_shift_roles)
        ? event.default_shift_roles as string[]
        : []
    if (!eventRoles.includes('sound_engineer')) {
      return NextResponse.json({ error: 'This event does not need Sound' }, { status: 400 })
    }

    const [existing] = await query<{ id: number }>(
      `SELECT id FROM assignments WHERE event_id=$1 AND venue_id=$2 AND role='sound_engineer' LIMIT 1`,
      [event_id, session.venueId]
    )
    if (existing) return NextResponse.json({ error: 'Sound is already assigned for this event' }, { status: 400 })

    const [staff] = await query<{ id: number; name: string; email: string | null; role: string | null; status: string | null }>(
      `SELECT id, name, email, role, status FROM staff WHERE id=$1 AND venue_id=$2`,
      [staff_id, session.venueId]
    )
    if (!staff) return NextResponse.json({ error: 'Engineer not found' }, { status: 404 })
    if (staff.status !== 'active') return NextResponse.json({ error: 'Engineer must be active before receiving offers' }, { status: 400 })
    if (!isSoundRole(staff.role)) return NextResponse.json({ error: 'Choose a Sound Engineer' }, { status: 400 })
    if (!staff.email) return NextResponse.json({ error: 'Engineer does not have an email address' }, { status: 400 })
    if (!event.email_notifications_enabled || !event.assignment_emails_enabled) {
      return NextResponse.json({ error: 'Email notifications are off for this venue' }, { status: 400 })
    }

    const expiresAt = Math.floor(Date.now() / 1000) + 7 * 24 * 60 * 60
    const base = {
      venueId: session.venueId,
      eventId: Number(event_id),
      staffId: Number(staff_id),
      role: 'sound_engineer' as const,
      exp: expiresAt,
    }
    const sent = await sendSoundShiftOfferEmail({
      to: staff.email,
      staffName: staff.name,
      eventName: String(event.name),
      eventDate: formatEventDate(event.date as string | Date),
      eventTime: String(event.time || ''),
      venueBrand: {
        name: String(event.venue_name),
        logoUrl: event.logo_url as string | null,
        accentColor: event.accent_color as string | null,
        emailFooter: event.email_footer as string | null,
      },
      notes: event.notes as string | null,
      acceptUrl: shiftOfferResponseUrl(createShiftOfferToken({ ...base, action: 'accept' })),
      declineUrl: shiftOfferResponseUrl(createShiftOfferToken({ ...base, action: 'decline' })),
    })
    if (!sent) return NextResponse.json({ error: 'Offer email failed' }, { status: 500 })

    await logEventActivity({
      venueId: session.venueId,
      eventId: Number(event_id),
      activityType: 'shift_offer_sent',
      message: `System: Sound shift offer sent to ${staff.name}.`,
      actorType: 'admin',
      actorId: null,
      metadata: {
        role: 'sound_engineer',
        staff_id: staff.id,
        staff_name: staff.name,
        notification_channel: 'email',
        notification_type: 'sound_shift_offer',
        staff_visible: false,
      },
    })

    return NextResponse.json({ ok: true, staff_name: staff.name })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Failed to send sound offer' }, { status: 500 })
  }
}
