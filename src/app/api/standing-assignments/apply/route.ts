import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import {
  applyStandingAssignmentRulesToUpcomingEvents,
  normalizeStandingAssignmentRole,
} from '@/lib/standingAssignments'
import { getActiveRoles } from '@/lib/roleConfig'

function cleanDays(value: unknown) {
  if (!Array.isArray(value)) return []
  return Array.from(new Set(
    value
      .map(day => Number(day))
      .filter(day => Number.isInteger(day) && day >= 0 && day <= 6)
  ))
}

export async function POST(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => ({}))
  const staffId = Number(body.staff_id)
  const role = normalizeStandingAssignmentRole(body.role)
  const days = cleanDays(body.days)

  if (!Number.isInteger(staffId)) return NextResponse.json({ error: 'Choose a staff member' }, { status: 400 })
  if (!role) return NextResponse.json({ error: 'Recurring shifts support Bar, Door, and Security only' }, { status: 400 })
  const activeRoles = await getActiveRoles(session.venueId)
  if (!activeRoles.includes(role)) return NextResponse.json({ error: 'That role is not active for this venue' }, { status: 400 })
  if (!days.length) return NextResponse.json({ error: 'Choose at least one day' }, { status: 400 })

  try {
    const result = await applyStandingAssignmentRulesToUpcomingEvents({
      venueId: session.venueId,
      staffId,
      role,
      days,
    })
    return NextResponse.json(result)
  } catch (error) {
    console.error(error)
    return NextResponse.json({ error: 'Could not apply recurring schedule' }, { status: 500 })
  }
}
