import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { verifyShiftOfferToken } from '@/lib/shiftOfferTokens'
import { logAssignmentActivity, logEventActivity } from '@/lib/eventWorkspace'

function htmlPage(title: string, body: string, tone: 'success' | 'muted' | 'warning' = 'muted') {
  const color = tone === 'success' ? '#67b894' : tone === 'warning' ? '#dcb24f' : '#e8e6df'
  return new NextResponse(
    '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>' + title + '</title>' +
    '<style>body{margin:0;background:#080808;color:#e8e6df;font-family:Arial,sans-serif;display:grid;min-height:100vh;place-items:center;padding:24px}' +
    'main{width:min(560px,100%);border:1px solid rgba(232,230,223,.16);border-radius:10px;background:#121212;padding:32px;text-align:center;box-shadow:0 24px 80px rgba(0,0,0,.45)}' +
    'small{display:block;color:#dfff2f;font:700 12px monospace;letter-spacing:.14em;text-transform:uppercase;margin-bottom:14px}' +
    'h1{margin:0 0 14px;font-size:34px;line-height:1.05;text-transform:uppercase;color:' + color + '}' +
    'p{margin:0;color:#a8a6a0;font-size:16px;line-height:1.5}</style></head><body><main>' +
    '<small>RR Schedule</small><h1>' + title + '</h1><p>' + body + '</p></main></body></html>',
    { headers: { 'Content-Type': 'text/html; charset=utf-8' } }
  )
}

function formatDate(date: string | Date) {
  const value = date instanceof Date ? date.toISOString() : date
  return value.split('T')[0]
}

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get('token') || ''
  const payload = verifyShiftOfferToken(token)
  if (!payload) return htmlPage('Link expired', 'This sound offer link is no longer valid. Please contact the venue.', 'warning')

  try {
    const [details] = await query<{
      event_name: string
      event_date: string | Date
      staff_name: string
      existing_assignment_id: number | null
    }>(
      `SELECT e.name AS event_name, e.date AS event_date, s.name AS staff_name,
              (
                SELECT id FROM assignments
                WHERE event_id=e.id AND venue_id=e.venue_id AND role='sound_engineer'
                LIMIT 1
              ) AS existing_assignment_id
       FROM events e
       JOIN staff s ON s.id=$3 AND s.venue_id=e.venue_id
       WHERE e.id=$1 AND e.venue_id=$2`,
      [payload.eventId, payload.venueId, payload.staffId]
    )
    if (!details) return htmlPage('Shift not found', 'This shift is no longer available.', 'warning')

    if (payload.action === 'decline') {
      await logEventActivity({
        venueId: payload.venueId,
        eventId: payload.eventId,
        activityType: 'shift_offer_declined',
        actorType: 'staff',
        actorId: payload.staffId,
        message: `System: ${details.staff_name} declined the sound shift offer.`,
        metadata: {
          role: 'sound_engineer',
          staff_id: payload.staffId,
          staff_name: details.staff_name,
          staff_visible: false,
        },
      })
      return htmlPage('Thanks for letting us know', 'You declined the sound shift for ' + details.event_name + '.', 'muted')
    }

    if (details.existing_assignment_id) {
      return htmlPage('Already filled', 'Someone is already on sound for this show. Nothing changed.', 'warning')
    }

    const [assignment] = await query<{ id: number }>(
      `INSERT INTO assignments (event_id, staff_id, venue_id, role, notification_sent, notification_sent_at, notification_status, reminder_sent_at)
       VALUES ($1, $2, $3, 'sound_engineer', true, NOW(), 'sent', NULL)
       ON CONFLICT DO NOTHING
       RETURNING id`,
      [payload.eventId, payload.staffId, payload.venueId]
    )
    if (!assignment) {
      return htmlPage('Already filled', 'Someone is already on sound for this show. Nothing changed.', 'warning')
    }

    await logAssignmentActivity({
      venueId: payload.venueId,
      eventId: payload.eventId,
      role: 'sound_engineer',
      activityType: 'shift_claimed',
      staffId: payload.staffId,
      actorType: 'staff',
      actorId: payload.staffId,
      message: `${details.staff_name} accepted the sound shift for ${details.event_name}.`,
      metadata: {
        assignment_id: assignment.id,
        assignment_source: 'sound_shift_offer',
        event_date: formatDate(details.event_date),
      },
    })

    return htmlPage('You are on sound', 'You accepted the shift for ' + details.event_name + '. It is now on your RR Schedule.', 'success')
  } catch (e) {
    console.error(e)
    return htmlPage('Something went wrong', 'We could not update this shift. Please contact the venue.', 'warning')
  }
}
