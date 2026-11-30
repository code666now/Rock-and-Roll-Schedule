import { describe, expect, it } from 'vitest'
import {
  isGoogleCancelled,
  isHiddenFromStaffing,
  isLikelyPersonalCalendarEvent,
  isLikelyPersonalTitle,
  isStaffableEvent,
  staffableEventSql,
} from './eventVisibility'

describe('isStaffableEvent', () => {
  it('accepts a normal event', () => {
    expect(isStaffableEvent({ name: 'Punk Night' })).toBe(true)
  })

  it('rejects hidden events', () => {
    expect(isStaffableEvent({ name: 'Punk Night', hidden_from_staffing: true })).toBe(false)
  })

  it('rejects Google-cancelled events', () => {
    expect(isStaffableEvent({ name: 'Punk Night', google_sync_status: 'google_cancelled' })).toBe(false)
  })

  it('accepts events with other sync statuses', () => {
    expect(isStaffableEvent({ name: 'Punk Night', google_sync_status: 'current' })).toBe(true)
    expect(isStaffableEvent({ name: 'Punk Night', google_sync_status: null })).toBe(true)
  })
})

describe('isLikelyPersonalTitle', () => {
  it('flags personal keywords', () => {
    expect(isLikelyPersonalTitle('Dentist 2pm')).toBe(true)
    expect(isLikelyPersonalTitle('HOLD - maybe band')).toBe(true)
    expect(isLikelyPersonalTitle('Flight to LA')).toBe(true)
  })

  it('passes real show titles', () => {
    expect(isLikelyPersonalTitle('The Mission Delta Trio')).toBe(false)
    expect(isLikelyPersonalTitle('')).toBe(false)
    expect(isLikelyPersonalTitle(null)).toBe(false)
  })
})

describe('isLikelyPersonalCalendarEvent', () => {
  it('never flags manually created events', () => {
    expect(isLikelyPersonalCalendarEvent({ name: 'Dentist 2pm' })).toBe(false)
  })

  it('flags google events with personal titles', () => {
    expect(isLikelyPersonalCalendarEvent({ name: 'Dentist 2pm', google_event_id: 'abc' })).toBe(true)
    expect(isLikelyPersonalCalendarEvent({ name: 'Dentist 2pm', source: 'google_calendar' })).toBe(true)
  })

  it('flags personal review classifications regardless of title', () => {
    expect(isLikelyPersonalCalendarEvent({ name: 'Great Band', google_event_id: 'abc' }, 'personal_task')).toBe(true)
    expect(isLikelyPersonalCalendarEvent({ name: 'Great Band', google_event_id: 'abc' }, 'hold_tba')).toBe(true)
    expect(isLikelyPersonalCalendarEvent({ name: 'Great Band', google_event_id: 'abc' }, 'confirmed_show')).toBe(false)
  })
})

describe('helpers', () => {
  it('isHiddenFromStaffing and isGoogleCancelled read flags', () => {
    expect(isHiddenFromStaffing({ hidden_from_staffing: true })).toBe(true)
    expect(isHiddenFromStaffing({})).toBe(false)
    expect(isGoogleCancelled({ google_sync_status: 'google_cancelled' })).toBe(true)
    expect(isGoogleCancelled({})).toBe(false)
  })

  it('staffableEventSql uses the given alias', () => {
    expect(staffableEventSql('ev')).toContain('ev.hidden_from_staffing')
    expect(staffableEventSql()).toContain('e.google_sync_status')
  })
})
