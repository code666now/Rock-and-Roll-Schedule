import { query } from './db'
import { STAFFING_ROLE_OPTIONS, normalizeRoleList } from './roles'

export const EVENT_STAFFING_ROLES = STAFFING_ROLE_OPTIONS

let columnReady = false

export async function ensureEventStaffingRolesColumn() {
  if (columnReady) return
  await query('ALTER TABLE events ADD COLUMN IF NOT EXISTS staffing_roles TEXT[]')
  await query('ALTER TABLE events ADD COLUMN IF NOT EXISTS hidden_from_staffing BOOLEAN NOT NULL DEFAULT false')
  columnReady = true
}

export function normalizeStaffingRoles(value: unknown, fallback: string[] = []) {
  return normalizeRoleList(value, fallback)
}
