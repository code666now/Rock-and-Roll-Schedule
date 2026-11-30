import { describe, expect, it, vi } from 'vitest'

vi.mock('./db', () => ({
  query: vi.fn(),
}))

import {
  calculatePlanningStats,
  isWithinLastDaysOfMonth,
  nextMonthValue,
  shouldUsePlanningMode,
} from './landingRouting'

const settings = {
  planning_mode_window_days: 7,
  planning_mode_min_events: 5,
  planning_mode_low_fill_percent: 20,
  planning_mode_complete_percent: 80,
  planning_complete_month: null,
}

describe('landing routing helpers', () => {
  it('detects the configured final days of the month', () => {
    expect(isWithinLastDaysOfMonth(new Date('2026-06-23T12:00:00'), 7)).toBe(false)
    expect(isWithinLastDaysOfMonth(new Date('2026-06-24T12:00:00'), 7)).toBe(true)
    expect(isWithinLastDaysOfMonth(new Date('2026-06-30T12:00:00'), 7)).toBe(true)
  })

  it('targets the next month for planning', () => {
    expect(nextMonthValue(new Date('2026-06-24T12:00:00'))).toBe('2026-07')
    expect(nextMonthValue(new Date('2026-12-29T12:00:00'))).toBe('2027-01')
  })

  it('calculates fill percent across event staffing roles', () => {
    const stats = calculatePlanningStats([
      { id: 1, staffing_roles: ['bar_staff', 'door_staff'], assigned_roles: ['bar_staff'] },
      { id: 2, staffing_roles: null, assigned_roles: [] },
    ], ['sound_engineer', 'security'])

    expect(stats).toEqual({
      eventCount: 2,
      totalRoles: 4,
      filledRoles: 1,
      filledPercent: 25,
    })
  })

  it('uses planning mode only when all trigger conditions are met', () => {
    const today = new Date('2026-06-24T12:00:00')
    expect(shouldUsePlanningMode(settings, {
      eventCount: 5,
      totalRoles: 20,
      filledRoles: 3,
      filledPercent: 15,
    }, today, '2026-07')).toBe(true)
    expect(shouldUsePlanningMode(settings, {
      eventCount: 5,
      totalRoles: 20,
      filledRoles: 4,
      filledPercent: 20,
    }, today, '2026-07')).toBe(false)
    expect(shouldUsePlanningMode(settings, {
      eventCount: 4,
      totalRoles: 16,
      filledRoles: 0,
      filledPercent: 0,
    }, today, '2026-07')).toBe(false)
  })

  it('skips planning when the target month is already complete', () => {
    expect(shouldUsePlanningMode({
      ...settings,
      planning_complete_month: '2026-07',
    }, {
      eventCount: 8,
      totalRoles: 24,
      filledRoles: 0,
      filledPercent: 0,
    }, new Date('2026-06-29T12:00:00'), '2026-07')).toBe(false)
  })
})
