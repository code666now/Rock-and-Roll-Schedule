import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { getSession } from '@/lib/auth'
import { sendEventBriefEmail } from '@/lib/email'
import { ensureArtistMemorySchema } from '@/lib/artistMemorySchema'

function formatEventDate(date: string | Date) {
  const value = date instanceof Date ? date.toISOString() : date
  return value.split('T')[0]
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  await ensureArtistMemorySchema()

  const [event] = await query<Record<string, string | Date | null | boolean>>(`
    SELECT
      e.name AS event_name,
      e.date AS event_date,
      e.time AS event_time,
      e.notes,
      e.promoter_email,
      e.band_contact_email,
      e.event_schedule,
      e.public_event_description,
      e.ticket_url,
      e.ticket_price_note,
      e.hospitality_notes,
      e.venue_rules,
      COALESCE(NULLIF(e.venue_address, ''), v.venue_address, v.address) AS venue_address,
      COALESCE(NULLIF(e.maps_url, ''), v.maps_url) AS maps_url,
      v.parking_instructions,
      v.default_load_in_notes AS load_in_notes,
      v.wifi_info,
      v.green_room_notes,
      COALESCE(NULLIF(e.venue_contact_name, ''), v.venue_contact_name) AS venue_contact_name,
      COALESCE(NULLIF(e.venue_contact_phone, ''), v.venue_contact_phone) AS venue_contact_phone,
      COALESCE(NULLIF(e.venue_contact_email, ''), v.venue_contact_email, v.contact_email) AS venue_contact_email,
      v.accessibility_notes,
      v.name AS venue_name,
      v.logo_url,
      v.accent_color,
      v.email_footer,
      v.email_notifications_enabled
    FROM events e
    JOIN venues v ON v.id = e.venue_id
    WHERE e.id=$1 AND e.venue_id=$2
  `, [params.id, session.venueId])

  if (!event) return NextResponse.json({ error: 'Event not found' }, { status: 404 })
  if (!event.email_notifications_enabled) return NextResponse.json({ error: 'Email notifications are off' }, { status: 400 })

  const to = String(event.promoter_email || '').trim()
  const cc = String(event.band_contact_email || '').trim()
  if (!to) return NextResponse.json({ error: 'Add a brief recipient email on this event first' }, { status: 400 })

  const sent = await sendEventBriefEmail({
    to,
    cc: cc || undefined,
    eventName: event.event_name as string,
    eventDate: formatEventDate(event.event_date as string | Date),
    eventTime: (event.event_time as string | null) || '',
    venueBrand: {
      name: event.venue_name as string,
      logoUrl: event.logo_url as string | null,
      accentColor: event.accent_color as string | null,
      emailFooter: event.email_footer as string | null,
    },
    notes: event.notes as string | null,
    eventSchedule: event.event_schedule as string | null,
    publicEventDescription: event.public_event_description as string | null,
    ticketUrl: event.ticket_url as string | null,
    ticketPriceNote: event.ticket_price_note as string | null,
    hospitalityNotes: event.hospitality_notes as string | null,
    venueRules: event.venue_rules as string | null,
    venueAddress: event.venue_address as string | null,
    mapsUrl: event.maps_url as string | null,
    parkingInstructions: event.parking_instructions as string | null,
    loadInNotes: event.load_in_notes as string | null,
    wifiInfo: event.wifi_info as string | null,
    greenRoomNotes: event.green_room_notes as string | null,
    venueContactName: event.venue_contact_name as string | null,
    venueContactPhone: event.venue_contact_phone as string | null,
    venueContactEmail: event.venue_contact_email as string | null,
    accessibilityNotes: event.accessibility_notes as string | null,
  })

  return NextResponse.json({ ok: sent, email_status: sent ? 'sent' : 'failed', to, cc: cc || null })
}
