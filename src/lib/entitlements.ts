export const PLANS = ['FULL_PRODUCT'] as const

export type Plan = typeof PLANS[number]

export type PlanEntitlements = {
  plan: Plan
  max_staff: number | null
  scheduling: boolean
  recurring_shifts: boolean
  open_shifts: boolean
  my_shifts: boolean
  assignment_emails: boolean
  reminder_emails: boolean
  add_to_calendar: boolean
  event_briefs: boolean
  max_active_briefs: number | null
  basic_branding: boolean
  full_venue_branding: boolean
  custom_sender_name: boolean
  venue_operations_info: boolean
  event_brief_links: boolean
  send_brief: boolean
  attachments_docs: boolean
  bulk_assignment: boolean
  enhanced_recurring_workflows: boolean
  google_calendar_import: boolean
  imported_event_review: boolean
  recurring_event_detection: boolean
  suggested_previous_staffing: boolean
  operational_summaries: boolean
  smart_suggestions: boolean
}

const FULL_PRODUCT: PlanEntitlements = {
  plan: 'FULL_PRODUCT',
  max_staff: null,
  scheduling: true,
  recurring_shifts: true,
  open_shifts: true,
  my_shifts: true,
  assignment_emails: true,
  reminder_emails: true,
  add_to_calendar: true,
  event_briefs: true,
  max_active_briefs: null,
  basic_branding: true,
  full_venue_branding: true,
  custom_sender_name: true,
  venue_operations_info: true,
  event_brief_links: true,
  send_brief: true,
  attachments_docs: true,
  bulk_assignment: true,
  enhanced_recurring_workflows: true,
  google_calendar_import: true,
  imported_event_review: true,
  recurring_event_detection: true,
  suggested_previous_staffing: true,
  operational_summaries: true,
  smart_suggestions: true,
}

export function normalizePlan(plan: unknown): Plan {
  return 'FULL_PRODUCT'
}

export function getPlanEntitlements(plan: unknown): PlanEntitlements {
  return FULL_PRODUCT
}

export function planLabel(plan: unknown) {
  return 'Full Product'
}
