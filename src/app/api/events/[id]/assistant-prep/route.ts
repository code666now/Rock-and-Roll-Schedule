import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { getSession } from '@/lib/auth'
import { guessArtistsFromTitle, setEventArtists } from '@/lib/artistMemory'
import { ensureArtistMemorySchema } from '@/lib/artistMemorySchema'

export async function POST(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession(_req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  await ensureArtistMemorySchema()
  const [event] = await query<{ id: number; name: string; notes: string | null }>(
    'SELECT id, name, notes FROM events WHERE id=$1 AND venue_id=$2',
    [params.id, session.venueId]
  )
  if (!event) return NextResponse.json({ error: 'Event not found' }, { status: 404 })

  const guessedNames = guessArtistsFromTitle(event.name)
  const existing = guessedNames.length
    ? await query<{ id: number; name: string; usual_setup: string | null }>(
      'SELECT id, name, usual_setup FROM artists WHERE venue_id=$1 AND LOWER(name) = ANY($2::text[])',
      [session.venueId, guessedNames.map(name => name.toLowerCase())]
    )
    : []
  const setupHints = existing.map(artist => artist.usual_setup).filter(Boolean)
  const assistantNotes = [
    guessedNames.length ? `Possible artists: ${guessedNames.join(', ')}.` : 'No obvious artist names detected from the event title.',
    setupHints.length ? `Known setup memory: ${setupHints.join(' / ')}` : 'Confirm vocal count, DI needs, backline, and changeover details.',
    event.notes ? `Event notes mention: ${event.notes}` : '',
  ].filter(Boolean).join('\n')

  await setEventArtists(event.id, session.venueId, existing.length ? existing.map(artist => artist.name) : guessedNames)
  const [updated] = await query(
    `UPDATE events
     SET assistant_prep_notes=$1,
         estimated_setup=COALESCE(NULLIF(estimated_setup, ''), $2),
         prep_confidence=$3
     WHERE id=$4 AND venue_id=$5
     RETURNING *`,
    [
      assistantNotes,
      setupHints[0] || 'Confirm inputs, vocals, DI lines, and backline needs.',
      existing.length ? 'medium' : 'low',
      event.id,
      session.venueId,
    ]
  )

  return NextResponse.json({ event: updated, suggested_artists: guessedNames, matched_artists: existing })
}
