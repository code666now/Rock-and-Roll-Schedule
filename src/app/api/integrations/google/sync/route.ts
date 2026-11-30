import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { query } from '@/lib/db'
import { getSession } from '@/lib/auth'
import {
  calendarWindowRfc3339,
  classifyGoogleEvent,
  fetchAllGoogleEvents,
  googleDateToEventDate,
  googleDateToEventTime,
  GoogleCalendarWindow,
  GoogleEventItem,
  isGoogleApiError,
} from '@/lib/googleCalendar'
import { ensureEventStaffingRolesColumn } from '@/lib/eventStaffing'
import { Event } from '@/lib/types'
import { applyStandingAssignmentsForEvent, ensureStandingAssignmentsSchema } from '@/lib/standingAssignments'

function startValue(event: GoogleEventItem) {
  return event.start?.dateTime || event.start?.date || null
}

function endValue(event: GoogleEventItem) {
  return event.end?.dateTime || event.end?.date || null
}

function clean(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function briefToken() {
  return crypto.randomBytes(24).toString('base64url')
}

function assertValidGoogleWindow(timeMin: string, timeMax: string) {
  if (Number.isNaN(Date.parse(timeMin)) || Number.isNaN(Date.parse(timeMax))) {
    throw new Error('Google Calendar sync window is invalid')
  }
  if (new Date(timeMin).getTime() >= new Date(timeMax).getTime()) {
    throw new Error('Google Calendar sync window has an invalid date range')
  }
}

function googleSyncErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : ''
  const lower = message.toLowerCase()

  if (lower.includes('invalid_grant') || lower.includes('invalid_client') || lower.includes('unauthorized_client')) {
    return 'Google Calendar connection expired. Disconnect and reconnect Google Calendar, then sync again.'
  }

  if (lower.includes('not found')) {
    return 'Selected Google Calendar could not be found. Choose your venue calendar again, then sync.'
  }

  if (lower.includes('insufficient') || lower.includes('forbidden') || lower.includes('permission')) {
    return 'Google Calendar permission was blocked. Reconnect Google Calendar and approve read-only access.'
  }

  if (lower.includes('api') && (lower.includes('disabled') || lower.includes('not been used') || lower.includes('access not configured'))) {
    return 'Google Calendar API is not enabled for this Google project yet.'
  }

  if (lower.includes('bad request') || lower.includes('invalid')) {
    return 'Google rejected this calendar sync request. Choose your venue calendar again, then sync July.'
  }

  return message ? `Google Calendar sync failed: ${message}` : 'Google Calendar sync failed. Reconnect Google Calendar and try again.'
}

async function createEventFromGoogle({
  venueId,
  calendarId,
  item,
  defaults,
}: {
  venueId: number
  calendarId: string
  item: GoogleEventItem
  defaults: Record<string, string | string[] | null> | undefined
}) {
  const startAt = startValue(item)
  const allDay = Boolean(item.start?.date && !item.start?.dateTime)
  const eventDate = googleDateToEventDate(startAt)
  if (!eventDate) throw new Error('Google event has no importable date')

  const existing = await query<Event>(
    `SELECT * FROM events
     WHERE venue_id=$1 AND google_calendar_id=$2 AND google_event_id=$3`,
    [venueId, calendarId, item.id]
  )
  if (existing[0]) return { event: existing[0], status: 'duplicate' as const }

  const [event] = await query<Event>(
    `INSERT INTO events (
      venue_id, name, date, time, notes,
      venue_address, maps_url, parking_instructions, load_in_notes,
      green_room_notes, venue_contact_name, venue_contact_phone, venue_contact_email, accessibility_notes,
      brief_token, source, google_calendar_id, google_event_id, google_event_etag, staffing_roles
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'google_calendar',$16,$17,$18,$19)
     RETURNING *`,
    [
      venueId,
      item.summary || '(No title)',
      eventDate,
      googleDateToEventTime(startAt, allDay),
      clean(item.description),
      defaults?.venue_address || null,
      defaults?.maps_url || null,
      defaults?.parking_instructions || null,
      defaults?.load_in_notes || null,
      defaults?.green_room_notes || null,
      defaults?.venue_contact_name || null,
      defaults?.venue_contact_phone || null,
      defaults?.venue_contact_email || null,
      defaults?.accessibility_notes || null,
      briefToken(),
      calendarId,
      item.id,
      item.etag || null,
      defaults?.staffing_roles || ['sound_engineer'],
    ]
  )
  const staffingRoles = Array.isArray(defaults?.staffing_roles) ? defaults.staffing_roles as string[] : ['sound_engineer']
  await applyStandingAssignmentsForEvent({
    venueId,
    eventId: event.id,
    eventDate,
    staffingRoles,
  })
  return { event, status: 'imported' as const }
}

export async function POST(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const [connection] = await query<{ selected_calendar_id: string | null; selected_calendar_summary: string | null }>(
    'SELECT selected_calendar_id, selected_calendar_summary FROM google_calendar_connections WHERE venue_id=$1',
    [session.venueId]
  )

  let syncContext: {
    mode?: string
    window?: GoogleCalendarWindow
    month?: string | null
    calendar?: string | null
    calendarId?: string | null
    timeMin?: string
    timeMax?: string
  } = {
    calendar: connection?.selected_calendar_summary || null,
    calendarId: connection?.selected_calendar_id || null,
  }

  try {
    await ensureEventStaffingRolesColumn()
    await ensureStandingAssignmentsSchema()
    const body = await req.json().catch(() => ({})) as { mode?: string; window?: GoogleCalendarWindow; month?: string }
    const mode = body.mode === 'quick' ? 'quick' : 'review'
    const selectedWindow: GoogleCalendarWindow =
      body.window === 'next_month' || body.window === 'two_months' ? body.window : 'current_month'
    const selectedMonth = typeof body.month === 'string' && /^\d{4}-\d{2}$/.test(body.month)
      ? body.month
      : null
    syncContext = {
      mode,
      window: selectedWindow,
      month: selectedMonth,
      calendar: connection?.selected_calendar_summary || null,
      calendarId: connection?.selected_calendar_id || null,
    }

    const calendarId = connection?.selected_calendar_id || null
    if (!calendarId) {
      return NextResponse.json({
        error: 'Choose a Google Calendar first. Sync only runs from the selected venue calendar.',
      }, { status: 400 })
    }

    const { start: timeMin, end: timeMax, timeZone } = calendarWindowRfc3339(selectedWindow, selectedMonth)
    assertValidGoogleWindow(timeMin, timeMax)
    syncContext.timeMin = timeMin
    syncContext.timeMax = timeMax
    const { items, pages } = await fetchAllGoogleEvents(session.venueId, {
      calendarId,
      encodedCalendarId: encodeURIComponent(calendarId),
      timeMin,
      timeMax,
      timeZone,
    })
    const summary = {
      mode,
      scanned: items.length,
      pages,
      queued: 0,
      imported: 0,
      recommended: 0,
      needs_review: 0,
      skipped_duplicates: 0,
      ignored: 0,
      failed: 0,
    }
    const [defaults] = mode === 'quick'
      ? await query<Record<string, string | string[] | null>>(
        `SELECT
          venue_address,
          maps_url,
          parking_instructions,
          default_load_in_notes AS load_in_notes,
          green_room_notes,
          venue_contact_name,
          venue_contact_phone,
          venue_contact_email,
          accessibility_notes,
          default_shift_roles AS staffing_roles
         FROM venues WHERE id=$1`,
        [session.venueId]
      )
      : []

    for (const item of items) {
      if (!item.id) continue
      const allDay = Boolean(item.start?.date && !item.start?.dateTime)
      const existing = await query<{ id: number }>(
        `SELECT id FROM events
         WHERE venue_id=$1 AND google_calendar_id=$2 AND google_event_id=$3`,
        [session.venueId, calendarId, item.id]
      )
      if (mode === 'quick') {
        const classification = classifyGoogleEvent({
          title: item.summary,
          description: item.description,
          google_status: item.status,
          import_status: existing.length ? 'imported' : 'pending',
          rrs_event_id: existing[0]?.id || null,
          all_day: Boolean(item.start?.date && !item.start?.dateTime),
          location: item.location,
        })
        if (classification === 'already_imported') {
          summary.skipped_duplicates += 1
          continue
        }
        if (classification === 'canceled') {
          summary.ignored += 1
          continue
        }
        try {
          const result = await createEventFromGoogle({
            venueId: session.venueId,
            calendarId,
            item,
            defaults,
          })
          if (result.status === 'duplicate') summary.skipped_duplicates += 1
          if (result.status === 'imported') summary.imported += 1
          await query(
            `INSERT INTO google_imported_events (
              venue_id, google_calendar_id, google_event_id, google_event_etag,
              title, description, location, google_status, start_at, end_at, all_day,
              import_status, rrs_event_id, raw_json, updated_at
            )
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'imported',$12,$13,NOW())
            ON CONFLICT (venue_id, google_calendar_id, google_event_id)
            DO UPDATE SET
              google_event_etag=EXCLUDED.google_event_etag,
              title=EXCLUDED.title,
              description=EXCLUDED.description,
              location=EXCLUDED.location,
              google_status=EXCLUDED.google_status,
              start_at=EXCLUDED.start_at,
              end_at=EXCLUDED.end_at,
              all_day=EXCLUDED.all_day,
              import_status='imported',
              rrs_event_id=EXCLUDED.rrs_event_id,
              raw_json=EXCLUDED.raw_json,
              updated_at=NOW()`,
            [
              session.venueId,
              calendarId,
              item.id,
              item.etag || null,
              item.summary || '(No title)',
              item.description || null,
              item.location || null,
              item.status || null,
              startValue(item),
              endValue(item),
              allDay,
              result.event.id,
              JSON.stringify(item),
            ]
          )
        } catch (error) {
          console.error(error)
          summary.failed += 1
        }
        continue
      }

      const classification = classifyGoogleEvent({
        title: item.summary,
        description: item.description,
        google_status: item.status,
        import_status: existing.length ? 'imported' : 'pending',
        rrs_event_id: existing[0]?.id || null,
        all_day: Boolean(item.start?.date && !item.start?.dateTime),
        location: item.location,
      })
      if (classification === 'already_imported') summary.skipped_duplicates += 1
      else if (classification === 'likely_venue_event') summary.recommended += 1
      else summary.needs_review += 1

      await query(
        `INSERT INTO google_imported_events (
          venue_id, google_calendar_id, google_event_id, google_event_etag,
          title, description, location, google_status, start_at, end_at, all_day,
          import_status, rrs_event_id, raw_json, updated_at
        )
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,NOW())
        ON CONFLICT (venue_id, google_calendar_id, google_event_id)
        DO UPDATE SET
          google_event_etag=EXCLUDED.google_event_etag,
          title=EXCLUDED.title,
          description=EXCLUDED.description,
          location=EXCLUDED.location,
          google_status=EXCLUDED.google_status,
          start_at=EXCLUDED.start_at,
          end_at=EXCLUDED.end_at,
          all_day=EXCLUDED.all_day,
          import_status=CASE
            WHEN google_imported_events.import_status='imported' THEN 'imported'
            WHEN google_imported_events.import_status='ignored' THEN 'ignored'
            WHEN EXCLUDED.rrs_event_id IS NOT NULL THEN 'imported'
            ELSE 'pending'
          END,
          rrs_event_id=COALESCE(google_imported_events.rrs_event_id, EXCLUDED.rrs_event_id),
          raw_json=EXCLUDED.raw_json,
          updated_at=NOW()`,
        [
          session.venueId,
          calendarId,
          item.id,
          item.etag || null,
          item.summary || '(No title)',
          item.description || null,
          item.location || null,
          item.status || null,
          startValue(item),
          endValue(item),
          allDay,
          existing.length ? 'imported' : 'pending',
          existing[0]?.id || null,
          JSON.stringify(item),
        ]
      )
      summary.queued += 1
    }

    if (selectedMonth) {
      await query(
        `INSERT INTO google_synced_months (venue_id, google_calendar_id, month_value, synced_at)
         VALUES ($1, $2, $3, NOW())
         ON CONFLICT (venue_id, google_calendar_id, month_value)
         DO UPDATE SET synced_at=NOW()`,
        [session.venueId, calendarId, selectedMonth]
      )
    }

    return NextResponse.json({ ok: true, count: items.length, summary })
  } catch (error) {
    console.error('[google-calendar-sync]', {
      venueId: session.venueId,
      ...syncContext,
      error: error instanceof Error ? error.message : error,
      google: isGoogleApiError(error) ? {
        httpStatus: error.httpStatus,
        googleStatus: error.googleStatus,
        reason: error.reason,
        requestPath: error.requestPath,
      } : undefined,
    })
    return NextResponse.json({
      error: googleSyncErrorMessage(error),
    }, { status: 400 })
  }
}
