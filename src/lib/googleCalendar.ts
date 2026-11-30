import { query } from './db'
import { decryptToken, encryptToken } from './secureTokens'
import { getPublicAppUrl } from './appUrl'
import { PERSONAL_EVENT_KEYWORDS } from './eventVisibility'

export const GOOGLE_CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.readonly'

type ConnectionRow = {
  id: number
  venue_id: number
  google_account_email: string | null
  access_token_encrypted: string
  refresh_token_encrypted: string | null
  token_expires_at: string | Date | null
  selected_calendar_id: string | null
  selected_calendar_summary: string | null
}

type GoogleTokenResponse = {
  access_token?: string
  expires_in?: number
  refresh_token?: string
  scope?: string
  token_type?: string
  id_token?: string
  error?: string
  error_description?: string
}

type GoogleApiErrorResponse = {
  error?: {
    code?: number
    message?: string
    status?: string
    errors?: Array<{
      message?: string
      reason?: string
    }>
  }
}

export class GoogleApiError extends Error {
  httpStatus: number
  googleStatus?: string
  reason?: string
  googleMessage?: string
  requestPath?: string

  constructor({
    message,
    httpStatus,
    googleStatus,
    reason,
    googleMessage,
    requestPath,
  }: {
    message: string
    httpStatus: number
    googleStatus?: string
    reason?: string
    googleMessage?: string
    requestPath?: string
  }) {
    super(message)
    this.name = 'GoogleApiError'
    this.httpStatus = httpStatus
    this.googleStatus = googleStatus
    this.reason = reason
    this.googleMessage = googleMessage
    this.requestPath = requestPath
  }
}

export function isGoogleApiError(error: unknown): error is GoogleApiError {
  return Boolean(
    error &&
    typeof error === 'object' &&
    'httpStatus' in error &&
    'name' in error &&
    (error as { name?: unknown }).name === 'GoogleApiError'
  )
}

export type GoogleCalendarListItem = {
  id: string
  summary: string
  primary?: boolean
  accessRole?: string
}

export type GoogleEventItem = {
  id: string
  etag?: string
  summary?: string
  description?: string
  location?: string
  status?: string
  start?: { date?: string; dateTime?: string; timeZone?: string }
  end?: { date?: string; dateTime?: string; timeZone?: string }
  creator?: { email?: string; self?: boolean }
  organizer?: { email?: string; self?: boolean }
}

export type GoogleEventsResponse = {
  items?: GoogleEventItem[]
  nextPageToken?: string
}

export type GoogleEventsFetchContext = {
  calendarId: string
  encodedCalendarId?: string
  timeMin: string
  timeMax: string
  timeZone: string
  showDeleted?: boolean
}

export function googleOAuthConfigured() {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)
}

export function appOrigin(req?: Request) {
  return getPublicAppUrl(req)
}

export function googleRedirectUri(req?: Request) {
  return `${appOrigin(req)}/api/integrations/google/callback`
}

export async function exchangeCodeForTokens(code: string, req?: Request) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID || '',
      client_secret: process.env.GOOGLE_CLIENT_SECRET || '',
      redirect_uri: googleRedirectUri(req),
      grant_type: 'authorization_code',
    }),
  })
  const data = await res.json() as GoogleTokenResponse
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || 'Google OAuth token exchange failed')
  }
  return data
}

async function refreshAccessToken(connection: ConnectionRow) {
  const refreshToken = decryptToken(connection.refresh_token_encrypted)
  if (!refreshToken) throw new Error('Google Calendar connection needs to be reconnected')
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID || '',
      client_secret: process.env.GOOGLE_CLIENT_SECRET || '',
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  })
  const responseText = await res.text()
  let data: GoogleTokenResponse
  try {
    data = JSON.parse(responseText) as GoogleTokenResponse
  } catch {
    data = {}
  }
  if (!res.ok || !data.access_token) {
    console.error('[google-calendar-token-refresh-error]', {
      venueId: connection.venue_id,
      httpStatus: res.status,
      googleError: data.error,
      googleErrorDescription: data.error_description,
    })
    const details = [data.error, data.error_description, `HTTP ${res.status}`].filter(Boolean).join(' · ')
    throw new Error(details || 'Google token refresh failed')
  }
  const expiresAt = new Date(Date.now() + (data.expires_in || 3600) * 1000)
  await query(
    `UPDATE google_calendar_connections
     SET access_token_encrypted=$1, token_expires_at=$2, updated_at=NOW()
     WHERE id=$3`,
    [encryptToken(data.access_token), expiresAt, connection.id]
  )
  return data.access_token
}

export async function getGoogleConnection(venueId: number) {
  const [connection] = await query<ConnectionRow>(
    'SELECT * FROM google_calendar_connections WHERE venue_id=$1',
    [venueId]
  )
  return connection || null
}

export async function getValidAccessToken(venueId: number) {
  const connection = await getGoogleConnection(venueId)
  if (!connection) throw new Error('Google Calendar is not connected')
  const expires = connection.token_expires_at ? new Date(connection.token_expires_at).getTime() : 0
  if (expires < Date.now() + 60_000) return refreshAccessToken(connection)
  const accessToken = decryptToken(connection.access_token_encrypted)
  if (!accessToken) throw new Error('Google Calendar connection needs to be reconnected')
  return accessToken
}

export async function googleApi<T>(venueId: number, url: string) {
  const accessToken = await getValidAccessToken(venueId)
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  const responseText = await res.text()
  let data: T & GoogleApiErrorResponse
  try {
    data = JSON.parse(responseText) as T & GoogleApiErrorResponse
  } catch {
    data = {} as T & GoogleApiErrorResponse
  }
  if (!res.ok) {
    const requestUrl = new URL(url)
    const reason = data.error?.errors?.[0]?.reason
    const googleMessage = data.error?.message
    const googleStatus = data.error?.status
    const details = [
      googleMessage,
      googleStatus,
      reason,
      data.error?.code ? `Google HTTP ${data.error.code}` : null,
      `HTTP ${res.status}`,
    ].filter(Boolean).join(' · ')
    console.error('[google-calendar-api-error]', {
      venueId,
      requestPath: `${requestUrl.origin}${requestUrl.pathname}`,
      searchParams: Object.fromEntries(requestUrl.searchParams.entries()),
      httpStatus: res.status,
      googleStatus,
      reason,
      googleMessage,
    })
    throw new GoogleApiError({
      message: details || `Google Calendar API request failed (${res.status})`,
      httpStatus: res.status,
      googleStatus,
      reason,
      googleMessage,
      requestPath: `${requestUrl.origin}${requestUrl.pathname}`,
    })
  }
  return data
}

async function fetchGoogleEventsPage({
  venueId,
  fetchContext,
  pageToken,
}: {
  venueId: number
  fetchContext: GoogleEventsFetchContext
  pageToken?: string
}) {
  const encodedCalendarId = fetchContext.encodedCalendarId || encodeURIComponent(fetchContext.calendarId)
  const url = new URL(`https://www.googleapis.com/calendar/v3/calendars/${encodedCalendarId}/events`)
  url.searchParams.set('singleEvents', 'true')
  url.searchParams.set('orderBy', 'startTime')
  url.searchParams.set('timeMin', fetchContext.timeMin)
  url.searchParams.set('timeMax', fetchContext.timeMax)
  url.searchParams.set('timeZone', fetchContext.timeZone)
  url.searchParams.set('maxResults', '250')
  if (fetchContext.showDeleted) url.searchParams.set('showDeleted', 'true')
  if (pageToken) url.searchParams.set('pageToken', pageToken)

  console.info('[google-calendar-sync:events-list]', {
    venueId,
    calendarId: fetchContext.calendarId,
    encodedCalendarId,
    timeMin: fetchContext.timeMin,
    timeMax: fetchContext.timeMax,
    timeZone: fetchContext.timeZone,
    maxResults: 250,
    showDeleted: Boolean(fetchContext.showDeleted),
    hasPageToken: Boolean(pageToken),
  })

  return googleApi<GoogleEventsResponse>(venueId, url.toString())
}

export async function fetchAllGoogleEvents(venueId: number, fetchContext: GoogleEventsFetchContext) {
  const items: GoogleEventItem[] = []
  let nextPageToken: string | undefined
  let pages = 0

  do {
    const data = await fetchGoogleEventsPage({
      venueId,
      fetchContext,
      pageToken: nextPageToken,
    })
    items.push(...(data.items || []))
    nextPageToken = data.nextPageToken
    pages += 1
  } while (nextPageToken)

  return { items, pages }
}

export type GoogleCalendarWindow = 'current_month' | 'next_month' | 'two_months'
export const GOOGLE_CALENDAR_TIME_ZONE = 'America/Los_Angeles'

export function calendarWindow(window: GoogleCalendarWindow = 'current_month', month?: string | null) {
  if (month && /^\d{4}-\d{2}$/.test(month)) {
    const [year, monthIndex] = month.split('-').map(Number)
    const start = new Date(year, monthIndex - 1, 1, 0, 0, 0)
    const end = new Date(year, monthIndex, 0, 23, 59, 59)
    return { start, end }
  }

  const now = new Date()
  const startMonth = window === 'next_month' ? now.getMonth() + 1 : now.getMonth()
  const months = window === 'two_months' ? 2 : 1
  const start = new Date(now.getFullYear(), startMonth, 1, 0, 0, 0)
  const end = new Date(now.getFullYear(), startMonth + months, 0, 23, 59, 59)
  return { start, end }
}

function pad(value: number) {
  return String(value).padStart(2, '0')
}

function offsetForTimeZone(year: number, month: number, day: number, timeZone = GOOGLE_CALENDAR_TIME_ZONE) {
  const date = new Date(Date.UTC(year, month - 1, day, 12, 0, 0))
  const timeZoneName = new Intl.DateTimeFormat('en-US', {
    timeZone,
    timeZoneName: 'shortOffset',
  }).formatToParts(date).find(part => part.type === 'timeZoneName')?.value
  const match = timeZoneName?.match(/^GMT([+-])(\d{1,2})(?::(\d{2}))?$/)
  if (!match) return '-08:00'
  const [, sign, hours, minutes = '00'] = match
  return `${sign}${pad(Number(hours))}:${minutes}`
}

function zonedRfc3339(year: number, month: number, day: number, timeZone = GOOGLE_CALENDAR_TIME_ZONE) {
  return `${year}-${pad(month)}-${pad(day)}T00:00:00${offsetForTimeZone(year, month, day, timeZone)}`
}

export function calendarWindowRfc3339(
  window: GoogleCalendarWindow = 'current_month',
  month?: string | null,
  timeZone = GOOGLE_CALENDAR_TIME_ZONE
) {
  let startYear: number
  let startMonth: number
  let months: number

  if (month && /^\d{4}-\d{2}$/.test(month)) {
    const [year, monthNumber] = month.split('-').map(Number)
    startYear = year
    startMonth = monthNumber
    months = 1
  } else {
    const now = new Date()
    const startMonthIndex = window === 'next_month' ? now.getMonth() + 1 : now.getMonth()
    const startDate = new Date(Date.UTC(now.getFullYear(), startMonthIndex, 1))
    startYear = startDate.getUTCFullYear()
    startMonth = startDate.getUTCMonth() + 1
    months = window === 'two_months' ? 2 : 1
  }

  const endDate = new Date(Date.UTC(startYear, startMonth - 1 + months, 1))
  const endYear = endDate.getUTCFullYear()
  const endMonth = endDate.getUTCMonth() + 1

  return {
    start: zonedRfc3339(startYear, startMonth, 1, timeZone),
    end: zonedRfc3339(endYear, endMonth, 1, timeZone),
    timeZone,
  }
}

export type GoogleImportClassification =
  | 'likely_venue_event'
  | 'personal_task'
  | 'hold_tba'
  | 'canceled'
  | 'already_imported'

const PERSONAL_KEYWORDS = PERSONAL_EVENT_KEYWORDS

const HOLD_KEYWORDS = ['hold', 'tba', 'tbd', 'tentative', 'maybe', 'postponed']
const CANCELED_KEYWORDS = ['canceled', 'cancelled']

function isBareGenericTitle(title: string) {
  const trimmed = title.trim().toLowerCase()
  if (!trimmed || trimmed === '(no title)') return true
  // A real show is billed with an artist/band — usually multiple words.
  // A single short word ("busy", "office", "gym") on an all-day block is personal.
  return trimmed.split(/\s+/).length === 1 && trimmed.length <= 12
}

export function classifyGoogleEvent(input: {
  title?: string | null
  description?: string | null
  google_status?: string | null
  import_status?: string | null
  rrs_event_id?: number | null
  all_day?: boolean
  location?: string | null
}): GoogleImportClassification {
  if (input.import_status === 'imported' || input.rrs_event_id) return 'already_imported'
  const text = `${input.title || ''} ${input.description || ''}`.toLowerCase()
  if (input.google_status === 'cancelled' || CANCELED_KEYWORDS.some(keyword => text.includes(keyword))) return 'canceled'
  if (HOLD_KEYWORDS.some(keyword => text.includes(keyword))) return 'hold_tba'
  if (PERSONAL_KEYWORDS.some(keyword => text.includes(keyword))) return 'personal_task'
  // All-day, no location, and only a bare generic label: venue shows have a
  // time and a room — this pattern is a personal block, not a booking.
  if (input.all_day && !input.location?.trim() && isBareGenericTitle(input.title || '')) return 'personal_task'
  return 'likely_venue_event'
}

export function googleDateToEventDate(value: string | Date | null | undefined) {
  if (!value) return null
  if (typeof value === 'string') {
    const dateOnly = value.match(/^\d{4}-\d{2}-\d{2}$/)
    if (dateOnly) return value
    const dateTime = value.match(/^(\d{4}-\d{2}-\d{2})T/)
    if (dateTime) return dateTime[1]
  }
  return new Date(value).toISOString().slice(0, 10)
}

export function googleDateToEventTime(value: string | Date | null | undefined, allDay: boolean) {
  if (!value || allDay) return null
  if (typeof value === 'string') {
    const dateTime = value.match(/^\d{4}-\d{2}-\d{2}T(\d{2}:\d{2})/)
    if (dateTime) return dateTime[1]
  }
  return new Date(value).toTimeString().slice(0, 5)
}
