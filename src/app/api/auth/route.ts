import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import {
  ACCESS_SESSION_SECONDS,
  COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  REFRESH_SESSION_SECONDS,
  cookieOptions,
  createVenueSessionBundle,
  revokeVenueSession,
} from '@/lib/auth'
import { hashPasswordSecure, verifyPassword } from '@/lib/passwords'

export async function POST(req: NextRequest) {
  try {
    const { slug, password } = await req.json()
    if (!slug || !password) return NextResponse.json({ error: 'Missing credentials' }, { status: 400 })
    const [venue] = await query<{ id: number; slug: string; name: string; status: string; event_source: string | null; password_hash: string | null }>(
      'SELECT id, slug, name, status, event_source, password_hash FROM venues WHERE slug = $1',
      [slug]
    )
    const check = await verifyPassword(password, venue?.password_hash)
    if (!venue || !check.ok) return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 })
    if (check.needsRehash) {
      await query('UPDATE venues SET password_hash=$1 WHERE id=$2', [await hashPasswordSecure(password), venue.id])
    }
    if (venue.status === 'inactive') return NextResponse.json({ error: 'Account is inactive. Contact support.' }, { status: 403 })
    const isAdmin = slug === '__admin__'
    // Update last_login
    await query('UPDATE venues SET last_login = NOW() WHERE id = $1', [venue.id])
    const { accessToken, refreshToken } = await createVenueSessionBundle(venue.id, venue.slug, isAdmin)
    const redirectTo = isAdmin
      ? '/admin'
      : venue.event_source
        ? `/${venue.slug}/schedule?view=week`
        : `/${venue.slug}/onboarding`
    const res = NextResponse.json({ ok: true, venue: venue.name, slug: venue.slug, isAdmin, redirectTo })
    res.cookies.set(COOKIE_NAME, accessToken, cookieOptions(ACCESS_SESSION_SECONDS))
    res.cookies.set(REFRESH_COOKIE_NAME, refreshToken, cookieOptions(REFRESH_SESSION_SECONDS))
    return res
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Server error' }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest) {
  await revokeVenueSession(req)
  const res = NextResponse.json({ ok: true })
  res.cookies.delete(COOKIE_NAME)
  res.cookies.delete(REFRESH_COOKIE_NAME)
  return res
}
