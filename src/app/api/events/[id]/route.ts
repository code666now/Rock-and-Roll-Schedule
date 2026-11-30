import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { getSession } from '@/lib/auth'
import { Event } from '@/lib/types'
import { ensureEventStaffingRolesColumn, normalizeStaffingRoles } from '@/lib/eventStaffing'
import { getActiveRoles } from '@/lib/roleConfig'
import { filterActiveRoles } from '@/lib/roles'
import { parseArtistNames, setEventArtists } from '@/lib/artistMemory'
import { ensureArtistMemorySchema } from '@/lib/artistMemorySchema'

const PATCHABLE_FIELDS = [
  'name',
  'date',
  'time',
  'notes',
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

function normalize(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    await ensureEventStaffingRolesColumn()
    await ensureArtistMemorySchema()
    const activeRoles = await getActiveRoles(session.venueId)
    const body = await req.json()
    const updates: string[] = []
    const values: unknown[] = []
    let i = 1
    for (const field of PATCHABLE_FIELDS) {
      if (body[field] !== undefined) {
        updates.push(`${field}=$${i++}`)
        values.push(normalize(body[field]))
      }
    }
    let staffingRoles: string[] | null = null
    if (body.staffing_roles !== undefined) {
      staffingRoles = filterActiveRoles(normalizeStaffingRoles(body.staffing_roles), activeRoles)
      updates.push(`staffing_roles=$${i++}`)
      values.push(staffingRoles)
    }
    if (body.hidden_from_staffing !== undefined) {
      updates.push(`hidden_from_staffing=$${i++}`)
      values.push(Boolean(body.hidden_from_staffing))
    }
    if (!updates.length) return NextResponse.json({ error: 'Nothing to update' }, { status: 400 })
    values.push(params.id, session.venueId)
    const [event] = await query<Event>(
      `UPDATE events SET ${updates.join(', ')}
       WHERE id=$${i++} AND venue_id=$${i} RETURNING *`,
      values
    )
    if (!event) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    if (body.linked_artist_names !== undefined) {
      await setEventArtists(Number(params.id), session.venueId, parseArtistNames(body.linked_artist_names))
    }
    if (staffingRoles) {
      await query(
        `DELETE FROM assignments
         WHERE event_id=$1 AND venue_id=$2 AND NOT (role = ANY($3::text[]))`,
        [params.id, session.venueId, staffingRoles]
      )
      await query(
        `DELETE FROM shift_requests
         WHERE shift_id=$1 AND venue_id=$2 AND NOT (role = ANY($3::text[]))`,
        [params.id, session.venueId, staffingRoles]
      )
    }
    return NextResponse.json(event)
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Failed to update' }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  await query('DELETE FROM events WHERE id=$1 AND venue_id=$2', [params.id, session.venueId])
  return NextResponse.json({ ok: true })
}
