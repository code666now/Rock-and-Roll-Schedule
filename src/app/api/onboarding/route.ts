import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import { query } from '@/lib/db'

const EVENT_SOURCES = new Set(['google_calendar', 'rr_schedule', 'undecided'])

type OnboardingState = {
  event_source: 'google_calendar' | 'rr_schedule' | 'undecided' | null
  onboarding_completed_at: string | null
  venue_slug: string
}

export async function GET(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const [venue] = await query<OnboardingState>(
    `SELECT event_source, onboarding_completed_at::text, slug AS venue_slug
     FROM venues
     WHERE id=$1`,
    [session.venueId]
  )
  if (!venue) return NextResponse.json({ error: 'Venue not found' }, { status: 404 })
  return NextResponse.json(venue, { headers: { 'Cache-Control': 'no-store' } })
}

export async function PATCH(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => ({})) as { event_source?: unknown }
  const eventSource = typeof body.event_source === 'string' ? body.event_source : ''
  if (!EVENT_SOURCES.has(eventSource)) {
    return NextResponse.json({ error: 'Choose how your venue manages events' }, { status: 400 })
  }

  const [venue] = await query<OnboardingState>(
    `UPDATE venues
     SET event_source=$1, onboarding_completed_at=NOW()
     WHERE id=$2
     RETURNING event_source, onboarding_completed_at::text, slug AS venue_slug`,
    [eventSource, session.venueId]
  )
  return NextResponse.json(venue)
}
