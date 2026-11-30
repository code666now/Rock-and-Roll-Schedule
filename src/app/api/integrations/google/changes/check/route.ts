import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import { type GoogleCalendarWindow, isGoogleApiError } from '@/lib/googleCalendar'
import { googleSyncErrorMessage, recordGoogleChangeCheckStatus, runGoogleChangeCheckForVenue } from '@/lib/googleChangeScanner'

export async function POST(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  let context: Record<string, unknown> = {}
  try {
    const body = await req.json().catch(() => ({})) as { window?: GoogleCalendarWindow; month?: string }
    const selectedWindow: GoogleCalendarWindow =
      body.window === 'next_month' || body.window === 'two_months' ? body.window : 'current_month'
    const selectedMonth = typeof body.month === 'string' && /^\d{4}-\d{2}$/.test(body.month)
      ? body.month
      : null
    context = { window: selectedWindow, month: selectedMonth }

    const result = await runGoogleChangeCheckForVenue({
      venueId: session.venueId,
      window: selectedWindow,
      month: selectedMonth,
    })

    return NextResponse.json({ ok: true, summary: result.summary })
  } catch (error) {
    try {
      await recordGoogleChangeCheckStatus({
        venueId: session.venueId,
        status: 'failed',
        message: googleSyncErrorMessage(error),
      })
    } catch (statusError) {
      console.error('[google-calendar-change-check:status-update-failed]', {
        venueId: session.venueId,
        error: statusError instanceof Error ? statusError.message : statusError,
      })
    }
    console.error('[google-calendar-change-check]', {
      venueId: session.venueId,
      ...context,
      error: error instanceof Error ? error.message : error,
      google: isGoogleApiError(error) ? {
        httpStatus: error.httpStatus,
        googleStatus: error.googleStatus,
        reason: error.reason,
        requestPath: error.requestPath,
      } : undefined,
    })
    return NextResponse.json({ error: googleSyncErrorMessage(error) }, { status: 400 })
  }
}
