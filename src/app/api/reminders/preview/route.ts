import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import { query } from '@/lib/db'
import { eventRoleLabel } from '@/lib/eventWorkspace'

const REMINDER_TIME_ZONE = 'America/Los_Angeles'

type UpcomingReminderRow = {
  assignment_id: number
  event_id: number
  role: string
  staff_name: string
  staff_email: string
  event_name: string
  event_date: string
  event_time: string | null
  venue_name: string
  reminder_hours_before: number
  shift_at: string
  due_at: string
  is_due: boolean
}

type SentReminderRow = {
  id: number
  event_id: number
  message: string
  created_at: string
  event_name: string
  event_date: string
  event_time: string | null
}

function maskEmail(email: string) {
  return email.replace(/(.{2}).+(@.*)/, '$1***$2')
}

export async function GET(req: NextRequest) {
  const session = await getSession(req)
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const upcoming = await query<UpcomingReminderRow>(`
    WITH reminder_queue AS (
      SELECT
        a.id AS assignment_id,
        a.event_id,
        a.role,
        s.name AS staff_name,
        s.email AS staff_email,
        e.name AS event_name,
        e.date::text AS event_date,
        e.time::text AS event_time,
        v.name AS venue_name,
        v.reminder_hours_before,
        ((e.date::timestamp + COALESCE(e.time, '09:00'::time)) AT TIME ZONE $2) AS shift_at,
        (((e.date::timestamp + COALESCE(e.time, '09:00'::time)) AT TIME ZONE $2) - (v.reminder_hours_before || ' hours')::interval) AS due_at
      FROM assignments a
      JOIN staff s ON s.id = a.staff_id
      JOIN events e ON e.id = a.event_id
      JOIN venues v ON v.id = a.venue_id
      WHERE a.venue_id = $1
        AND a.reminder_sent_at IS NULL
        AND s.status = 'active'
        AND v.status = 'active'
        AND v.email_notifications_enabled = true
        AND v.reminder_emails_enabled = true
        AND ((e.date::timestamp + COALESCE(e.time, '09:00'::time)) AT TIME ZONE $2) >= NOW()
    )
    SELECT
      assignment_id,
      event_id,
      role,
      staff_name,
      staff_email,
      event_name,
      event_date,
      event_time,
      venue_name,
      reminder_hours_before,
      shift_at::text,
      due_at::text,
      (NOW() >= due_at AND NOW() <= shift_at) AS is_due
    FROM reminder_queue
    ORDER BY due_at ASC
    LIMIT 20
  `, [session.venueId, REMINDER_TIME_ZONE])

  const recentlySent = await query<SentReminderRow>(`
    SELECT
      ea.id,
      ea.event_id,
      ea.message,
      ea.created_at::text,
      e.name AS event_name,
      e.date::text AS event_date,
      e.time::text AS event_time
    FROM event_activity ea
    JOIN events e ON e.id = ea.event_id
    WHERE ea.venue_id = $1
      AND ea.activity_type = 'reminder_sent'
    ORDER BY ea.created_at DESC
    LIMIT 10
  `, [session.venueId])

  return NextResponse.json({
    upcoming: upcoming.map(item => ({
      ...item,
      role_label: eventRoleLabel(item.role),
      staff_email: maskEmail(item.staff_email),
    })),
    recently_sent: recentlySent,
  })
}
