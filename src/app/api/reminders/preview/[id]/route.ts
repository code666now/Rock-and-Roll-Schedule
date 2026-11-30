import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import { query } from '@/lib/db'
import { reminderEmailPayload } from '@/lib/email'

type ReminderEmailPreviewRow = {
  id: number
  message: string
  created_at: string
  staff_name: string | null
  staff_email: string | null
  metadata_staff_name: string | null
  event_name: string
  event_date: string
  event_time: string | null
  event_notes: string | null
  venue_name: string
  logo_url: string | null
  accent_color: string | null
  email_footer: string | null
}

function maskEmail(email: string) {
  return email.replace(/(.{2}).+(@.*)/, '$1***$2')
}

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const activityId = Number(params.id)
  if (!Number.isInteger(activityId)) {
    return NextResponse.json({ error: 'Invalid reminder activity id' }, { status: 400 })
  }

  const [item] = await query<ReminderEmailPreviewRow>(`
    SELECT
      ea.id,
      ea.message,
      ea.created_at::text,
      s.name AS staff_name,
      s.email AS staff_email,
      ea.metadata->>'staff_name' AS metadata_staff_name,
      e.name AS event_name,
      e.date::text AS event_date,
      e.time::text AS event_time,
      e.notes AS event_notes,
      v.name AS venue_name,
      v.logo_url,
      v.accent_color,
      v.email_footer
    FROM event_activity ea
    JOIN events e ON e.id = ea.event_id
    JOIN venues v ON v.id = ea.venue_id
    LEFT JOIN assignments a
      ON a.id = NULLIF(ea.metadata->>'assignment_id', '')::int
      AND a.venue_id = ea.venue_id
    LEFT JOIN staff s ON s.id = a.staff_id
    WHERE ea.id = $1
      AND ea.venue_id = $2
      AND ea.activity_type = 'reminder_sent'
    LIMIT 1
  `, [activityId, session.venueId])

  if (!item) return NextResponse.json({ error: 'Reminder activity not found' }, { status: 404 })

  const to = item.staff_email || ''
  const staffName = item.staff_name || item.metadata_staff_name || 'staff'
  const email = reminderEmailPayload({
    to,
    staffName,
    eventName: item.event_name,
    eventDate: item.event_date,
    eventTime: item.event_time || '',
    venueName: item.venue_name,
    venueBrand: {
      name: item.venue_name,
      logoUrl: item.logo_url,
      accentColor: item.accent_color,
      emailFooter: item.email_footer,
    },
    notes: item.event_notes || '',
  })

  return NextResponse.json({
    id: item.id,
    created_at: item.created_at,
    message: item.message,
    from: email.from,
    to: to ? maskEmail(to) : 'Email unavailable',
    subject: email.subject,
    html: email.html,
  })
}
