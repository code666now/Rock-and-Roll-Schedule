import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { getSession } from '@/lib/auth'
import { getStaffSession } from '@/lib/staffInvite'
import { ensureArtistMemorySchema } from '@/lib/artistMemorySchema'

export async function GET(req: NextRequest) {
  const session = await getSession(req)
  const staffSession = session ? null : await getStaffSession(req)
  const venueId = session?.venueId || staffSession?.venueId
  if (!venueId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const q = req.nextUrl.searchParams.get('q')?.trim() || ''
  const like = `%${q}%`
  await ensureArtistMemorySchema()
  const artists = await query(
    `SELECT
      a.id,
      a.name,
      a.aliases,
      a.instagram_handle,
      a.tiktok_url,
      a.spotify_url,
      a.bandcamp_url,
      a.website_url,
      a.usual_setup,
      MAX(e.date) AS last_seen_date,
      COUNT(DISTINCT an.id)::int AS note_count,
      COUNT(DISTINCT e.id)::int AS past_event_count
     FROM artists a
     LEFT JOIN event_artists ea ON ea.artist_id=a.id
     LEFT JOIN events e ON e.id=ea.event_id
     LEFT JOIN artist_notes an ON an.artist_id=a.id
     WHERE a.venue_id=$1
       AND (
         $2 = ''
         OR a.name ILIKE $3
         OR EXISTS (SELECT 1 FROM unnest(a.aliases) alias WHERE alias ILIKE $3)
         OR a.usual_setup ILIKE $3
         OR e.name ILIKE $3
         OR e.assistant_prep_notes ILIKE $3
         OR e.engineer_notes ILIKE $3
         OR an.body ILIKE $3
       )
     GROUP BY a.id
     ORDER BY MAX(e.date) DESC NULLS LAST, a.name ASC
     LIMIT 60`,
    [venueId, q, like]
  )
  return NextResponse.json(artists)
}

export async function POST(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await req.json()
  await ensureArtistMemorySchema()
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  if (!name) return NextResponse.json({ error: 'Artist name required' }, { status: 400 })
  const aliases = Array.isArray(body.aliases) ? body.aliases.map((item: unknown) => String(item).trim()).filter(Boolean) : []
  let [artist] = await query<{ id: number }>(
    'SELECT id FROM artists WHERE venue_id=$1 AND LOWER(name)=LOWER($2) LIMIT 1',
    [session.venueId, name]
  )
  if (artist) {
    ;[artist] = await query(
      `UPDATE artists
       SET aliases=$2, instagram_handle=$3, usual_setup=$4, tiktok_url=$5, spotify_url=$6, bandcamp_url=$7, website_url=$8, updated_at=NOW()
       WHERE id=$1 AND venue_id=$9
       RETURNING *`,
      [artist.id, aliases, body.instagram_handle || null, body.usual_setup || null, body.tiktok_url || null, body.spotify_url || null, body.bandcamp_url || null, body.website_url || null, session.venueId]
    )
  } else {
    ;[artist] = await query(
      `INSERT INTO artists (venue_id, name, aliases, instagram_handle, usual_setup, tiktok_url, spotify_url, bandcamp_url, website_url)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [session.venueId, name, aliases, body.instagram_handle || null, body.usual_setup || null, body.tiktok_url || null, body.spotify_url || null, body.bandcamp_url || null, body.website_url || null]
    )
  }
  return NextResponse.json(artist, { status: 201 })
}
