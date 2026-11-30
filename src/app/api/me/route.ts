import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import { query } from '@/lib/db'
import { ensureVenueWelcomeColumn } from '@/lib/venueWelcome'

type MeVenueRow = {
  name: string | null
  venue_contact_name: string | null
  trial_ends_at: string | null
  subscription_status: string | null
  welcome_seen_at: string | null
}

export async function GET(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({})
  let venue: MeVenueRow | undefined
  if (!session.isAdmin) {
    try {
      await ensureVenueWelcomeColumn()
      ;[venue] = await query<MeVenueRow>(
        'SELECT name, venue_contact_name, trial_ends_at::text, subscription_status, welcome_seen_at::text FROM venues WHERE id=$1',
        [session.venueId]
      )
    } catch {
      venue = undefined
    }
  }
  return NextResponse.json({
    venueSlug: session.venueSlug || null,
    isAdmin: session.isAdmin,
    name: venue?.name ?? null,
    contactName: venue?.venue_contact_name ?? null,
    trial_ends_at: venue?.trial_ends_at ?? null,
    subscription_status: venue?.subscription_status ?? null,
    welcome_seen_at: venue?.welcome_seen_at ?? null,
  })
}
