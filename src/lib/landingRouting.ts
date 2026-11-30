import { query } from './db'

const STAFFING_ROLES = new Set(['sound_engineer', 'bar_staff', 'door_staff', 'security'])

export type LandingSettings = {
  planning_mode_window_days: number
  planning_mode_min_events: number
  planning_mode_low_fill_percent: number
  planning_mode_complete_percent: number
  planning_complete_month: string | null
}

type VenueLandingSettings = LandingSettings & {
  default_shift_roles: string[]
}

type PlanningEventRow = {
  id: number
  staffing_roles: string[] | null
  assigned_roles: string[] | null
}

export type PlanningStats = {
  eventCount: number
  totalRoles: number
  filledRoles: number
  filledPercent: number
}

export type LandingDecision = {
  mode: 'planning' | 'weekly'
  route: string
  month: string
}

let landingRoutingSchemaReady = false

export async function ensureLandingRoutingSchema() {
  if (landingRoutingSchemaReady) return
  await query(`
    ALTER TABLE venues ADD COLUMN IF NOT EXISTS planning_mode_window_days INTEGER NOT NULL DEFAULT 7;
    ALTER TABLE venues ADD COLUMN IF NOT EXISTS planning_mode_min_events INTEGER NOT NULL DEFAULT 5;
    ALTER TABLE venues ADD COLUMN IF NOT EXISTS planning_mode_low_fill_percent INTEGER NOT NULL DEFAULT 20;
    ALTER TABLE venues ADD COLUMN IF NOT EXISTS planning_mode_complete_percent INTEGER NOT NULL DEFAULT 80;
    ALTER TABLE venues ADD COLUMN IF NOT EXISTS planning_complete_month VARCHAR(7);
  `)
  landingRoutingSchemaReady = true
}

export function monthValue(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

export function nextMonthValue(today: Date) {
  return monthValue(new Date(today.getFullYear(), today.getMonth() + 1, 1))
}

export function isWithinLastDaysOfMonth(today: Date, windowDays: number) {
  if (!Number.isInteger(windowDays) || windowDays < 1) return false
  const lastDay = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate()
  return today.getDate() >= lastDay - windowDays + 1
}

export function completionPercent(filledRoles: number, totalRoles: number) {
  if (totalRoles <= 0) return 100
  return Math.round((filledRoles / totalRoles) * 100)
}

export function normalizeStaffingRoles(roles: string[] | null | undefined, fallback: string[]) {
  const source = Array.isArray(roles) ? roles : fallback
  return Array.from(new Set(
    source
      .map(role => String(role || '').toLowerCase().trim().replace(/\s+/g, '_').replace(/-/g, '_'))
      .filter(role => STAFFING_ROLES.has(role))
  ))
}

export function calculatePlanningStats(rows: PlanningEventRow[], defaultRoles: string[]): PlanningStats {
  let totalRoles = 0
  let filledRoles = 0
  for (const row of rows) {
    const roles = normalizeStaffingRoles(row.staffing_roles, defaultRoles)
    const assigned = new Set(normalizeStaffingRoles(row.assigned_roles || [], []))
    totalRoles += roles.length
    filledRoles += roles.filter(role => assigned.has(role)).length
  }
  return {
    eventCount: rows.length,
    totalRoles,
    filledRoles,
    filledPercent: completionPercent(filledRoles, totalRoles),
  }
}

export function shouldUsePlanningMode(settings: LandingSettings, stats: PlanningStats, today: Date, targetMonth: string) {
  if (settings.planning_complete_month === targetMonth) return false
  return isWithinLastDaysOfMonth(today, settings.planning_mode_window_days)
    && stats.eventCount >= settings.planning_mode_min_events
    && stats.filledPercent < settings.planning_mode_low_fill_percent
}

function monthWindow(month: string) {
  const [year, monthNumber] = month.split('-').map(Number)
  const start = `${month}-01`
  const endDate = new Date(year, monthNumber, 1)
  const end = `${endDate.getFullYear()}-${String(endDate.getMonth() + 1).padStart(2, '0')}-01`
  return { start, end }
}

async function planningStatsForMonth(venueId: number, month: string, defaultRoles: string[]) {
  const { start, end } = monthWindow(month)
  const rows = await query<PlanningEventRow>(
    `SELECT
       e.id,
       e.staffing_roles,
       COALESCE(array_agg(a.role) FILTER (WHERE a.id IS NOT NULL), '{}') AS assigned_roles
     FROM events e
     LEFT JOIN assignments a ON a.event_id=e.id AND a.venue_id=e.venue_id
     WHERE e.venue_id=$1
       AND e.date >= $2::date
       AND e.date < $3::date
       AND e.source='google_calendar'
       AND COALESCE(e.hidden_from_staffing, false)=false
     GROUP BY e.id, e.staffing_roles
     ORDER BY e.date ASC`,
    [venueId, start, end]
  )
  return calculatePlanningStats(rows, defaultRoles)
}

export async function maybeMarkPlanningCompleteForVenue(venueId: number, month: string, today = new Date()) {
  await ensureLandingRoutingSchema()
  const [settings] = await query<VenueLandingSettings>(
    `SELECT
       default_shift_roles,
       planning_mode_window_days,
       planning_mode_min_events,
       planning_mode_low_fill_percent,
       planning_mode_complete_percent,
       planning_complete_month
     FROM venues
     WHERE id=$1`,
    [venueId]
  )
  if (!settings) return false
  if (today.getDate() === 1 && settings.planning_complete_month) {
    await query('UPDATE venues SET planning_complete_month=NULL WHERE id=$1', [venueId])
    settings.planning_complete_month = null
  }
  const stats = await planningStatsForMonth(venueId, month, settings.default_shift_roles || [])
  if (stats.eventCount > 0 && stats.filledPercent >= settings.planning_mode_complete_percent) {
    await query('UPDATE venues SET planning_complete_month=$1 WHERE id=$2', [month, venueId])
    return true
  }
  return false
}

export async function markPlanningCompleteForVenue(venueId: number, month: string) {
  await ensureLandingRoutingSchema()
  await query('UPDATE venues SET planning_complete_month=$1 WHERE id=$2', [month, venueId])
}

export async function determineVenueLandingRoute(venueId: number, slug: string, today = new Date()): Promise<LandingDecision> {
  await ensureLandingRoutingSchema()
  const currentMonth = monthValue(today)
  const targetMonth = nextMonthValue(today)
  const [settings] = await query<VenueLandingSettings>(
    `SELECT
       default_shift_roles,
       planning_mode_window_days,
       planning_mode_min_events,
       planning_mode_low_fill_percent,
       planning_mode_complete_percent,
       planning_complete_month
     FROM venues
     WHERE id=$1`,
    [venueId]
  )
  if (!settings) {
    return { mode: 'weekly', route: `/${slug}/schedule?month=${encodeURIComponent(currentMonth)}&view=week`, month: currentMonth }
  }
  if (today.getDate() === 1 && settings.planning_complete_month) {
    await query('UPDATE venues SET planning_complete_month=NULL WHERE id=$1', [venueId])
    settings.planning_complete_month = null
  }
  const stats = await planningStatsForMonth(venueId, targetMonth, settings.default_shift_roles || [])
  if (stats.eventCount > 0 && stats.filledPercent >= settings.planning_mode_complete_percent) {
    await query('UPDATE venues SET planning_complete_month=$1 WHERE id=$2', [targetMonth, venueId])
    return { mode: 'weekly', route: `/${slug}/schedule?month=${encodeURIComponent(currentMonth)}&view=week`, month: currentMonth }
  }
  if (shouldUsePlanningMode(settings, stats, today, targetMonth)) {
    return { mode: 'planning', route: `/${slug}/events?month=${encodeURIComponent(targetMonth)}`, month: targetMonth }
  }
  return { mode: 'weekly', route: `/${slug}/schedule?month=${encodeURIComponent(currentMonth)}&view=week`, month: currentMonth }
}
