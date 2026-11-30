import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { getSession } from '@/lib/auth'
import { encryptToken } from '@/lib/secureTokens'
import { appOrigin, exchangeCodeForTokens } from '@/lib/googleCalendar'

export async function GET(req: NextRequest) {
  const session = await getSession(req)
  const origin = appOrigin(req)
  if (!session) return NextResponse.redirect(`${origin}/login`)

  const url = new URL(req.url)
  const code = url.searchParams.get('code')
  const state = url.searchParams.get('state')
  const expectedState = req.cookies.get('rrs_google_oauth_state')?.value
  const returnTo = req.cookies.get('rrs_google_oauth_return_to')?.value || `/${session.venueSlug}/settings`
  const safeReturnTo = returnTo.startsWith('/') && !returnTo.startsWith('//') ? returnTo : `/${session.venueSlug}/settings`
  if (!code || !state || !expectedState || state !== expectedState) {
    const separator = safeReturnTo.includes('?') ? '&' : '?'
    return NextResponse.redirect(`${origin}${safeReturnTo}${separator}google=failed`)
  }

  try {
    const tokens = await exchangeCodeForTokens(code, req)
    const expiresAt = new Date(Date.now() + (tokens.expires_in || 3600) * 1000)
    let selectedCalendarId: string | null = null
    let selectedCalendarSummary: string | null = null
    let googleAccountEmail: string | null = null
    try {
      const calendarRes = await fetch('https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=reader', {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      })
      const calendarData = await calendarRes.json() as {
        items?: Array<{ id: string; summary: string; primary?: boolean }>
      }
      const calendars = calendarData.items || []
      const calendar = calendars.find(item => item.primary) || (calendars.length === 1 ? calendars[0] : null)
      selectedCalendarId = calendar?.id || null
      selectedCalendarSummary = calendar?.summary || calendar?.id || null
      googleAccountEmail = selectedCalendarId?.includes('@') ? selectedCalendarId : null
    } catch {
      // Calendar selection can still happen manually in Settings.
    }
    await query(
      `INSERT INTO google_calendar_connections (
        venue_id, google_account_email, access_token_encrypted, refresh_token_encrypted,
        token_expires_at, selected_calendar_id, selected_calendar_summary, updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
       ON CONFLICT (venue_id)
       DO UPDATE SET
        google_account_email=COALESCE(EXCLUDED.google_account_email, google_calendar_connections.google_account_email),
        access_token_encrypted=EXCLUDED.access_token_encrypted,
        refresh_token_encrypted=COALESCE(EXCLUDED.refresh_token_encrypted, google_calendar_connections.refresh_token_encrypted),
        token_expires_at=EXCLUDED.token_expires_at,
        selected_calendar_id=COALESCE(EXCLUDED.selected_calendar_id, google_calendar_connections.selected_calendar_id),
        selected_calendar_summary=COALESCE(EXCLUDED.selected_calendar_summary, google_calendar_connections.selected_calendar_summary),
        updated_at=NOW()`,
      [
        session.venueId,
        googleAccountEmail,
        encryptToken(tokens.access_token),
        encryptToken(tokens.refresh_token),
        expiresAt,
        selectedCalendarId,
        selectedCalendarSummary,
      ]
    )
    const separator = safeReturnTo.includes('?') ? '&' : '?'
    const res = NextResponse.redirect(`${origin}${safeReturnTo}${separator}google=connected`)
    res.cookies.set('rrs_google_oauth_state', '', { path: '/', maxAge: 0 })
    res.cookies.set('rrs_google_oauth_return_to', '', { path: '/', maxAge: 0 })
    return res
  } catch (error) {
    console.error(error)
    const separator = safeReturnTo.includes('?') ? '&' : '?'
    return NextResponse.redirect(`${origin}${safeReturnTo}${separator}google=failed`)
  }
}
