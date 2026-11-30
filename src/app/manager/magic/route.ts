import { NextRequest, NextResponse } from 'next/server'
import {
  ACCESS_SESSION_SECONDS,
  COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  REFRESH_SESSION_SECONDS,
  cookieOptions,
  createVenueSessionBundle,
  verifyVenueMagicToken,
} from '@/lib/auth'

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get('token') || ''
  const next = req.nextUrl.searchParams.get('next') || '/schedule'
  const loginUrl = new URL('/login', req.url)

  const verified = token ? verifyVenueMagicToken(token) : null
  if (!verified) return NextResponse.redirect(loginUrl)

  const safeNext = next.startsWith('/') && !next.startsWith('//') ? next : '/schedule'
  const { accessToken, refreshToken } = await createVenueSessionBundle(verified.venueId, verified.venueSlug, false)
  const res = NextResponse.redirect(new URL(safeNext, req.url))
  res.cookies.set(COOKIE_NAME, accessToken, cookieOptions(ACCESS_SESSION_SECONDS))
  res.cookies.set(REFRESH_COOKIE_NAME, refreshToken, cookieOptions(REFRESH_SESSION_SECONDS))
  return res
}
