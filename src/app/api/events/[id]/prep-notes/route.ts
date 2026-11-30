import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { getSession } from '@/lib/auth'
import { getStaffSession } from '@/lib/staffInvite'
import { ensureArtistMemorySchema } from '@/lib/artistMemorySchema'

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const manager = await getSession(req)
  const staff = await getStaffSession(req)
  const venueId = manager?.venueId || staff?.venueId
  if (!venueId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  await ensureArtistMemorySchema()
  const notes = await query(
    `SELECT id, event_id, note_type, body, confidence, created_by, created_at
     FROM event_prep_notes
     WHERE event_id=$1 AND venue_id=$2
       AND ($3::boolean = true OR note_type <> 'admin')
     ORDER BY created_at ASC`,
    [params.id, venueId, Boolean(manager)]
  )
  return NextResponse.json(notes)
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const manager = await getSession(req)
  const staff = await getStaffSession(req)
  const venueId = manager?.venueId || staff?.venueId
  if (!venueId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  await ensureArtistMemorySchema()
  const body = await req.json()
  const text = typeof body.body === 'string' ? body.body.trim() : ''
  if (!text) return NextResponse.json({ error: 'Note required' }, { status: 400 })

  if (staff) {
    const [assignment] = await query<{ id: number }>(
      'SELECT id FROM assignments WHERE event_id=$1 AND venue_id=$2 AND staff_id=$3',
      [params.id, venueId, staff.staffId]
    )
    if (!assignment) return NextResponse.json({ error: 'Only assigned staff can add notes' }, { status: 403 })
  }

  const [note] = await query(
    `INSERT INTO event_prep_notes (event_id, venue_id, staff_id, note_type, body, confidence, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id, event_id, note_type, body, confidence, created_by, created_at`,
    [
      params.id,
      venueId,
      staff?.staffId || null,
      manager ? (body.note_type || 'admin') : 'engineer',
      text,
      body.confidence || null,
      manager ? 'Manager' : staff?.staffName || 'Staff',
    ]
  )
  return NextResponse.json(note, { status: 201 })
}
