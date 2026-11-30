export type BarSubRole = 'bartender' | 'bar_back'

const BAR_SUB_ROLES = new Set<BarSubRole>(['bartender', 'bar_back'])

export function normalizeBarSubRole(value: unknown): BarSubRole | null {
  const normalized = String(value || '')
    .toLowerCase()
    .trim()
    .replace(/[\s-]+/g, '_')
  if (normalized === 'barback') return 'bar_back'
  return BAR_SUB_ROLES.has(normalized as BarSubRole) ? normalized as BarSubRole : null
}

export function displayBarSubRole(value: unknown) {
  return normalizeBarSubRole(value) === 'bar_back' ? 'Bar Back' : 'Bartender'
}
