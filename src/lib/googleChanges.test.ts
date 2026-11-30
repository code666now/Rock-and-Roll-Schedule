import { describe, expect, it } from 'vitest'
import { detectGoogleEventChange } from './googleChanges'

const localEvent = {
  id: 1,
  name: 'June Show',
  date: '2026-06-19',
  time: '17:00',
  notes: 'Original notes',
  google_event_etag: '"old"',
}

describe('detectGoogleEventChange', () => {
  it('detects cancelled Google events', () => {
    const change = detectGoogleEventChange(localEvent, {
      id: 'google-1',
      status: 'cancelled',
      summary: 'June Show',
      description: 'Original notes',
      start: { dateTime: '2026-06-19T17:00:00-07:00' },
    })

    expect(change?.changeType).toBe('cancelled')
    expect(change?.diffs).toContainEqual({ field: 'status', previous: 'active', next: 'cancelled' })
  })

  it('detects time changes before title or detail changes', () => {
    const change = detectGoogleEventChange(localEvent, {
      id: 'google-1',
      status: 'confirmed',
      summary: 'June Show Updated',
      description: 'Original notes',
      start: { dateTime: '2026-06-19T19:00:00-07:00' },
    })

    expect(change?.changeType).toBe('time_changed')
    expect(change?.diffs).toContainEqual({ field: 'time', previous: '17:00', next: '19:00' })
    expect(change?.diffs).toContainEqual({ field: 'name', previous: 'June Show', next: 'June Show Updated' })
  })

  it('returns null when Google and local event fields match', () => {
    const change = detectGoogleEventChange(localEvent, {
      id: 'google-1',
      status: 'confirmed',
      summary: 'June Show',
      description: 'Original notes',
      start: { dateTime: '2026-06-19T17:00:00-07:00' },
    })

    expect(change).toBeNull()
  })
})
