import { query } from './db'
import { normalizeRoleList, STAFFING_ROLE_VALUES } from './roles'

export async function getActiveRoles(venueId: number): Promise<string[]> {
  const [venue] = await query<{ default_shift_roles: string[] | null }>(
    'SELECT default_shift_roles FROM venues WHERE id=$1',
    [venueId]
  )
  const roles = normalizeRoleList(venue?.default_shift_roles)
  return roles.length ? roles : ['sound_engineer' as const]
}

export function allRoleValues() {
  return [...STAFFING_ROLE_VALUES]
}
