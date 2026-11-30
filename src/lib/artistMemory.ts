import { query } from './db'
import { ensureArtistMemorySchema } from './artistMemorySchema'
import { detectArtistNamesFromTitle } from './artistNameDetection'

export function parseArtistNames(value: unknown): string[] {
  if (Array.isArray(value)) {
    return Array.from(new Set(value.map(item => String(item).trim()).filter(Boolean)))
  }
  if (typeof value !== 'string') return []
  return Array.from(new Set(value.split(/[,\n]/).map(item => item.trim()).filter(Boolean)))
}

export function guessArtistsFromTitle(title: string): string[] {
  return detectArtistNamesFromTitle(title)
}

export async function setEventArtists(eventId: number, venueId: number, names: string[]) {
  await ensureArtistMemorySchema()
  await query('DELETE FROM event_artists WHERE event_id=$1', [eventId])
  for (const name of names) {
    let [artist] = await query<{ id: number }>(
      'SELECT id FROM artists WHERE venue_id=$1 AND LOWER(name)=LOWER($2) LIMIT 1',
      [venueId, name]
    )
    if (!artist) {
      ;[artist] = await query<{ id: number }>(
        `INSERT INTO artists (venue_id, name)
         VALUES ($1, $2)
         RETURNING id`,
        [venueId, name]
      )
    } else {
      await query('UPDATE artists SET updated_at=NOW() WHERE id=$1', [artist.id])
    }
    if (artist) {
      await query(
        `INSERT INTO event_artists (event_id, artist_id)
         VALUES ($1, $2)
         ON CONFLICT (event_id, artist_id) DO NOTHING`,
        [eventId, artist.id]
      )
    }
  }
}

export async function linkedArtistsForEvents(eventIds: number[]) {
  if (!eventIds.length) return new Map<number, Array<{ id: number; name: string; aliases: string[]; instagram_handle: string | null; tiktok_url: string | null; spotify_url: string | null; bandcamp_url: string | null; website_url: string | null; usual_setup: string | null }>>()
  await ensureArtistMemorySchema()
  const rows = await query<{ event_id: number; id: number; name: string; aliases: string[]; instagram_handle: string | null; tiktok_url: string | null; spotify_url: string | null; bandcamp_url: string | null; website_url: string | null; usual_setup: string | null }>(
    `SELECT ea.event_id, a.id, a.name, a.aliases, a.instagram_handle, a.tiktok_url, a.spotify_url, a.bandcamp_url, a.website_url, a.usual_setup
     FROM event_artists ea
     JOIN artists a ON a.id=ea.artist_id
     WHERE ea.event_id = ANY($1::int[])
     ORDER BY a.name ASC`,
    [eventIds]
  )
  const map = new Map<number, Array<{ id: number; name: string; aliases: string[]; instagram_handle: string | null; tiktok_url: string | null; spotify_url: string | null; bandcamp_url: string | null; website_url: string | null; usual_setup: string | null }>>()
  for (const row of rows) {
    map.set(row.event_id, [...(map.get(row.event_id) || []), {
      id: row.id,
      name: row.name,
      aliases: row.aliases || [],
      instagram_handle: row.instagram_handle,
      tiktok_url: row.tiktok_url,
      spotify_url: row.spotify_url,
      bandcamp_url: row.bandcamp_url,
      website_url: row.website_url,
      usual_setup: row.usual_setup,
    }])
  }
  return map
}
