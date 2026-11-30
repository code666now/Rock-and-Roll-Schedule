import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import { query } from '@/lib/db'
import { assertEventAccess, ensureEventWorkspaceSchema, logEventActivity } from '@/lib/eventWorkspace'
import { EVENT_STAFFING_ROLES } from '@/lib/eventStaffing'
import { sendEventUpdateEmail, type VenueEmailBrand } from '@/lib/email'

const CATEGORIES: Record<string, string> = {
  venue_ops: 'Venue Ops',
  bar: 'Bar',
  production: 'Production',
  door: 'Door',
  hospitality: 'Hospitality',
  artist: 'Artist',
  guest_list: 'Guest List',
}

const ROLE_VALUES = EVENT_STAFFING_ROLES.map(role => role.value) as string[]
const ROLE_LABELS = Object.fromEntries(EVENT_STAFFING_ROLES.map(role => [role.value, role.label]))

function normalizeCategory(value: unknown) {
  const category = typeof value === 'string' ? value : ''
  return CATEGORIES[category] ? category : 'venue_ops'
}

function normalizeTargetScope(value: unknown) {
  return value === 'all_staff' || value === 'managers' ? value : 'roles'
}

function normalizeTargetRoles(value: unknown) {
  if (!Array.isArray(value)) return []
  return value.filter((role): role is string => typeof role === 'string' && ROLE_VALUES.includes(role))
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

export async function GET(_: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const eventId = Number(params.id)
  if (!Number.isFinite(eventId)) return NextResponse.json({ error: 'Invalid event' }, { status: 400 })
  const ok = await assertEventAccess(eventId, session.venueId)
  if (!ok) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  await ensureEventWorkspaceSchema()
  const updates = await query(
    `SELECT id, event_id, venue_id, author_type, author_id, category, message,
            target_scope, target_roles, notify, notified_at, created_at, updated_at
       FROM event_updates
      WHERE event_id=$1 AND venue_id=$2
      ORDER BY created_at DESC`,
    [eventId, session.venueId]
  )
  return NextResponse.json(updates)
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const eventId = Number(params.id)
  if (!Number.isFinite(eventId)) return NextResponse.json({ error: 'Invalid event' }, { status: 400 })
  const ok = await assertEventAccess(eventId, session.venueId)
  if (!ok) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const body = await req.json().catch(() => ({}))
  const category = normalizeCategory(body.category)
  const message = typeof body.message === 'string' ? body.message.trim() : ''
  const targetScope = normalizeTargetScope(body.target_scope)
  const targetRoles = targetScope === 'roles' ? normalizeTargetRoles(body.target_roles) : []
  const notify = Boolean(body.notify)

  if (!message) return NextResponse.json({ error: 'Message is required' }, { status: 400 })
  if (targetScope === 'roles' && targetRoles.length === 0) {
    return NextResponse.json({ error: 'Choose at least one target role' }, { status: 400 })
  }

  await ensureEventWorkspaceSchema()
  const [update] = await query(
    `INSERT INTO event_updates
       (venue_id, event_id, author_type, category, message, target_scope, target_roles, notify)
     VALUES ($1, $2, 'admin', $3, $4, $5, $6::text[], $7)
     RETURNING id, event_id, venue_id, author_type, author_id, category, message,
               target_scope, target_roles, notify, notified_at, created_at, updated_at`,
    [session.venueId, eventId, category, message, targetScope, targetRoles, notify]
  )

  let notified = 0
  if (notify && targetScope !== 'managers') {
    const rolesForEmail = targetScope === 'all_staff' ? ROLE_VALUES : targetRoles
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
          AND COALESCE(s.status, 'active')='active'
          AND a.role = ANY($3::text[])`,
      [eventId, session.venueId, rolesForEmail]
    )

    for (const recipient of recipients) {
      if (!recipient.email_notifications_enabled) continue
      const sent = await sendEventUpdateEmail({
        to: recipient.email,
        staffName: recipient.staff_name,
        eventName: recipient.event_name,
        eventDate: recipient.event_date,
        eventTime: recipient.event_time || '',
        venueBrand: venueBrand(recipient),
        category: CATEGORIES[category],
        message,
      })
      if (sent) notified += 1
    }

    if (notified > 0) {
      const [updated] = await query(
        `UPDATE event_updates
            SET notified_at=NOW(), updated_at=NOW()
          WHERE id=$1 AND venue_id=$2
          RETURNING id, event_id, venue_id, author_type, author_id, category, message,
                    target_scope, target_roles, notify, notified_at, created_at, updated_at`,
        [update.id, session.venueId]
      )
      Object.assign(update, updated)
    }
  }

  const roleSummary = targetScope === 'all_staff'
    ? 'all staff'
    : targetScope === 'managers'
      ? 'managers'
      : targetRoles.map(role => ROLE_LABELS[role] || role).join(', ')
  await logEventActivity({
    venueId: session.venueId,
    eventId,
    activityType: 'update_posted',
    message: `Admin posted a ${CATEGORIES[category]} update for ${roleSummary}.`,
    metadata: { update_id: update.id, category, target_scope: targetScope, target_roles: targetRoles, notify, notified },
  })

  return NextResponse.json({ ...update, notified_count: notified })
}
