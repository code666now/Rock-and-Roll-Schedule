import { describe, expect, it, vi } from 'vitest'

vi.mock('./db', () => ({
  query: vi.fn(),
}))

import {
  calendarWindowRfc3339,
  classifyGoogleEvent,
  googleDateToEventDate,
  googleDateToEventTime,
} from './googleCalendar'

describe('calendarWindowRfc3339', () => {
  it('returns a full month window with venue-local RFC3339 offsets', () => {
    expect(calendarWindowRfc3339('current_month', '2026-07')).toEqual({
      start: '2026-07-01T00:00:00-07:00',
      end: '2026-08-01T00:00:00-07:00',
      timeZone: 'America/Los_Angeles',
    })
  })

  it('handles winter daylight saving offset changes', () => {
    expect(calendarWindowRfc3339('current_month', '2026-12')).toEqual({
      start: '2026-12-01T00:00:00-08:00',
      end: '2027-01-01T00:00:00-08:00',
      timeZone: 'America/Los_Angeles',
    })
  })
})

describe('classifyGoogleEvent', () => {
  it('prioritizes already-imported metadata', () => {
    expect(classifyGoogleEvent({ title: 'Canceled show', import_status: 'imported' })).toBe('already_imported')
    expect(classifyGoogleEvent({ title: 'Band night', rrs_event_id: 123 })).toBe('already_imported')
  })

  it('classifies common non-event and review cases', () => {
    expect(classifyGoogleEvent({ title: 'Canceled: Album Release' })).toBe('canceled')
    expect(classifyGoogleEvent({ title: 'TBA hold' })).toBe('hold_tba')
    expect(classifyGoogleEvent({ title: 'Dentist reminder' })).toBe('personal_task')
    expect(classifyGoogleEvent({ title: 'The Loud Ones with DJ Night' })).toBe('likely_venue_event')
  })

  it('uses the shared personal keyword list', () => {
    expect(classifyGoogleEvent({ title: 'Vacation' })).toBe('personal_task')
    expect(classifyGoogleEvent({ title: 'Doctor appointment' })).toBe('personal_task')
  })

  it('treats a bare all-day block with no location as personal', () => {
    expect(classifyGoogleEvent({ title: 'Busy', all_day: true })).toBe('personal_task')
    expect(classifyGoogleEvent({ title: 'Office', all_day: true, location: '' })).toBe('personal_task')
  })

  it('does not downgrade a real all-day show with a band bill or a room', () => {
    expect(classifyGoogleEvent({ title: 'The Loud Ones with DJ Night', all_day: true })).toBe('likely_venue_event')
    expect(classifyGoogleEvent({ title: 'Festival', all_day: true, location: 'Main Room' })).toBe('likely_venue_event')
  })

  it('keeps timed generic titles in review, not hidden', () => {
    expect(classifyGoogleEvent({ title: 'Busy', all_day: false })).toBe('personal_task')
    expect(classifyGoogleEvent({ title: 'Showcase', all_day: false })).toBe('likely_venue_event')
  })
})

describe('Google date conversion', () => {
  it('keeps all-day date values as dates without times', () => {
    expect(googleDateToEventDate('2026-07-04')).toBe('2026-07-04')
    expect(googleDateToEventTime('2026-07-04', true)).toBeNull()
  })

  it('extracts local date and time from RFC3339 datetimes', () => {
    expect(googleDateToEventDate('2026-07-04T20:30:00-07:00')).toBe('2026-07-04')
    expect(googleDateToEventTime('2026-07-04T20:30:00-07:00', false)).toBe('20:30')
  })
})
