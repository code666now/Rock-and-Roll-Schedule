import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import { query } from '@/lib/db'
import { ensureDemoLeadsTable } from '@/lib/demoLeadsSchema'

export const dynamic = 'force-dynamic'

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession(req)
  if (!session?.isAdmin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => ({}))
  const status = body.lead_status === 'contacted' ? 'contacted' : 'new'
  const id = Number(params.id)
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: 'Invalid lead id' }, { status: 400 })
  }

  await ensureDemoLeadsTable()
  const [lead] = await query(
    `UPDATE demo_leads
     SET lead_status=$2,
         contacted_at=CASE WHEN $2='contacted' THEN COALESCE(contacted_at, NOW()) ELSE NULL END
     WHERE id=$1
     RETURNING id, lead_status, contacted_at`,
    [id, status]
  )

  if (!lead) return NextResponse.json({ error: 'Lead not found' }, { status: 404 })
  return NextResponse.json(lead)
}
