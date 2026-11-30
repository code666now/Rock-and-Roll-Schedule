import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { getSession } from '@/lib/auth'
import { ensureGoogleEventChangesSchema } from '@/lib/googleChangeReviews'
import { ensureEventWorkspaceSchema, logEventActivity } from '@/lib/eventWorkspace'
import { sendEventUpdateEmail, type VenueEmailBrand } from '@/lib/email'
import { staffGoogleChangeMessage, type GoogleChangeDetection } from '@/lib/googleChanges'

type ChangeRow = {
  id: number
  venue_id: number
  event_id: number | null
  google_calendar_id: string
  google_event_id: string
  change_type: GoogleChangeDetection['changeType']
  summary: string
  status: string
  local_snapshot: GoogleChangeDetection['localSnapshot']
  google_snapshot: GoogleChangeDetection['googleSnapshot']
  diffs: GoogleChangeDetection['diffs']
}

function venueBrand(row: {
  venue_name: string
  logo_url: string | null
  accent_color: string | null
  email_footer: string | null
}): VenueEmailBrand {
  return {
    name: row.venue_name,
    logoUrl: row.logo_url,
    accentColor: row.accent_color,
    emailFooter: row.email_footer,
  }
}

async function applyChange(change: ChangeRow) {
  if (!change.event_id) return null

  const updates: string[] = ['google_event_etag=$1', 'google_sync_status_updated_at=NOW()']
  const values: unknown[] = [change.google_snapshot.etag]
  let i = 2

  if (change.change_type === 'cancelled') {
    updates.push(`google_sync_status=$${i++}`)
    values.push('google_cancelled')
  } else {
    updates.push(`google_sync_status=$${i++}`)
    values.push('current')
  }

  for (const diff of change.diffs) {
    if (change.change_type === 'cancelled') continue
    if (diff.field === 'name') {
      updates.push(`name=$${i++}`)
      values.push(diff.next)
    }
    if (diff.field === 'date') {
      updates.push(`date=$${i++}`)
      values.push(diff.next)
    }
    if (diff.field === 'time') {
      updates.push(`time=$${i++}`)
      values.push(diff.next)
    }
    if (diff.field === 'notes') {
      updates.push(`notes=$${i++}`)
      values.push(diff.next)
    }
  }

  values.push(change.event_id, change.venue_id)
  const [event] = await query(
    `UPDATE events SET ${updates.join(', ')}
      WHERE id=$${i++} AND venue_id=$${i}
      RETURNING *`,
    values
  )
  return event || null
}

async function notifyAssignedStaff(change: ChangeRow) {
  if (!change.event_id) return 0
  const message = staffGoogleChangeMessage({
    changeType: change.change_type,
    summary: change.summary,
    diffs: change.diffs,
    googleSnapshot: change.google_snapshot,
    localSnapshot: change.local_snapshot,
  })

  const recipients = await query<{
    email: string
    staff_name: string
    event_name: string
    event_date: string
    event_time: string | null
    role: string
    venue_name: string
    logo_url: string | null
    accent_color: string | null
    email_footer: string | null
    email_notifications_enabled: boolean
  }>(
    `SELECT DISTINCT s.email, s.name AS staff_name, a.role,
            e.name AS event_name, e.date::text AS event_date, e.time::text AS event_time,
            v.name AS venue_name, v.logo_url, v.accent_color, v.email_footer,
            v.email_notifications_enabled
       FROM assignments a
       JOIN staff s ON s.id=a.staff_id AND s.venue_id=a.venue_id
       JOIN events e ON e.id=a.event_id AND e.venue_id=a.venue_id
       JOIN venues v ON v.id=a.venue_id
      WHERE a.event_id=$1
        AND a.venue_id=$2
        AND a.staff_id IS NOT NULL
        AND COALESCE(s.status, 'active')='active'`,
    [change.event_id, change.venue_id]
  )

  let notified = 0
  for (const recipient of recipients) {
    if (!recipient.email_notifications_enabled) continue
    const sent = await sendEventUpdateEmail({
      to: recipient.email,
      staffName: recipient.staff_name,
      eventName: recipient.event_name,
      eventDate: recipient.event_date,
      eventTime: recipient.event_time || '',
      venueBrand: venueBrand(recipient),
      category: 'Venue Ops',
      message,
    })
    if (sent) notified += 1
  }

  const roles = Array.from(new Set(recipients.map(recipient => recipient.role)))
  await ensureEventWorkspaceSchema()
  const [update] = await query<{ id: number }>(
    `INSERT INTO event_updates
       (venue_id, event_id, author_type, category, message, target_scope, target_roles, notify, notified_at)
     VALUES ($1, $2, 'admin', 'venue_ops', $3, 'all_staff', $4::text[], true, CASE WHEN $5 > 0 THEN NOW() ELSE NULL END)
     RETURNING id`,
    [change.venue_id, change.event_id, message, roles, notified]
  )

  await logEventActivity({
    venueId: change.venue_id,
    eventId: change.event_id,
    activityType: 'google_change_staff_notified',
    message: `Admin notified ${notified} assigned staff about a Google Calendar change.`,
    metadata: {
      google_change_id: change.id,
      update_id: update?.id || null,
      change_type: change.change_type,
      notified,
    },
  })

  return notified
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  await ensureGoogleEventChangesSchema()
  const body = await req.json().catch(() => ({})) as { action?: string }
  const action = body.action
  if (action !== 'ignore' && action !== 'apply' && action !== 'apply_notify') {
    return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
  }

  const [change] = await query<ChangeRow>(
    `SELECT id, venue_id, event_id, google_calendar_id, google_event_id,
            change_type, summary, status, local_snapshot, google_snapshot, diffs
       FROM google_event_changes
      WHERE id=$1 AND venue_id=$2`,
    [params.id, session.venueId]
  )
  if (!change) return NextResponse.json({ error: 'Google change not found' }, { status: 404 })
  if (change.status !== 'pending') return NextResponse.json({ error: 'Google change is already resolved' }, { status: 400 })
  if (!change.event_id) return NextResponse.json({ error: 'Linked local event not found' }, { status: 404 })

  if (action === 'ignore') {
    await query(
      `UPDATE google_event_changes
          SET status='ignored', resolution='ignored', resolved_at=NOW(), updated_at=NOW()
        WHERE id=$1 AND venue_id=$2`,
      [change.id, session.venueId]
    )
    await logEventActivity({
      venueId: session.venueId,
      eventId: change.event_id,
      activityType: 'google_change_ignored',
      message: 'Admin ignored a Google Calendar change.',
      metadata: { google_change_id: change.id, change_type: change.change_type },
    })
    return NextResponse.json({ ok: true, status: 'ignored' })
  }

  const event = await applyChange(change)
  const notified = action === 'apply_notify' ? await notifyAssignedStaff(change) : 0
  await query(
    `UPDATE google_event_changes
        SET status='resolved',
            resolution=$1,
            notified_count=$2,
            resolved_at=NOW(),
            updated_at=NOW()
      WHERE id=$3 AND venue_id=$4`,
    [action, notified, change.id, session.venueId]
  )
  await logEventActivity({
    venueId: session.venueId,
    eventId: change.event_id,
    activityType: 'google_change_applied',
    message: notified
      ? `Admin applied a Google Calendar change and notified ${notified} assigned staff.`
      : 'Admin applied a Google Calendar change.',
    metadata: {
      google_change_id: change.id,
      change_type: change.change_type,
      notified,
    },
  })

  return NextResponse.json({ ok: true, status: 'resolved', event, notified_count: notified })
}
