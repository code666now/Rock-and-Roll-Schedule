import { NextRequest, NextResponse } from 'next/server'
import { hashPasswordSecure } from '@/lib/passwords'
import { query } from '@/lib/db'
import { getSession, hashPassword } from '@/lib/auth'
import { revokeActorSessions } from '@/lib/persistentSessions'
import { getPlanEntitlements } from '@/lib/entitlements'
import type { PlanEntitlements } from '@/lib/entitlements'

const ALLOWED_ROLES = new Set(['sound_engineer', 'bar_staff', 'door_staff', 'security'])

type VenueSettings = {
  name: string
  slug: string
  status: string
  plan: string
  trial_started_at: string | null
  trial_ends_at: string | null
  subscription_status: 'trialing' | 'active' | 'past_due' | 'canceled' | 'expired' | null
  subscribed_at: string | null
  entitlements?: PlanEntitlements
  city: string | null
  contact_email: string | null
  reminder_hour: number
  email_notifications_enabled: boolean
  assignment_emails_enabled: boolean
  reminder_emails_enabled: boolean
  reminder_hours_before: number
  batch_notify_threshold: number
  planning_mode_window_days: number
  planning_mode_min_events: number
  planning_mode_low_fill_percent: number
  planning_mode_complete_percent: number
  planning_complete_month: string | null
  default_shift_roles: string[]
  event_source: 'google_calendar' | 'rr_schedule' | 'undecided' | null
  onboarding_completed_at: string | null
  logo_url: string | null
  accent_color: string
  email_footer: string | null
  venue_address: string | null
  maps_url: string | null
  parking_instructions: string | null
  default_load_in_notes: string | null
  wifi_info: string | null
  green_room_notes: string | null
  venue_contact_name: string | null
  venue_contact_phone: string | null
  venue_contact_email: string | null
  accessibility_notes: string | null
}

let venueSettingsSchemaReady = false

async function ensureVenueSettingsSchema() {
  if (venueSettingsSchemaReady) return
  await query('ALTER TABLE venues ADD COLUMN IF NOT EXISTS batch_notify_threshold INTEGER NOT NULL DEFAULT 5')
  await query('ALTER TABLE venues ADD COLUMN IF NOT EXISTS planning_mode_window_days INTEGER NOT NULL DEFAULT 7')
  await query('ALTER TABLE venues ADD COLUMN IF NOT EXISTS planning_mode_min_events INTEGER NOT NULL DEFAULT 5')
  await query('ALTER TABLE venues ADD COLUMN IF NOT EXISTS planning_mode_low_fill_percent INTEGER NOT NULL DEFAULT 20')
  await query('ALTER TABLE venues ADD COLUMN IF NOT EXISTS planning_mode_complete_percent INTEGER NOT NULL DEFAULT 80')
  await query('ALTER TABLE venues ADD COLUMN IF NOT EXISTS planning_complete_month VARCHAR(7)')
  venueSettingsSchemaReady = true
}

export async function GET(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  await ensureVenueSettingsSchema()
  const [venue] = await query<VenueSettings>(
    `SELECT
      name,
      slug,
      status,
      plan,
      trial_started_at,
      trial_ends_at,
      subscription_status,
      subscribed_at,
      city,
      contact_email,
      reminder_hour,
      email_notifications_enabled,
      assignment_emails_enabled,
      reminder_emails_enabled,
      reminder_hours_before,
      batch_notify_threshold,
      planning_mode_window_days,
      planning_mode_min_events,
      planning_mode_low_fill_percent,
      planning_mode_complete_percent,
      planning_complete_month,
      default_shift_roles,
      event_source,
      onboarding_completed_at,
      logo_url,
      accent_color,
      email_footer,
      venue_address,
      maps_url,
      parking_instructions,
      default_load_in_notes,
      wifi_info,
      green_room_notes,
      venue_contact_name,
      venue_contact_phone,
      venue_contact_email,
      accessibility_notes
    FROM venues
    WHERE id = $1`,
    [session.venueId]
  )
  if (!venue) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({ ...venue, entitlements: getPlanEntitlements(venue.plan) })
}

export async function PATCH(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await req.json()
  await ensureVenueSettingsSchema()
  const updates: string[] = []
  const values: unknown[] = []
  let i = 1

  if (typeof body.name === 'string') {
    const name = body.name.trim()
    if (!name) return NextResponse.json({ error: 'Venue name is required' }, { status: 400 })
    updates.push(`name=$${i++}`)
    values.push(name)
  }
  if (body.contact_email !== undefined) {
    const email = String(body.contact_email || '').trim()
    updates.push(`contact_email=$${i++}`)
    values.push(email || null)
  }
  if (body.city !== undefined) {
    updates.push(`city=$${i++}`)
    values.push(String(body.city || '').trim() || null)
  }
  if (body.reminder_hour !== undefined) {
    const hour = Number(body.reminder_hour)
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
      return NextResponse.json({ error: 'Reminder hour must be between 0 and 23' }, { status: 400 })
    }
    updates.push(`reminder_hour=$${i++}`)
    values.push(hour)
  }
  if (body.email_notifications_enabled !== undefined) {
    updates.push(`email_notifications_enabled=$${i++}`)
    values.push(Boolean(body.email_notifications_enabled))
  }
  if (body.assignment_emails_enabled !== undefined) {
    updates.push(`assignment_emails_enabled=$${i++}`)
    values.push(Boolean(body.assignment_emails_enabled))
  }
  if (body.reminder_emails_enabled !== undefined) {
    updates.push(`reminder_emails_enabled=$${i++}`)
    values.push(Boolean(body.reminder_emails_enabled))
  }
  if (body.reminder_hours_before !== undefined) {
    const hours = Number(body.reminder_hours_before)
    if (!Number.isInteger(hours) || hours < 1 || hours > 168) {
      return NextResponse.json({ error: 'Reminder must be between 1 hour and 7 days before shift' }, { status: 400 })
    }
    updates.push(`reminder_hours_before=$${i++}`)
    values.push(hours)
  }
  if (body.batch_notify_threshold !== undefined) {
    const threshold = Number(body.batch_notify_threshold)
    if (!Number.isInteger(threshold) || threshold < 1 || threshold > 100) {
      return NextResponse.json({ error: 'Batch notification threshold must be between 1 and 100' }, { status: 400 })
    }
    updates.push(`batch_notify_threshold=$${i++}`)
    values.push(threshold)
  }
  if (body.planning_mode_window_days !== undefined) {
    const days = Number(body.planning_mode_window_days)
    if (!Number.isInteger(days) || days < 1 || days > 31) {
      return NextResponse.json({ error: 'Planning window must be between 1 and 31 days' }, { status: 400 })
    }
    updates.push(`planning_mode_window_days=$${i++}`)
    values.push(days)
  }
  if (body.planning_mode_min_events !== undefined) {
    const events = Number(body.planning_mode_min_events)
    if (!Number.isInteger(events) || events < 1 || events > 500) {
      return NextResponse.json({ error: 'Planning event minimum must be between 1 and 500' }, { status: 400 })
    }
    updates.push(`planning_mode_min_events=$${i++}`)
    values.push(events)
  }
  if (body.planning_mode_low_fill_percent !== undefined) {
    const percent = Number(body.planning_mode_low_fill_percent)
    if (!Number.isInteger(percent) || percent < 0 || percent > 100) {
      return NextResponse.json({ error: 'Planning low-fill threshold must be between 0 and 100' }, { status: 400 })
    }
    updates.push(`planning_mode_low_fill_percent=$${i++}`)
    values.push(percent)
  }
  if (body.planning_mode_complete_percent !== undefined) {
    const percent = Number(body.planning_mode_complete_percent)
    if (!Number.isInteger(percent) || percent < 0 || percent > 100) {
      return NextResponse.json({ error: 'Planning completion threshold must be between 0 and 100' }, { status: 400 })
    }
    updates.push(`planning_mode_complete_percent=$${i++}`)
    values.push(percent)
  }
  if (body.default_shift_roles !== undefined) {
    const roles = Array.isArray(body.default_shift_roles)
      ? body.default_shift_roles.filter((role: unknown) => typeof role === 'string' && ALLOWED_ROLES.has(role))
      : []
    if (roles.length === 0) return NextResponse.json({ error: 'Select at least one default role' }, { status: 400 })
    updates.push(`default_shift_roles=$${i++}`)
    values.push(roles)
  }
  if (body.event_source !== undefined) {
    const eventSource = body.event_source === 'google_calendar' || body.event_source === 'rr_schedule' || body.event_source === 'undecided'
      ? body.event_source
      : null
    if (!eventSource) return NextResponse.json({ error: 'Choose how this venue manages events' }, { status: 400 })
    updates.push(`event_source=$${i++}`)
    values.push(eventSource)
    updates.push(`onboarding_completed_at=COALESCE(onboarding_completed_at, NOW())`)
  }
  if (body.logo_url !== undefined) {
    updates.push(`logo_url=$${i++}`)
    values.push(String(body.logo_url || '').trim() || null)
  }
  if (body.accent_color !== undefined) {
    const color = String(body.accent_color || '').trim()
    if (color && !/^#[0-9a-fA-F]{6}$/.test(color)) {
      return NextResponse.json({ error: 'Accent color must be a hex color like #c8f135' }, { status: 400 })
    }
    updates.push(`accent_color=$${i++}`)
    values.push(color || '#c8f135')
  }
  if (body.email_footer !== undefined) {
    updates.push(`email_footer=$${i++}`)
    values.push(String(body.email_footer || '').trim() || null)
  }
  const operationsFields = [
    'venue_address',
    'maps_url',
    'parking_instructions',
    'default_load_in_notes',
    'wifi_info',
    'green_room_notes',
    'venue_contact_name',
    'venue_contact_phone',
    'venue_contact_email',
    'accessibility_notes',
  ] as const
  for (const field of operationsFields) {
    if (body[field] !== undefined) {
      updates.push(`${field}=$${i++}`)
      values.push(String(body[field] || '').trim() || null)
    }
  }
  const passwordChanged = typeof body.password === 'string' && body.password.length > 0
  if (passwordChanged) {
    if (body.password.length < 8) return NextResponse.json({ error: 'Passcode must be at least 8 characters' }, { status: 400 })
    updates.push(`password_hash=$${i++}`)
    values.push(await hashPasswordSecure(body.password))
  }

  if (!updates.length) return NextResponse.json({ error: 'Nothing to update' }, { status: 400 })

  values.push(session.venueId)
  const [venue] = await query<VenueSettings>(
    `UPDATE venues
     SET ${updates.join(', ')}
     WHERE id = $${i}
     RETURNING
       name,
       slug,
       status,
       plan,
       city,
       contact_email,
       reminder_hour,
       email_notifications_enabled,
       assignment_emails_enabled,
       reminder_emails_enabled,
       reminder_hours_before,
       batch_notify_threshold,
       planning_mode_window_days,
       planning_mode_min_events,
       planning_mode_low_fill_percent,
       planning_mode_complete_percent,
       planning_complete_month,
       default_shift_roles,
       event_source,
       onboarding_completed_at,
       logo_url,
       accent_color,
       email_footer,
       venue_address,
       maps_url,
       parking_instructions,
       default_load_in_notes,
       wifi_info,
       green_room_notes,
       venue_contact_name,
       venue_contact_phone,
       venue_contact_email,
       accessibility_notes`,
    values
  )
  if (passwordChanged) await revokeActorSessions('venue', session.venueId)
  return NextResponse.json({ ...venue, entitlements: getPlanEntitlements(venue.plan) })
}
