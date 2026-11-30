import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { getStaffSession } from '@/lib/staffInvite'
import { ensureEventStaffingRolesColumn } from '@/lib/eventStaffing'
import { ensureArtistMemorySchema } from '@/lib/artistMemorySchema'
import { ensureCoverageRequestSchema } from '@/lib/coverageRequests'
import { ensureEventWorkspaceSchema } from '@/lib/eventWorkspace'
import { staffableEventSql } from '@/lib/eventVisibility'
import { ensureStaffWelcomeColumn } from '@/lib/staffWelcome'

export async function GET(req: NextRequest) {
  const session = await getStaffSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    await ensureEventStaffingRolesColumn()
    await ensureArtistMemorySchema()
    await ensureCoverageRequestSchema()
    await ensureEventWorkspaceSchema()
    await ensureStaffWelcomeColumn()
    const [staff] = await query<{ role: string; welcome_seen_at: string | null }>(
      'SELECT role, welcome_seen_at FROM staff WHERE id=$1 AND venue_id=$2',
      [session.staffId, session.venueId]
    )
    if (!staff) return NextResponse.json({ error: 'Staff not found' }, { status: 404 })
    const staffRole = staff.role === 'sound engineer' ? 'sound_engineer' : staff.role

    const events = await query<Record<string, unknown>>(`
      SELECT
        e.id,
        e.name,
        e.date,
        e.time,
        e.notes,
        e.event_schedule,
        e.assistant_prep_notes,
        e.engineer_notes,
        e.estimated_setup,
        e.prep_confidence,
        COALESCE(NULLIF(e.maps_url, ''), v.maps_url) AS maps_url,
        v.parking_instructions,
        v.default_load_in_notes AS load_in_notes,
        v.green_room_notes,
        COALESCE(NULLIF(e.venue_contact_name, ''), v.venue_contact_name) AS venue_contact_name,
        COALESCE(NULLIF(e.venue_contact_phone, ''), v.venue_contact_phone) AS venue_contact_phone,
        COALESCE(NULLIF(e.venue_contact_email, ''), v.venue_contact_email, v.contact_email) AS venue_contact_email,
        v.name AS venue_name,
        v.address AS venue_address,
        a.id AS assignment_id,
        a.staff_id AS assigned_staff_id,
        s.name AS assigned_staff_name,
        sr.status AS request_status,
        cr.id AS coverage_request_id,
        cr.status AS coverage_status,
        cr.note AS coverage_note,
        cv.status AS coverage_volunteer_status,
        CASE WHEN a.staff_id = $1 THEN true ELSE false END AS is_mine
      FROM events e
      JOIN venues v ON v.id = e.venue_id
      LEFT JOIN assignments a ON a.event_id = e.id AND a.role = $3
      LEFT JOIN staff s ON s.id = a.staff_id
      LEFT JOIN shift_requests sr ON sr.shift_id = e.id AND sr.staff_id = $1 AND sr.role = $3
      LEFT JOIN coverage_requests cr ON cr.assignment_id = a.id AND cr.status='coverage_needed'
      LEFT JOIN coverage_volunteers cv ON cv.coverage_request_id = cr.id AND cv.staff_id = $1
      WHERE e.venue_id = $2
        AND $3 = ANY(COALESCE(e.staffing_roles, v.default_shift_roles))
        AND ${staffableEventSql('e')}
      ORDER BY e.date ASC
    `, [session.staffId, session.venueId, staffRole])
    const eventIds = events.map(event => Number(event.id))
    const artistRows = eventIds.length ? await query<{ event_id: number; id: number; name: string; usual_setup: string | null; instagram_handle: string | null; tiktok_url: string | null; spotify_url: string | null; bandcamp_url: string | null; website_url: string | null }>(
      `SELECT ea.event_id, a.id, a.name, a.usual_setup, a.instagram_handle, a.tiktok_url, a.spotify_url, a.bandcamp_url, a.website_url
       FROM event_artists ea
       JOIN artists a ON a.id=ea.artist_id AND a.venue_id=$2
       JOIN events e ON e.id=ea.event_id AND e.venue_id=$2
       WHERE ea.event_id = ANY($1::int[])
       ORDER BY a.name ASC`,
      [eventIds, session.venueId]
    ) : []
    const noteRows = eventIds.length ? await query<{ id: number; event_id: number; note_type: string; body: string; created_by: string | null; created_at: string }>(
      `SELECT id, event_id, note_type, body, created_by, created_at
       FROM event_prep_notes
       WHERE event_id = ANY($1::int[]) AND venue_id=$2 AND note_type <> 'admin'
       ORDER BY created_at ASC`,
      [eventIds, session.venueId]
    ) : []
    const updateRows = eventIds.length ? await query<{ id: number; event_id: number; category: string; message: string; target_scope: string; target_roles: string[]; created_at: string }>(
      `SELECT id, event_id, category, message, target_scope, target_roles, created_at
       FROM event_updates
       WHERE event_id = ANY($1::int[])
         AND venue_id=$2
         AND (
           target_scope='all_staff'
           OR (target_scope='roles' AND $3 = ANY(target_roles))
         )
      ORDER BY created_at DESC`,
      [eventIds, session.venueId, staffRole]
    ) : []
    const activityRows = eventIds.length ? await query<{ id: number; event_id: number; activity_type: string; message: string; created_at: string }>(
      `SELECT id, event_id, activity_type, message, created_at
       FROM event_activity ea
       WHERE ea.event_id = ANY($1::int[])
         AND ea.venue_id=$2
         AND ea.actor_type='system'
         AND ea.activity_type = ANY($3::text[])
         AND ea.metadata->>'staff_visible' = 'true'
         AND EXISTS (
           SELECT 1
           FROM assignments a
           WHERE a.event_id=ea.event_id
             AND a.venue_id=ea.venue_id
             AND a.staff_id=$4
         )
       ORDER BY created_at DESC`,
      [
        eventIds,
        session.venueId,
        ['assignment_added', 'assignment_removed', 'assignment_changed', 'shift_claimed', 'coverage_resolved'],
        session.staffId,
      ]
    ) : []
    const artistsByEvent = new Map<number, typeof artistRows>()
    for (const row of artistRows) artistsByEvent.set(row.event_id, [...(artistsByEvent.get(row.event_id) || []), row])
    const notesByEvent = new Map<number, typeof noteRows>()
    for (const row of noteRows) notesByEvent.set(row.event_id, [...(notesByEvent.get(row.event_id) || []), row])
    const updatesByEvent = new Map<number, typeof updateRows>()
    for (const row of updateRows) updatesByEvent.set(row.event_id, [...(updatesByEvent.get(row.event_id) || []), row])
    const activityByEvent = new Map<number, typeof activityRows>()
    for (const row of activityRows) activityByEvent.set(row.event_id, [...(activityByEvent.get(row.event_id) || []), row])
    return NextResponse.json({
      events: events.map(event => ({
        ...event,
        linked_artists: artistsByEvent.get(Number(event.id)) || [],
        prep_notes: notesByEvent.get(Number(event.id)) || [],
        event_updates: updatesByEvent.get(Number(event.id)) || [],
        event_activity: activityByEvent.get(Number(event.id)) || [],
      })),
      staffName: session.staffName,
      staffRole,
      showWelcome: !staff.welcome_seen_at,
    })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Failed to fetch shifts' }, { status: 500 })
  }
}
