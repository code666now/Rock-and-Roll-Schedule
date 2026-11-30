export const PERSONAL_EVENT_KEYWORDS = [
  'appointment',
  'busy',
  'call',
  'car payment',
  'daycare',
  'dentist',
  'doctor',
  'flight',
  'hold',
  'meeting',
  'newsletter',
  'personal',
  'receipts',
  'reminder',
  'travel',
  'vacation',
  'workout',
] as const

export const PERSONAL_GOOGLE_CLASSIFICATIONS = ['personal_task', 'hold_tba', 'canceled'] as const

export type VisibilityEvent = {
  name?: string | null
  hidden_from_staffing?: boolean | null
  google_sync_status?: string | null
  google_event_id?: string | null
  source?: string | null
}

export function isLikelyPersonalTitle(name: string | null | undefined) {
  const normalized = String(name || '').toLowerCase()
  if (!normalized) return false
  return PERSONAL_EVENT_KEYWORDS.some(keyword => normalized.includes(keyword))
}

export function isPersonalGoogleClassification(classification: string | null | undefined) {
  return Boolean(classification && (PERSONAL_GOOGLE_CLASSIFICATIONS as readonly string[]).includes(classification))
}

export function isGoogleCancelled(ev: VisibilityEvent) {
  return ev.google_sync_status === 'google_cancelled'
}

export function isHiddenFromStaffing(ev: VisibilityEvent) {
  return Boolean(ev.hidden_from_staffing)
}

/** A Google-sourced event whose title reads like a personal calendar entry. */
export function isLikelyPersonalCalendarEvent(ev: VisibilityEvent, classification?: string | null) {
  if (!ev.google_event_id && ev.source !== 'google_calendar') return false
  if (isPersonalGoogleClassification(classification)) return true
  return isLikelyPersonalTitle(ev.name)
}

/** The single rule for whether an event belongs on any staffing-facing surface. */
export function isStaffableEvent(ev: VisibilityEvent) {
  return !isHiddenFromStaffing(ev) && !isGoogleCancelled(ev)
}

/** SQL fragment mirroring isStaffableEvent for server-side queries. */
export function staffableEventSql(alias = 'e') {
  return `COALESCE(${alias}.hidden_from_staffing, false) = false
        AND COALESCE(${alias}.google_sync_status, 'current') <> 'google_cancelled'`
}
