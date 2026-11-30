import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { getSession } from '@/lib/auth'
import { sendMonthlyScheduleEmail, type MonthlyScheduleShift } from '@/lib/email'
import { recordAssignmentNotification } from '@/lib/notificationTracking'
import { staffActionUrl } from '@/lib/staffInvite'
import { logEventActivity } from '@/lib/eventWorkspace'
import { markPlanningCompleteForVenue, nextMonthValue } from '@/lib/landingRouting'
import { getActiveRoles } from '@/lib/roleConfig'

const ROLE_LABELS: Record<string, string> = {
  bar_staff: 'Bar Staff',
  door_staff: 'Door Staff',
  security: 'Security',
}

function formatEventDate(date: string | Date) {
  const value = date instanceof Date ? date.toISOString() : date
  return value.split('T')[0]
}

function monthLabel(monthValue: string) {
  const [year, month] = monthValue.split('-').map(Number)
  return new Date(year, month - 1, 1).toLocaleDateString('en-US', { month: 'long' })
}

type ShiftRow = {
  assignment_id: number
  staff_id: number
  staff_name: string
  staff_email: string | null
  staff_password_hash: string | null
  role: string
  event_id: number
  event_name: string
  event_date: string | Date
  event_time: string | null
  event_notes: string | null
  venue_name: string
  logo_url: string | null
  accent_color: string | null
  email_footer: string | null
  email_notifications_enabled: boolean
  assignment_emails_enabled: boolean
}

export async function POST(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => ({}))
  const staffIds = Array.isArray(body.staff_ids)
    ? Array.from(new Set<number>(body.staff_ids.map((id: unknown) => Number(id)).filter(Number.isInteger)))
    : []
  const month = typeof body.month === 'string' && /^\d{4}-\d{2}$/.test(body.month) ? body.month : ''

  if (!staffIds.length) return NextResponse.json({ error: 'Select at least one person' }, { status: 400 })
  if (!month) return NextResponse.json({ error: 'Month is required' }, { status: 400 })

  const start = `${month}-01`
  const [year, monthNumber] = month.split('-').map(Number)
  const endDate = new Date(year, monthNumber, 1)
  const end = `${endDate.getFullYear()}-${String(endDate.getMonth() + 1).padStart(2, '0')}-01`
  const activeRoles = await getActiveRoles(session.venueId)
  const notifyRoles = Object.keys(ROLE_LABELS).filter(role => activeRoles.includes(role))
  if (!notifyRoles.length) return NextResponse.json({ error: 'No active batch-notify roles' }, { status: 400 })

  const rows = await query<ShiftRow>(
    `SELECT
       a.id AS assignment_id,
       s.id AS staff_id,
       s.name AS staff_name,
       s.email AS staff_email,
       s.password_hash AS staff_password_hash,
       a.role,
       e.id AS event_id,
       e.name AS event_name,
       e.date AS event_date,
       e.time AS event_time,
       e.notes AS event_notes,
       v.name AS venue_name,
       v.logo_url,
       v.accent_color,
       v.email_footer,
       v.email_notifications_enabled,
       v.assignment_emails_enabled
     FROM assignments a
     JOIN staff s ON s.id = a.staff_id
     JOIN events e ON e.id = a.event_id
     JOIN venues v ON v.id = a.venue_id
     WHERE a.venue_id=$1
       AND s.id = ANY($2::int[])
       AND a.role = ANY($3::text[])
       AND e.date >= $4::date
       AND e.date < $5::date
       AND e.date >= CURRENT_DATE
     ORDER BY s.name ASC, e.date ASC, e.time ASC`,
    [session.venueId, staffIds, notifyRoles, start, end]
  )

  const grouped = rows.reduce((groups, row) => {
    const current = groups.get(row.staff_id) || []
    current.push(row)
    groups.set(row.staff_id, current)
    return groups
  }, new Map<number, ShiftRow[]>())

  const sent: Array<{ staff_id: number; staff_name: string; shift_count: number; email_status: 'sent' | 'off' | 'failed' }> = []

  for (const staffId of staffIds) {
    const shifts = grouped.get(staffId) || []
    if (!shifts.length) continue
    const first = shifts[0]
    if (!first.email_notifications_enabled || !first.assignment_emails_enabled || !first.staff_email) {
      sent.push({ staff_id: staffId, staff_name: first.staff_name, shift_count: shifts.length, email_status: 'off' })
      continue
    }

    const myShiftsUrl = await staffActionUrl({
      staffId,
      hasPasscode: Boolean(first.staff_password_hash),
    })
    const scheduleShifts: MonthlyScheduleShift[] = shifts.map(shift => ({
      eventName: shift.event_name,
      eventDate: formatEventDate(shift.event_date),
      eventTime: shift.event_time || '',
      notes: shift.event_notes || '',
      roleLabel: ROLE_LABELS[shift.role] || shift.role,
    }))

    const ok = await sendMonthlyScheduleEmail({
      to: first.staff_email,
      staffName: first.staff_name,
      monthLabel: monthLabel(month),
      shifts: scheduleShifts,
      venueBrand: {
        name: first.venue_name,
        logoUrl: first.logo_url,
        accentColor: first.accent_color,
        emailFooter: first.email_footer,
      },
      myShiftsUrl,
    })

    const assignmentIds = shifts.map(shift => shift.assignment_id)
    await recordAssignmentNotification(assignmentIds, ok ? 'sent' : 'failed')
    if (ok) {
      for (const shift of shifts) {
        await logEventActivity({
          venueId: session.venueId,
          eventId: shift.event_id,
          activityType: 'assignment_email_sent',
          actorType: 'system',
          message: `System: Monthly schedule email sent to ${first.staff_name}.`,
          metadata: {
            staff_id: staffId,
            staff_name: first.staff_name,
            role: shift.role,
            role_label: ROLE_LABELS[shift.role] || shift.role,
            notification_channel: 'email',
            notification_type: 'monthly_schedule',
            month,
            system_generated: true,
            notification_audit: true,
            staff_visible: false,
          },
        })
      }
    }

    sent.push({
      staff_id: staffId,
      staff_name: first.staff_name,
      shift_count: shifts.length,
      email_status: ok ? 'sent' : 'failed',
    })
  }

  const sentCount = sent.filter(item => item.email_status === 'sent').length
  if (sentCount > 0 && month === nextMonthValue(new Date())) {
    await markPlanningCompleteForVenue(session.venueId, month)
  }

  return NextResponse.json({
    ok: true,
    month,
    sent_count: sentCount,
    recipients: sent,
  })
}
