import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import {
  ACCESS_SESSION_SECONDS,
  COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  REFRESH_SESSION_SECONDS,
  cookieOptions,
  createVenueSessionBundle,
} from '@/lib/auth'
import { hashPasswordSecure } from '@/lib/passwords'
import { clientIp, rateLimit } from '@/lib/rateLimit'

function slugify(name: string) {
  return name
    .toLowerCase()
    .trim()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60)
}

export async function POST(req: NextRequest) {
  if (!rateLimit(`signup:${clientIp(req)}`, 5, 60 * 60 * 1000)) {
    return NextResponse.json({ error: 'Too many signups from this connection. Try again later.' }, { status: 429 })
  }
  try {
    const body = await req.json().catch(() => ({}))
    const venueName = typeof body.venue_name === 'string' ? body.venue_name.trim() : ''
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    const password = typeof body.password === 'string' ? body.password : ''

    if (!venueName) return NextResponse.json({ error: 'Enter your venue name' }, { status: 400 })
    if (venueName.length < 2) return NextResponse.json({ error: 'Venue name must be at least 2 characters' }, { status: 400 })
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ error: 'Enter a valid email address' }, { status: 400 })
    if (password.length < 8) return NextResponse.json({ error: 'Password must be at least 8 characters' }, { status: 400 })

    const base = slugify(venueName)
    if (!base) return NextResponse.json({ error: 'Enter your venue name' }, { status: 400 })

    // Find a free slug: base, base-2, base-3...
    const taken = await query<{ slug: string }>(
      `SELECT slug FROM venues WHERE slug = $1 OR slug LIKE $2`,
      [base, `${base}-%`]
    )
    const takenSet = new Set(taken.map(row => row.slug))
    let slug = base
    for (let n = 2; takenSet.has(slug); n++) slug = `${base}-${n}`

    const hash = await hashPasswordSecure(password)
    let venue: { id: number; slug: string; name: string } | undefined
    for (let attempt = 0; attempt < 3 && !venue; attempt++) {
      try {
        ;[venue] = await query<{ id: number; slug: string; name: string }>(
          `INSERT INTO venues
           (name, slug, password_hash, contact_email, status, plan, trial_started_at, trial_ends_at, subscription_status)
           VALUES ($1, $2, $3, $4, 'active', 'FULL_PRODUCT', NOW(), NOW() + INTERVAL '30 days', 'trialing')
           RETURNING id, slug, name`,
          [venueName, slug, hash, email]
        )
      } catch (e) {
        const msg = e instanceof Error ? e.message : ''
        if (!msg.includes('unique')) throw e
        slug = `${base}-${Date.now() % 10000}`
      }
    }
    if (!venue) return NextResponse.json({ error: 'Could not create your venue. Try again.' }, { status: 500 })

    await query('UPDATE venues SET last_login = NOW() WHERE id = $1', [venue.id])
    const { accessToken, refreshToken } = await createVenueSessionBundle(venue.id, venue.slug, false)
    const res = NextResponse.json({
      ok: true,
      slug: venue.slug,
      venue: venue.name,
      redirectTo: `/${venue.slug}/onboarding`,
    }, { status: 201 })
    res.cookies.set(COOKIE_NAME, accessToken, cookieOptions(ACCESS_SESSION_SECONDS))
    res.cookies.set(REFRESH_COOKIE_NAME, refreshToken, cookieOptions(REFRESH_SESSION_SECONDS))
    return res
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Could not create your venue. Try again.' }, { status: 500 })
  }
}
