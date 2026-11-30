import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import { query } from '@/lib/db'
import { ensureDemoLeadsTable } from '@/lib/demoLeadsSchema'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const session = await getSession(req)
  if (!session?.isAdmin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  await ensureDemoLeadsTable()
  const leads = await query(`
    SELECT
      id,
      name,
      email,
      phone,
      venue,
      employee_count,
      scheduling_method,
      scheduling_method_other,
      staff_types,
      notes,
      routing_decision,
      lead_status,
      contacted_at,
      submitted_at
    FROM demo_leads
    ORDER BY submitted_at DESC
    LIMIT 100
  `)

  return NextResponse.json(leads, { headers: { 'Cache-Control': 'no-store' } })
}
