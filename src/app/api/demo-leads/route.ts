import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { bookingUrlWithContext, EmployeeCount, routeDemoLead } from '@/lib/demoLeadRouting'
import { ensureDemoLeadsTable } from '@/lib/demoLeadsSchema'
import { sendDemoLeadNotificationEmail } from '@/lib/email'

export const dynamic = 'force-dynamic'

const EMPLOYEE_COUNTS = ['1-10', '11-30', '31-50', '50+'] as const
const SCHEDULING_METHODS = ['Text threads', 'Google Sheets', 'Excel', 'Paper schedules', 'Staff emails', 'Scheduling software', 'Other'] as const
const STAFF_TYPES = ['Sound Engineers', 'Bartenders', 'Barbacks', 'Door Staff', 'Security', 'Production', 'Managers', 'Other'] as const

type DemoLeadBody = {
  name?: unknown
  email?: unknown
  phone?: unknown
  venue?: unknown
  employeeCount?: unknown
  schedulingMethod?: unknown
  schedulingMethods?: unknown
  schedulingMethodOther?: unknown
  staffTypes?: unknown
  notes?: unknown
}

function cleanText(value: unknown, maxLength = 500) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : ''
}

function validEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
}

function isEmployeeCount(value: string): value is EmployeeCount {
  return EMPLOYEE_COUNTS.includes(value as EmployeeCount)
}

function normalizeStaffTypes(value: unknown) {
  if (!Array.isArray(value)) return []
  return value
    .map(item => cleanText(item, 80))
    .filter(item => STAFF_TYPES.includes(item as (typeof STAFF_TYPES)[number]))
}

function normalizeSchedulingMethods(value: unknown, fallback: unknown) {
  const source = Array.isArray(value) ? value : [fallback]
  return source
    .map(item => cleanText(item, 80))
    .filter(item => SCHEDULING_METHODS.includes(item as (typeof SCHEDULING_METHODS)[number]))
}

export async function POST(req: NextRequest) {
  let body: DemoLeadBody
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
  }

  const name = cleanText(body.name, 255)
  const email = cleanText(body.email, 255).toLowerCase()
  const phone = cleanText(body.phone, 100) || null
  const venue = cleanText(body.venue, 255)
  const employeeCount = cleanText(body.employeeCount, 50)
  const schedulingMethods = normalizeSchedulingMethods(body.schedulingMethods, body.schedulingMethod)
  const schedulingMethod = schedulingMethods.join(', ')
  const schedulingMethodOther = cleanText(body.schedulingMethodOther, 500) || null
  const staffTypes = normalizeStaffTypes(body.staffTypes)
  const notes = cleanText(body.notes, 2000) || null

  if (!name) return NextResponse.json({ error: 'Full name is required.' }, { status: 400 })
  if (!email || !validEmail(email)) return NextResponse.json({ error: 'A valid email is required.' }, { status: 400 })
  if (!venue) return NextResponse.json({ error: 'Venue or company name is required.' }, { status: 400 })
  if (!isEmployeeCount(employeeCount)) return NextResponse.json({ error: 'Employee count is required.' }, { status: 400 })
  if (schedulingMethods.length === 0) {
    return NextResponse.json({ error: 'Scheduling method is required.' }, { status: 400 })
  }
  if (schedulingMethods.includes('Other') && !schedulingMethodOther) {
    return NextResponse.json({ error: 'Tell us what you are using today.' }, { status: 400 })
  }
  if (staffTypes.length === 0) {
    return NextResponse.json({ error: 'Choose at least one staff type.' }, { status: 400 })
  }

  const routing = routeDemoLead({ employeeCount })

  try {
    await ensureDemoLeadsTable()
    const [lead] = await query<{ id: number }>(
      `INSERT INTO demo_leads (
        name, email, phone, venue, employee_count, scheduling_method,
        scheduling_method_other, staff_types, notes, routing_decision
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       RETURNING id`,
      [
        name,
        email,
        phone,
        venue,
        employeeCount,
        schedulingMethod,
        schedulingMethodOther,
        staffTypes,
        notes,
        routing.decision,
      ]
    )

    const notificationEmail =
      process.env.LEAD_NOTIFICATION_EMAIL?.trim() ||
      process.env.MANAGER_NOTIFICATION_EMAIL?.trim()

    if (notificationEmail) {
      await sendDemoLeadNotificationEmail({
        to: notificationEmail,
        lead: {
          name,
          email,
          phone,
          venue,
          employeeCount,
          schedulingMethod,
          schedulingMethodOther,
          staffTypes,
          notes,
          routingLabel: routing.label,
        },
      })
    }

    const bookingUrl = routing.decision === 'instant_booking'
      ? bookingUrlWithContext({
        leadId: lead.id,
        name,
        email,
        venue,
        employeeCount,
        schedulingMethod: schedulingMethods.includes('Other') && schedulingMethodOther
          ? `${schedulingMethod} (${schedulingMethodOther})`
          : schedulingMethod,
        staffTypes,
      })
      : null

    return NextResponse.json({
      ok: true,
      decision: routing.decision,
      bookingUrl,
    })
  } catch (e) {
    console.error('Demo lead submission failed:', e)
    return NextResponse.json({ error: 'Could not save your request. Please try again.' }, { status: 500 })
  }
}
