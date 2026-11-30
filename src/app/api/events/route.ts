import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { query } from '@/lib/db'
import { getSession } from '@/lib/auth'
import { Event } from '@/lib/types'
import { ensureEventStaffingRolesColumn, normalizeStaffingRoles } from '@/lib/eventStaffing'
import { getActiveRoles } from '@/lib/roleConfig'
import { filterActiveRoles } from '@/lib/roles'
import { linkedArtistsForEvents, parseArtistNames, setEventArtists } from '@/lib/artistMemory'
import { ensureArtistMemorySchema } from '@/lib/artistMemorySchema'
import {
  applyStandingAssignmentsForEvent,
  ensureStandingAssignmentsSchema,
  standingAssignmentSkipsForEvents,
} from '@/lib/standingAssignments'

const EVENT_OPERATION_FIELDS = [
  'venue_address',
  'maps_url',
  'parking_instructions',
  'load_in_notes',
  'green_room_notes',
  'venue_contact_name',
  'venue_contact_phone',
  'venue_contact_email',
  'accessibility_notes',
  'promoter_email',
  'band_contact_email',
  'event_schedule',
  'public_event_description',
  'ticket_url',
  'ticket_price_note',
  'hospitality_notes',
  'venue_rules',
  'bar_notes',
  'door_notes',
  'assistant_prep_notes',
  'engineer_notes',
  'estimated_setup',
  'prep_confidence',
] as const

function clean(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function briefToken() {
  return crypto.randomBytes(24).toString('base64url')
}

export async function GET(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    await ensureEventStaffingRolesColumn()
    await ensureArtistMemorySchema()
    await ensureStandingAssignmentsSchema()
    const activeRoles = await getActiveRoles(session.venueId)
    const events = await query<Event>(
      `SELECT
        e.*
       FROM events e
       WHERE e.venue_id = $1
       ORDER BY e.date ASC, e.time ASC`,
      [session.venueId]
    )
    const artistMap = await linkedArtistsForEvents(events.map(event => event.id))
    const skipMap = await standingAssignmentSkipsForEvents(session.venueId, events.map(event => event.id))
    return NextResponse.json(events.map(event => ({
      ...event,
      linked_artists: artistMap.get(event.id) || [],
      standing_assignment_skips: skipMap.get(event.id) || [],
    })), { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Failed to fetch events' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    const body = await req.json()
    const { name, date, time, notes } = body
    if (!name || !date) return NextResponse.json({ error: 'name and date required' }, { status: 400 })
    await ensureEventStaffingRolesColumn()
    await ensureArtistMemorySchema()
    await ensureStandingAssignmentsSchema()
    const activeRoles = await getActiveRoles(session.venueId)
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
        NULL AS promoter_email,
        NULL AS band_contact_email,
        NULL AS event_schedule,
        NULL AS public_event_description,
        NULL AS ticket_url,
        NULL AS ticket_price_note,
        NULL AS hospitality_notes,
        NULL AS venue_rules,
        NULL AS bar_notes,
        NULL AS door_notes,
        NULL AS assistant_prep_notes,
        NULL AS engineer_notes,
        NULL AS estimated_setup,
        'medium' AS prep_confidence,
        default_shift_roles AS staffing_roles
       FROM venues WHERE id=$1`,
      [session.venueId]
    )
    const operationValues = EVENT_OPERATION_FIELDS.map(field =>
      body[field] !== undefined ? clean(body[field]) : defaults?.[field] || null
    )
    const requestedRoles = body.staffing_roles !== undefined
      ? filterActiveRoles(body.staffing_roles, activeRoles)
      : normalizeStaffingRoles(defaults?.staffing_roles, activeRoles)
    const staffingRoles = requestedRoles.length ? requestedRoles : activeRoles
    const [event] = await query<Event>(
      `INSERT INTO events (
        venue_id, name, date, time, notes,
        venue_address, maps_url, parking_instructions, load_in_notes,
        green_room_notes, venue_contact_name, venue_contact_phone, venue_contact_email, accessibility_notes,
        promoter_email, band_contact_email, event_schedule,
        public_event_description, ticket_url, ticket_price_note, hospitality_notes, venue_rules,
        bar_notes, door_notes, assistant_prep_notes, engineer_notes, estimated_setup, prep_confidence,
        brief_token, staffing_roles
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30)
       RETURNING *`,
      [session.venueId, name, date, time || null, notes || null, ...operationValues, briefToken(), staffingRoles]
    )
    await setEventArtists(event.id, session.venueId, parseArtistNames(body.linked_artist_names))
    let copiedAssignments = 0
    const copyStaffFromEventId = Number(body.copy_staff_from_event_id)
    if (Number.isInteger(copyStaffFromEventId) && copyStaffFromEventId > 0) {
      const copied = await query<{ id: number }>(
        `INSERT INTO assignments (event_id, staff_id, venue_id, role, notification_sent, reminder_sent_at)
         SELECT $1, a.staff_id, a.venue_id, a.role, false, NULL
         FROM assignments a
         JOIN staff s ON s.id = a.staff_id AND s.venue_id = a.venue_id
         WHERE a.event_id=$2
           AND a.venue_id=$3
           AND a.staff_id IS NOT NULL
         ON CONFLICT (event_id, role) DO NOTHING
         RETURNING id`,
        [event.id, copyStaffFromEventId, session.venueId]
      )
      copiedAssignments = copied.length
    }
    const standingAssignments = await applyStandingAssignmentsForEvent({
      venueId: session.venueId,
      eventId: event.id,
      eventDate: event.date,
      staffingRoles,
    })
    return NextResponse.json({
      ...event,
      copied_assignments: copiedAssignments,
      standing_assignments: standingAssignments,
    }, { status: 201 })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Failed to create event' }, { status: 500 })
  }
}
