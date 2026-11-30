import { NextRequest, NextResponse } from 'next/server'
import { hashPasswordSecure } from '@/lib/passwords'
import { query } from '@/lib/db'
import { hashPassword, getSession } from '@/lib/auth'

export async function GET(req: NextRequest) {
  const session = await getSession(req)
  if (!session?.isAdmin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const venues = await query<Record<string,unknown>>(`
    SELECT 
      v.id, v.name, v.slug, v.contact_email, v.notes, v.status, v.plan,
      v.trial_started_at, v.trial_ends_at, v.subscription_status, v.subscribed_at,
      v.logo_url, v.accent_color, v.email_footer,
      v.last_login, v.stripe_customer_id, v.created_at,
      COUNT(DISTINCT e.id) AS event_count,
      COUNT(DISTINCT s.id) AS staff_count
    FROM venues v
    LEFT JOIN events e ON e.venue_id = v.id
    LEFT JOIN staff s ON s.venue_id = v.id
    WHERE v.slug != '__admin__'
    GROUP BY v.id
    ORDER BY v.created_at DESC
  `)
  return NextResponse.json(venues)
}

export async function POST(req: NextRequest) {
  const session = await getSession(req)
  if (!session?.isAdmin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { name, slug, password, contact_email, notes, logo_url, accent_color, email_footer } = await req.json()
  if (!name || !slug || !password) return NextResponse.json({ error: 'Missing fields' }, { status: 400 })
  if (accent_color && !/^#[0-9a-fA-F]{6}$/.test(accent_color)) {
    return NextResponse.json({ error: 'Accent color must be a hex color like #c8f135' }, { status: 400 })
  }
  const hash = await hashPasswordSecure(password)
  try {
    const [venue] = await query(
      `INSERT INTO venues
       (name, slug, password_hash, contact_email, notes, status, plan, trial_started_at, trial_ends_at, subscription_status, logo_url, accent_color, email_footer)
       VALUES ($1,$2,$3,$4,$5,$6,'FULL_PRODUCT',NOW(),NOW() + INTERVAL '30 days','trialing',$7,$8,$9)
       RETURNING id, name, slug, plan, trial_started_at, trial_ends_at, subscription_status`,
      [name, slug, hash, contact_email || null, notes || null, 'active', logo_url || null, accent_color || '#c8f135', email_footer || null]
    )
    return NextResponse.json(venue, { status: 201 })
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : 'Failed'
    if (msg.includes('unique')) return NextResponse.json({ error: 'Venue ID already exists' }, { status: 409 })
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
