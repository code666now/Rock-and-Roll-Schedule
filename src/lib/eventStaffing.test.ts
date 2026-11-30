import { describe, expect, it, vi } from 'vitest'

vi.mock('./db', () => ({
  query: vi.fn(),
}))

import { EVENT_STAFFING_ROLES, normalizeStaffingRoles } from './eventStaffing'

describe('normalizeStaffingRoles', () => {
  it('keeps only supported staffing role values', () => {
    expect(normalizeStaffingRoles(['sound_engineer', 'manager', 'security', 42])).toEqual([
      'sound_engineer',
      'security',
    ])
  })

  it('returns the fallback for non-array values', () => {
    expect(normalizeStaffingRoles(null, ['door_staff'])).toEqual(['door_staff'])
    expect(normalizeStaffingRoles('sound_engineer', ['bar_staff'])).toEqual(['bar_staff'])
  })

  it('has stable role values used by scheduling flows', () => {
    expect(EVENT_STAFFING_ROLES.map(role => role.value)).toEqual([
      'sound_engineer',
      'bar_staff',
      'door_staff',
      'security',
    ])
  })
})
