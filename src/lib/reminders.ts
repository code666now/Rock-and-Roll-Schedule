import { pool, query } from '@/lib/db'
import { sendReminderEmail } from '@/lib/email'
import { eventRoleLabel, logEventActivity } from '@/lib/eventWorkspace'

const REMINDER_RUN_LOCK_KEY = 770083121
const REMINDER_TIME_ZONE = 'America/Los_Angeles'

type ReminderCandidate = {
  assignment_id: number
  venue_id: number
  event_id: number
  role: string
  staff_name: string
  staff_email: string
  event_name: string
  event_date: string | Date
  event_time: string | null
  event_notes: string | null
  venue_name: string
  email_notifications_enabled: boolean
  reminder_emails_enabled: boolean
  logo_url: string | null
  accent_color: string | null
  email_footer: string | null
}

export type ReminderRunResult = {
  ok: true
  checked: number
  sent: number
  failed: number
  skipped?: boolean
  reason?: string
}

export type ReminderTestResult = {
  ok: boolean
  sent: boolean
  staff?: string
  to?: string
  event?: string
  date?: string
  time?: string
  error?: string
}

function formatEventDate(date: string | Date) {
  const value = date instanceof Date ? date.toISOString() : date
  return value.split('T')[0]
}

function maskEmail(email: string) {
  return email.replace(/(.{2}).+(@.*)/, '$1***$2')
}

async function withReminderRunLock<T>(work: () => Promise<T>): Promise<T | null> {
  const client = await pool.connect()
  let locked = false

  try {
    const result = await client.query<{ locked: boolean }>(
      'SELECT pg_try_advisory_lock($1) AS locked',
      [REMINDER_RUN_LOCK_KEY]
    )
    locked = Boolean(result.rows[0]?.locked)
    if (!locked) return null

    return await work()
  } finally {
    if (locked) {
      try {
        await client.query('SELECT pg_advisory_unlock($1)', [REMINDER_RUN_LOCK_KEY])
      } catch (error) {
        console.error('[reminders] failed to release advisory lock', error)
      }
    }
    client.release()
  }
}

export async function sendTestReminderForStaff(staffSearch = 'demo'): Promise<ReminderTestResult> {
  const candidates = await query<ReminderCandidate>(`
    SELECT
      a.id AS assignment_id,
      a.venue_id,
      a.event_id,
      a.role,
      s.name AS staff_name,
      s.email AS staff_email,
      e.name AS event_name,
      e.date AS event_date,
      e.time AS event_time,
      e.notes AS event_notes,
      v.name AS venue_name,
      v.email_notifications_enabled,
      v.reminder_emails_enabled,
      v.logo_url,
      v.accent_color,
      v.email_footer
    FROM assignments a
    JOIN staff s ON s.id = a.staff_id
    JOIN events e ON e.id = a.event_id
    JOIN venues v ON v.id = a.venue_id
    WHERE lower(s.name) LIKE lower($1)
      AND s.status = 'active'
      AND v.status = 'active'
      AND e.date >= CURRENT_DATE
    ORDER BY e.date ASC, e.time ASC
    LIMIT 1
  `, [`${staffSearch}%`])

  const item = candidates[0]
  if (!item) {
    return { ok: false, sent: false, error: `No upcoming assignment found for ${staffSearch}` }
  }

  if (!item.email_notifications_enabled || !item.reminder_emails_enabled) {
    return { ok: false, sent: false, error: 'Reminder emails are disabled for this venue' }
  }

  const sent = await sendReminderEmail({
    to: item.staff_email,
    staffName: item.staff_name,
    eventName: item.event_name,
    eventDate: formatEventDate(item.event_date),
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

  return {
    ok: sent,
    sent,
    staff: item.staff_name,
    to: maskEmail(item.staff_email),
    event: item.event_name,
    date: formatEventDate(item.event_date),
    time: item.event_time || '',
    error: sent ? undefined : 'Resend did not accept the email',
  }
}

async function runDueReminderBatch(): Promise<ReminderRunResult> {
  const candidates = await query<ReminderCandidate>(`
    SELECT
      a.id AS assignment_id,
      a.venue_id,
      a.event_id,
      a.role,
      s.name AS staff_name,
      s.email AS staff_email,
      e.name AS event_name,
      e.date AS event_date,
      e.time AS event_time,
      e.notes AS event_notes,
      v.name AS venue_name,
      v.logo_url,
      v.accent_color,
      v.email_footer
    FROM assignments a
    JOIN staff s ON s.id = a.staff_id
    JOIN events e ON e.id = a.event_id
    JOIN venues v ON v.id = a.venue_id
    WHERE a.reminder_sent_at IS NULL
      AND s.status = 'active'
      AND v.status = 'active'
      AND v.email_notifications_enabled = true
      AND v.reminder_emails_enabled = true
      AND ((e.date::timestamp + COALESCE(e.time, '09:00'::time)) AT TIME ZONE $1) >= NOW()
      AND ((e.date::timestamp + COALESCE(e.time, '09:00'::time)) AT TIME ZONE $1) <= NOW() + (v.reminder_hours_before || ' hours')::interval
    ORDER BY e.date ASC, e.time ASC
    LIMIT 50
  `, [REMINDER_TIME_ZONE])

  let sent = 0
  let failed = 0

  for (const item of candidates) {
    const ok = await sendReminderEmail({
      to: item.staff_email,
      staffName: item.staff_name,
      eventName: item.event_name,
      eventDate: formatEventDate(item.event_date),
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

    if (ok) {
      const updated = await query<{ id: number }>(
        'UPDATE assignments SET reminder_sent_at=NOW() WHERE id=$1 AND reminder_sent_at IS NULL RETURNING id',
        [item.assignment_id]
      )
      sent += 1

      if (updated.length) {
        await logEventActivity({
          venueId: item.venue_id,
          eventId: item.event_id,
          activityType: 'reminder_sent',
          actorType: 'system',
          message: `System: Reminder email sent to ${item.staff_name} for ${eventRoleLabel(item.role)}.`,
          metadata: {
            assignment_id: item.assignment_id,
            staff_name: item.staff_name,
            role: item.role,
            role_label: eventRoleLabel(item.role),
            notification_channel: 'email',
            notification_type: 'shift_reminder',
            system_generated: true,
            notification_audit: true,
            staff_visible: false,
          },
        })
      }
    } else {
      failed += 1
    }
  }

  return { ok: true, checked: candidates.length, sent, failed }
}

export async function sendDueReminders(): Promise<ReminderRunResult> {
  const result = await withReminderRunLock(runDueReminderBatch)
  if (result) return result

  return {
    ok: true,
    checked: 0,
    sent: 0,
    failed: 0,
    skipped: true,
    reason: 'Another reminder run is already active.',
  }
}
