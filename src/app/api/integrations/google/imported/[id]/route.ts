import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { getSession } from '@/lib/auth'
import { googleDateToEventDate, googleDateToEventTime } from '@/lib/googleCalendar'
import { ensureEventStaffingRolesColumn } from '@/lib/eventStaffing'
import { Event } from '@/lib/types'
import { applyStandingAssignmentsForEvent, ensureStandingAssignmentsSchema } from '@/lib/standingAssignments'

function clean(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function briefToken() {
  return crypto.randomBytes(24).toString('base64url')
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { action } = await req.json()
  const [imported] = await query<{
    id: number
    google_calendar_id: string
    google_event_id: string
    google_event_etag: string | null
    title: string
    description: string | null
    location: string | null
    start_at: string | null
    end_at: string | null
    all_day: boolean
    import_status: string
    rrs_event_id: number | null
    raw_json: {
      start?: { date?: string; dateTime?: string }
    } | null
  }>(
    'SELECT * FROM google_imported_events WHERE id=$1 AND venue_id=$2',
    [params.id, session.venueId]
  )
  if (!imported) return NextResponse.json({ error: 'Imported event not found' }, { status: 404 })

  if (action === 'ignore') {
    await query(
      `UPDATE google_imported_events SET import_status='ignored', updated_at=NOW()
       WHERE id=$1 AND venue_id=$2`,
      [params.id, session.venueId]
    )
    return NextResponse.json({ ok: true, status: 'ignored' })
  }

  if (action !== 'import') return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
  await ensureEventStaffingRolesColumn()
  await ensureStandingAssignmentsSchema()

  const existing = await query<Event>(
    `SELECT * FROM events
     WHERE venue_id=$1 AND google_calendar_id=$2 AND google_event_id=$3`,
    [session.venueId, imported.google_calendar_id, imported.google_event_id]
  )
  if (existing[0]) {
    await query(
      `UPDATE google_imported_events
       SET import_status='imported', rrs_event_id=$1, updated_at=NOW()
       WHERE id=$2 AND venue_id=$3`,
      [existing[0].id, params.id, session.venueId]
    )
    return NextResponse.json({ ok: true, status: 'already_imported', event: existing[0] })
  }

  const googleStart = imported.raw_json?.start?.dateTime || imported.raw_json?.start?.date || imported.start_at
  const eventDate = googleDateToEventDate(googleStart)
  if (!eventDate) return NextResponse.json({ error: 'Google event has no importable date' }, { status: 400 })

  const [defaults] = await query<Record<string, string | string[] | null>>(
    `SELECT
      venue_address,
      maps_url,
      parking_instructions,
      default_load_in_notes AS load_in_notes,
      green_room_notes,
      venue_contact_name,
      venue_contact_phone,
      venue_contact_email,
      accessibility_notes,
      default_shift_roles AS staffing_roles
     FROM venues WHERE id=$1`,
    [session.venueId]
  )

  const [event] = await query<Event>(
    `INSERT INTO events (
      venue_id, name, date, time, notes,
      venue_address, maps_url, parking_instructions, load_in_notes,
      green_room_notes, venue_contact_name, venue_contact_phone, venue_contact_email, accessibility_notes,
      brief_token, source, google_calendar_id, google_event_id, google_event_etag, staffing_roles
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'google_calendar',$16,$17,$18,$19)
     RETURNING *`,
    [
      session.venueId,
      imported.title,
      eventDate,
      googleDateToEventTime(googleStart, imported.all_day),
      clean(imported.description),
      defaults?.venue_address || null,
      defaults?.maps_url || null,
      defaults?.parking_instructions || null,
      defaults?.load_in_notes || null,
      defaults?.green_room_notes || null,
      defaults?.venue_contact_name || null,
      defaults?.venue_contact_phone || null,
      defaults?.venue_contact_email || null,
      defaults?.accessibility_notes || null,
      briefToken(),
      imported.google_calendar_id,
      imported.google_event_id,
      imported.google_event_etag,
      defaults?.staffing_roles || ['sound_engineer'],
    ]
  )
  await query(
    `UPDATE google_imported_events
     SET import_status='imported', rrs_event_id=$1, updated_at=NOW()
     WHERE id=$2 AND venue_id=$3`,
    [event.id, params.id, session.venueId]
  )
  const staffingRoles = Array.isArray(defaults?.staffing_roles) ? defaults.staffing_roles as string[] : ['sound_engineer']
  const standingAssignments = await applyStandingAssignmentsForEvent({
    venueId: session.venueId,
    eventId: event.id,
    eventDate,
    staffingRoles,
  })
  return NextResponse.json({ ok: true, status: 'imported', event, standing_assignments: standingAssignments })
}
