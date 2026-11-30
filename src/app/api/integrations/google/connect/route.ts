import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import { GOOGLE_CALENDAR_SCOPE, googleOAuthConfigured, googleRedirectUri } from '@/lib/googleCalendar'

export async function GET(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const returnTo = req.nextUrl.searchParams.get('returnTo')
  const safeReturnTo = returnTo && returnTo.startsWith('/') && !returnTo.startsWith('//')
    ? returnTo
    : `/${session.venueSlug}/settings`

  if (!googleOAuthConfigured()) {
    const separator = safeReturnTo.includes('?') ? '&' : '?'
    return NextResponse.redirect(`${req.nextUrl.origin}${safeReturnTo}${separator}google=unconfigured`)
  }

  const state = crypto.randomBytes(24).toString('base64url')
  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  authUrl.searchParams.set('client_id', process.env.GOOGLE_CLIENT_ID || '')
  authUrl.searchParams.set('redirect_uri', googleRedirectUri(req))
  authUrl.searchParams.set('response_type', 'code')
  authUrl.searchParams.set('scope', GOOGLE_CALENDAR_SCOPE)
  authUrl.searchParams.set('access_type', 'offline')
  authUrl.searchParams.set('prompt', 'consent')
  authUrl.searchParams.set('state', state)

  const res = NextResponse.redirect(authUrl)
  res.cookies.set('rrs_google_oauth_state', state, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 10 * 60,
  })
  res.cookies.set('rrs_google_oauth_return_to', safeReturnTo, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 10 * 60,
  })
  return res
}
