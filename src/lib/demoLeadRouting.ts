export const DEMO_BOOKING_URL = process.env.DEMO_BOOKING_URL || 'https://booking.example.com/rock-and-roll-schedule-demo'

export type EmployeeCount = '1-10' | '11-30' | '31-50' | '50+'
export type DemoRoutingDecision = 'instant_booking' | 'manual_follow_up'

export type DemoLeadRoutingInput = {
  employeeCount: EmployeeCount
}

export type DemoLeadRoutingResult = {
  decision: DemoRoutingDecision
  label: 'Instant Booking' | 'Manual Follow-up Required'
}

type RoutingRule = {
  id: string
  matches: (input: DemoLeadRoutingInput) => boolean
  decision: DemoRoutingDecision
  label: DemoLeadRoutingResult['label']
}

const routingRules: RoutingRule[] = [
  {
    id: 'larger-team-follow-up',
    matches: input => input.employeeCount === '31-50' || input.employeeCount === '50+',
    decision: 'manual_follow_up',
    label: 'Manual Follow-up Required',
  },
  {
    id: 'small-team-instant-booking',
    matches: input => input.employeeCount === '1-10' || input.employeeCount === '11-30',
    decision: 'instant_booking',
    label: 'Instant Booking',
  },
]

export function routeDemoLead(input: DemoLeadRoutingInput): DemoLeadRoutingResult {
  const rule = routingRules.find(item => item.matches(input))
  return {
    decision: rule?.decision || 'manual_follow_up',
    label: rule?.label || 'Manual Follow-up Required',
  }
}

export function bookingUrlWithContext(input: {
  leadId: number
  name: string
  email: string
  venue: string
  employeeCount: EmployeeCount
  schedulingMethod: string
  staffTypes: string[]
}) {
  const url = new URL(DEMO_BOOKING_URL)
  url.searchParams.set('lead_id', String(input.leadId))
  url.searchParams.set('name', input.name)
  url.searchParams.set('email', input.email)
  url.searchParams.set('venue', input.venue)
  url.searchParams.set('employee_count', input.employeeCount)
  url.searchParams.set('scheduling_method', input.schedulingMethod)
  url.searchParams.set('staff_types', input.staffTypes.join(', '))
  return url.toString()
}
