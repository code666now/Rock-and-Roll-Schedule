export const STAFFING_ROLE_OPTIONS = [
  { value: 'sound_engineer', label: 'Sound Engineer' },
  { value: 'bar_staff', label: 'Bar Staff' },
  { value: 'door_staff', label: 'Door Staff' },
  { value: 'security', label: 'Security' },
] as const

export type StaffingRoleValue = typeof STAFFING_ROLE_OPTIONS[number]['value']

export const STAFFING_ROLE_VALUES = STAFFING_ROLE_OPTIONS.map(role => role.value)

const STAFFING_ROLE_SET = new Set<string>(STAFFING_ROLE_VALUES)

export function normalizeRoleList(value: unknown, fallback: string[] = []) {
  if (!Array.isArray(value)) return fallback
  return value.filter((role): role is StaffingRoleValue => typeof role === 'string' && STAFFING_ROLE_SET.has(role))
}

export function filterActiveRoles(roles: unknown, activeRoles: string[]) {
  const active = new Set(normalizeRoleList(activeRoles))
  return normalizeRoleList(roles).filter(role => active.has(role))
}

export function activeRoleOptions(activeRoles: string[]) {
  const active = new Set(normalizeRoleList(activeRoles))
  return STAFFING_ROLE_OPTIONS.filter(role => active.has(role.value))
}

export function isActiveRole(role: unknown, activeRoles: string[]) {
  return typeof role === 'string' && activeRoleOptions(activeRoles).some(item => item.value === role)
}
