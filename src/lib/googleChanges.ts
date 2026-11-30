import {
  googleDateToEventDate,
  googleDateToEventTime,
  type GoogleEventItem,
} from './googleCalendar'

export type LocalGoogleEvent = {
  id: number
  name: string
  date: string
  time: string | null
  notes: string | null
  google_event_etag?: string | null
}

export type GoogleChangeType = 'cancelled' | 'time_changed' | 'title_changed' | 'details_changed'

export type GoogleChangeDiff = {
  field: 'status' | 'name' | 'date' | 'time' | 'notes'
  previous: string | null
  next: string | null
}

export type GoogleChangeDetection = {
  changeType: GoogleChangeType
  summary: string
  diffs: GoogleChangeDiff[]
  googleSnapshot: GoogleEventSnapshot
  localSnapshot: LocalEventSnapshot
}

export type GoogleEventSnapshot = {
  id: string
  etag: string | null
  status: string | null
  title: string
  description: string | null
  location: string | null
  start_at: string | null
  end_at: string | null
  all_day: boolean
  event_date: string | null
  event_time: string | null
}

export type LocalEventSnapshot = {
  id: number
  name: string
  date: string
  time: string | null
  notes: string | null
  google_event_etag: string | null
}

function clean(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function dateOnly(value: string) {
  return value.slice(0, 10)
}

function timeOnly(value: string | null | undefined) {
  if (!value) return null
  return value.slice(0, 5)
}

function startValue(event: GoogleEventItem) {
  return event.start?.dateTime || event.start?.date || null
}

function endValue(event: GoogleEventItem) {
  return event.end?.dateTime || event.end?.date || null
}

export function googleEventSnapshot(event: GoogleEventItem): GoogleEventSnapshot {
  const allDay = Boolean(event.start?.date && !event.start?.dateTime)
  const start = startValue(event)
  return {
    id: event.id,
    etag: event.etag || null,
    status: event.status || null,
    title: clean(event.summary) || '(No title)',
    description: clean(event.description),
    location: clean(event.location),
    start_at: start,
    end_at: endValue(event),
    all_day: allDay,
    event_date: googleDateToEventDate(start),
    event_time: googleDateToEventTime(start, allDay),
  }
}

export function localEventSnapshot(event: LocalGoogleEvent): LocalEventSnapshot {
  return {
    id: event.id,
    name: event.name,
    date: dateOnly(event.date),
    time: timeOnly(event.time),
    notes: clean(event.notes),
    google_event_etag: event.google_event_etag || null,
  }
}

function firstChangeType(diffs: GoogleChangeDiff[]): GoogleChangeType {
  if (diffs.some(diff => diff.field === 'status' && diff.next === 'cancelled')) return 'cancelled'
  if (diffs.some(diff => diff.field === 'date' || diff.field === 'time')) return 'time_changed'
  if (diffs.some(diff => diff.field === 'name')) return 'title_changed'
  return 'details_changed'
}

function describeDiff(diff: GoogleChangeDiff) {
  const previous = diff.previous || 'blank'
  const next = diff.next || 'blank'
  switch (diff.field) {
    case 'status':
      return `Google status changed to ${next}`
    case 'name':
      return `Title changed from "${previous}" to "${next}"`
    case 'date':
      return `Date changed from ${previous} to ${next}`
    case 'time':
      return `Time changed from ${previous} to ${next}`
    case 'notes':
      return 'Google description changed'
    default:
      return 'Google event changed'
  }
}

export function detectGoogleEventChange(
  localEvent: LocalGoogleEvent,
  googleEvent: GoogleEventItem
): GoogleChangeDetection | null {
  const google = googleEventSnapshot(googleEvent)
  const local = localEventSnapshot(localEvent)
  const diffs: GoogleChangeDiff[] = []

  if (google.status === 'cancelled') {
    diffs.push({ field: 'status', previous: 'active', next: 'cancelled' })
  }

  if (google.event_date && google.event_date !== local.date) {
    diffs.push({ field: 'date', previous: local.date, next: google.event_date })
  }

  if (timeOnly(google.event_time) !== local.time) {
    diffs.push({ field: 'time', previous: local.time, next: timeOnly(google.event_time) })
  }

  if (google.title !== local.name) {
    diffs.push({ field: 'name', previous: local.name, next: google.title })
  }

  if (google.description !== local.notes) {
    diffs.push({ field: 'notes', previous: local.notes, next: google.description })
  }

  if (!diffs.length) return null

  const changeType = firstChangeType(diffs)
  return {
    changeType,
    summary: diffs.map(describeDiff).join('; '),
    diffs,
    googleSnapshot: google,
    localSnapshot: local,
  }
}

export function staffGoogleChangeMessage(change: GoogleChangeDetection) {
  const eventName = change.localSnapshot.name
  if (change.changeType === 'cancelled') {
    return `${eventName} has been marked cancelled on the venue Google Calendar. Management has reviewed this change.`
  }
  return `Google Calendar changed this shift: ${change.summary}. Management has reviewed this update.`
}
