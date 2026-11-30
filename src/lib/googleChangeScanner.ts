import { pool, query } from '@/lib/db'
import { createVenueMagicToken } from '@/lib/auth'
import { getCanonicalPublicAppUrl } from '@/lib/appUrl'
import { sendGoogleChangeReviewEmail, type VenueEmailBrand } from '@/lib/email'
import {
  calendarWindowRfc3339,
  fetchAllGoogleEvents,
  type GoogleCalendarWindow,
  type GoogleEventItem,
  isGoogleApiError,
} from '@/lib/googleCalendar'
import { detectGoogleEventChange, googleEventSnapshot, type GoogleChangeType, type LocalGoogleEvent } from '@/lib/googleChanges'
import { ensureGoogleEventChangesSchema } from '@/lib/googleChangeReviews'

const GOOGLE_CHANGE_RUN_LOCK_KEY = 882410613

export type GoogleChangeCheckSummary = {
  scanned: number
  pages: number
  linked: number
  pending_changes: number
  new_changes: number
  cancelled: number
  time_changed: number
  title_changed: number
  details_changed: number
  unchanged: number
}

export type QueuedGoogleChange = {
  id: number
  eventId: number
  eventName: string
  eventDate: string | null
  changeType: GoogleChangeType
  summary: string
}

export type GoogleChangeCheckResult = {
  ok: true
  venueId: number
  calendarId: string
  calendarSummary: string | null
  window: GoogleCalendarWindow
  month: string | null
  timeMin: string
  timeMax: string
  summary: GoogleChangeCheckSummary
  newChanges: QueuedGoogleChange[]
}

export type AutomatedGoogleChangeCheckResult = {
  ok: true
  checked: number
  venues: number
  windows: number
  scanned: number
  linked: number
  pending_changes: number
  new_changes: number
  alerts_sent: number
  failed: number
  skipped?: boolean
  reason?: string
}

export async function recordGoogleChangeCheckStatus({
  venueId,
  status,
  message,
}: {
  venueId: number
  status: 'ok' | 'failed'
  message: string
}) {
  await ensureGoogleEventChangesSchema()
  await query(
    `UPDATE google_calendar_connections
        SET last_change_checked_at=NOW(),
            last_change_check_status=$2,
            last_change_check_message=$3,
            updated_at=NOW()
      WHERE venue_id=$1`,
    [venueId, status, message.slice(0, 500)]
  )
}

function assertValidGoogleWindow(timeMin: string, timeMax: string) {
  if (Number.isNaN(Date.parse(timeMin)) || Number.isNaN(Date.parse(timeMax))) {
    throw new Error('Google Calendar sync window is invalid')
  }
  if (new Date(timeMin).getTime() >= new Date(timeMax).getTime()) {
    throw new Error('Google Calendar sync window has an invalid date range')
  }
}

export function googleSyncErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : ''
  const lower = message.toLowerCase()

  if (lower.includes('invalid_grant') || lower.includes('invalid_client') || lower.includes('unauthorized_client')) {
    return 'Google Calendar connection expired. Disconnect and reconnect Google Calendar, then check changes again.'
  }

  if (lower.includes('not found')) {
    return 'Selected Google Calendar could not be found. Choose your venue calendar again, then check changes.'
  }

  if (lower.includes('insufficient') || lower.includes('forbidden') || lower.includes('permission')) {
    return 'Google Calendar permission was blocked. Reconnect Google Calendar and approve read-only access.'
  }

  return message ? `Google Calendar change check failed: ${message}` : 'Google Calendar change check failed.'
}

async function upsertGoogleSnapshot({
  venueId,
  calendarId,
  item,
  localEventId,
}: {
  venueId: number
  calendarId: string
  item: GoogleEventItem
  localEventId: number | null
}) {
  const snapshot = googleEventSnapshot(item)
  const [imported] = await query<{ id: number }>(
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
      rrs_event_id=COALESCE(google_imported_events.rrs_event_id, EXCLUDED.rrs_event_id),
      raw_json=EXCLUDED.raw_json,
      updated_at=NOW()
    RETURNING id`,
    [
      venueId,
      calendarId,
      item.id,
      snapshot.etag,
      snapshot.title,
      snapshot.description,
      snapshot.location,
      snapshot.status,
      snapshot.start_at,
      snapshot.end_at,
      snapshot.all_day,
      localEventId ? 'imported' : 'pending',
      localEventId,
      JSON.stringify(item),
    ]
  )
  return imported.id
}

function emptySummary(): GoogleChangeCheckSummary {
  return {
    scanned: 0,
    pages: 0,
    linked: 0,
    pending_changes: 0,
    new_changes: 0,
    cancelled: 0,
    time_changed: 0,
    title_changed: 0,
    details_changed: 0,
    unchanged: 0,
  }
}

export async function runGoogleChangeCheckForVenue({
  venueId,
  window = 'current_month',
  month = null,
}: {
  venueId: number
  window?: GoogleCalendarWindow
  month?: string | null
}): Promise<GoogleChangeCheckResult> {
  const [connection] = await query<{ selected_calendar_id: string | null; selected_calendar_summary: string | null }>(
    'SELECT selected_calendar_id, selected_calendar_summary FROM google_calendar_connections WHERE venue_id=$1',
    [venueId]
  )
  const calendarId = connection?.selected_calendar_id || null
  if (!calendarId) throw new Error('Choose a Google Calendar first.')

  await ensureGoogleEventChangesSchema()
  const { start: timeMin, end: timeMax, timeZone } = calendarWindowRfc3339(window, month)
  assertValidGoogleWindow(timeMin, timeMax)

  const { items, pages } = await fetchAllGoogleEvents(venueId, {
    calendarId,
    timeMin,
    timeMax,
    timeZone,
    showDeleted: true,
  })

  const summary = emptySummary()
  summary.scanned = items.length
  summary.pages = pages
  const newChanges: QueuedGoogleChange[] = []

  for (const item of items) {
    if (!item.id) continue
    const [localEvent] = await query<LocalGoogleEvent>(
      `SELECT id, name, date::text AS date, time::text AS time, notes, google_event_etag
       FROM events
       WHERE venue_id=$1 AND google_calendar_id=$2 AND google_event_id=$3`,
      [venueId, calendarId, item.id]
    )
    const importedId = await upsertGoogleSnapshot({
      venueId,
      calendarId,
      item,
      localEventId: localEvent?.id || null,
    })

    if (!localEvent) continue
    summary.linked += 1
    const detection = detectGoogleEventChange(localEvent, item)
    if (!detection) {
      summary.unchanged += 1
      await query(
        `UPDATE google_event_changes
            SET status='resolved',
                resolution='google_matches_local',
                resolved_at=NOW(),
                updated_at=NOW()
          WHERE venue_id=$1
            AND google_calendar_id=$2
            AND google_event_id=$3
            AND status='pending'`,
        [venueId, calendarId, item.id]
      )
      continue
    }

    summary.pending_changes += 1
    summary[detection.changeType] += 1
    const [change] = await query<{ id: number; inserted: boolean }>(
      `INSERT INTO google_event_changes (
        venue_id, event_id, google_imported_event_id, google_calendar_id, google_event_id,
        change_type, summary, status, local_snapshot, google_snapshot, diffs, updated_at
      )
      VALUES ($1,$2,$3,$4,$5,$6,$7,'pending',$8::jsonb,$9::jsonb,$10::jsonb,NOW())
      ON CONFLICT (venue_id, google_calendar_id, google_event_id, change_type)
        WHERE status='pending'
      DO UPDATE SET
        event_id=EXCLUDED.event_id,
        google_imported_event_id=EXCLUDED.google_imported_event_id,
        summary=EXCLUDED.summary,
        local_snapshot=EXCLUDED.local_snapshot,
        google_snapshot=EXCLUDED.google_snapshot,
        diffs=EXCLUDED.diffs,
        updated_at=NOW()
      RETURNING id, (xmax = 0) AS inserted`,
      [
        venueId,
        localEvent.id,
        importedId,
        calendarId,
        item.id,
        detection.changeType,
        detection.summary,
        JSON.stringify(detection.localSnapshot),
        JSON.stringify(detection.googleSnapshot),
        JSON.stringify(detection.diffs),
      ]
    )

    if (change?.inserted) {
      summary.new_changes += 1
      newChanges.push({
        id: change.id,
        eventId: localEvent.id,
        eventName: localEvent.name,
        eventDate: detection.googleSnapshot.event_date || localEvent.date?.slice(0, 10) || null,
        changeType: detection.changeType,
        summary: detection.summary,
      })
    }
  }

  await recordGoogleChangeCheckStatus({
    venueId,
    status: 'ok',
    message: `${summary.new_changes} new, ${summary.pending_changes} pending, ${summary.linked} linked events checked`,
  })

  return {
    ok: true,
    venueId,
    calendarId,
    calendarSummary: connection?.selected_calendar_summary || null,
    window,
    month,
    timeMin,
    timeMax,
    summary,
    newChanges,
  }
}

// How many months ahead the automatic sync keeps populated (current + next N-1).
// Opening a month within this horizon finds it already scanned and queued for review.
const SYNC_HORIZON_MONTHS = Number(process.env.GOOGLE_SYNC_HORIZON_MONTHS) || 4

function rollingHorizonMonths() {
  const now = new Date()
  return Array.from({ length: SYNC_HORIZON_MONTHS }, (_, offset) => {
    const date = new Date(now.getFullYear(), now.getMonth() + offset, 1)
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
  })
}

function sleep(ms: number) {
  return new Promise<void>(resolve => setTimeout(resolve, ms))
}

function venueBrand(row: { name: string; logo_url: string | null; accent_color: string | null; email_footer: string | null }): VenueEmailBrand {
  return {
    name: row.name,
    logoUrl: row.logo_url,
    accentColor: row.accent_color,
    emailFooter: row.email_footer,
  }
}

async function alertManagers({
  venue,
  changes,
  months,
}: {
  venue: {
    id: number
    name: string
    slug: string
    contact_email: string | null
    logo_url: string | null
    accent_color: string | null
    email_footer: string | null
  }
  changes: QueuedGoogleChange[]
  months: string[]
}) {
  const configuredManagerEmail = process.env.MANAGER_NOTIFICATION_EMAIL?.trim()
  const savedContact = venue.contact_email && !venue.contact_email.includes('example.com') ? venue.contact_email : ''
  const to = configuredManagerEmail || savedContact
  if (!to) return false

  const token = createVenueMagicToken(venue.id, venue.slug)
  const next = `/events?month=${encodeURIComponent(months[0] || rollingHorizonMonths()[0])}`
  const reviewUrl = `${getCanonicalPublicAppUrl()}/manager/magic?token=${encodeURIComponent(token)}&next=${encodeURIComponent(next)}`
  return await sendGoogleChangeReviewEmail({
    to,
    venueBrand: venueBrand(venue),
    changes,
    reviewUrl,
    months,
  })
}

async function withGoogleChangeRunLock<T>(work: () => Promise<T>): Promise<T | null> {
  const client = await pool.connect()
  let locked = false

  try {
    const result = await client.query<{ locked: boolean }>(
      'SELECT pg_try_advisory_lock($1) AS locked',
      [GOOGLE_CHANGE_RUN_LOCK_KEY]
    )
    locked = Boolean(result.rows[0]?.locked)
    if (!locked) return null

    return await work()
  } finally {
    if (locked) {
      try {
        await client.query('SELECT pg_advisory_unlock($1)', [GOOGLE_CHANGE_RUN_LOCK_KEY])
      } catch (error) {
        console.error('[google-calendar-auto-check] failed to release advisory lock', error)
      }
    }
    client.release()
  }
}

export async function runAutomatedGoogleChangeChecks({
  notifyManagers = true,
}: {
  notifyManagers?: boolean
} = {}): Promise<AutomatedGoogleChangeCheckResult> {
  const lockedResult = await withGoogleChangeRunLock(async () => {
    const result: AutomatedGoogleChangeCheckResult = {
      ok: true,
      checked: 0,
      venues: 0,
      windows: 0,
      scanned: 0,
      linked: 0,
      pending_changes: 0,
      new_changes: 0,
      alerts_sent: 0,
      failed: 0,
    }
    const months = rollingHorizonMonths()
    const venues = await query<{
      id: number
      name: string
      slug: string
      contact_email: string | null
      logo_url: string | null
      accent_color: string | null
      email_footer: string | null
    }>(
      `SELECT DISTINCT v.id, v.name, v.slug, v.contact_email, v.logo_url, v.accent_color, v.email_footer
       FROM venues v
       JOIN google_calendar_connections gcc ON gcc.venue_id=v.id
       WHERE v.status='active'
         AND gcc.selected_calendar_id IS NOT NULL
       ORDER BY v.id ASC`
    )

    result.venues = venues.length
    let venueIndex = 0
    for (const venue of venues) {
      // Stagger venues so a fleet of connections doesn't hit Google in one burst.
      if (venueIndex > 0) await sleep(400 + Math.floor(Math.random() * 600))
      venueIndex += 1
      const venueNewChanges: QueuedGoogleChange[] = []
      for (const month of months) {
        result.checked += 1
        result.windows += 1
        try {
          const check = await runGoogleChangeCheckForVenue({
            venueId: venue.id,
            window: 'current_month',
            month,
          })
          result.scanned += check.summary.scanned
          result.linked += check.summary.linked
          result.pending_changes += check.summary.pending_changes
          result.new_changes += check.summary.new_changes
          venueNewChanges.push(...check.newChanges)
        } catch (error) {
          result.failed += 1
          try {
            await recordGoogleChangeCheckStatus({
              venueId: venue.id,
              status: 'failed',
              message: googleSyncErrorMessage(error),
            })
          } catch (statusError) {
            console.error('[google-calendar-auto-check:status-update-failed]', {
              venueId: venue.id,
              error: statusError instanceof Error ? statusError.message : statusError,
            })
          }
          console.error('[google-calendar-auto-check:venue-failed]', {
            venueId: venue.id,
            month,
            error: error instanceof Error ? error.message : error,
            google: isGoogleApiError(error) ? {
              httpStatus: error.httpStatus,
              googleStatus: error.googleStatus,
              reason: error.reason,
              requestPath: error.requestPath,
            } : undefined,
          })
        }
      }

      if (notifyManagers && venueNewChanges.length) {
        try {
          const sent = await alertManagers({ venue, changes: venueNewChanges, months })
          if (sent) result.alerts_sent += 1
        } catch (error) {
          result.failed += 1
          console.error('[google-calendar-auto-check:manager-alert-failed]', {
            venueId: venue.id,
            error: error instanceof Error ? error.message : error,
          })
        }
      }
    }
    return result
  })

  return lockedResult || {
    ok: true,
    checked: 0,
    venues: 0,
    windows: 0,
    scanned: 0,
    linked: 0,
    pending_changes: 0,
    new_changes: 0,
    alerts_sent: 0,
    failed: 0,
    skipped: true,
    reason: 'already_running',
  }
}
