import { NextRequest, NextResponse } from 'next/server'
import { hashPasswordSecure } from '@/lib/passwords'
import { query } from '@/lib/db'
import { getSession, hashPassword } from '@/lib/auth'
import { Staff } from '@/lib/types'
import { ensureAssignmentSubRoleSchema, normalizeBarSubRole } from '@/lib/assignmentSchema'

const STAFF_SELECT = `
  SELECT id, venue_id, name, email, role, sub_role, created_at, invite_expires_at,
         COALESCE(skip_standing_prompt, false) AS skip_standing_prompt,
         COALESCE(standing_prompted_roles, '{}') AS standing_prompted_roles,
         CASE
           WHEN password_hash IS NOT NULL THEN 'active'
           WHEN invite_token_hash IS NOT NULL AND invite_expires_at > NOW() THEN 'invited'
           WHEN invite_token_hash IS NOT NULL AND invite_expires_at <= NOW() THEN 'invite_expired'
           ELSE 'not_activated'
         END AS status
  FROM staff
`

async function ensureStaffPromptColumns() {
  await query(`
    ALTER TABLE staff ADD COLUMN IF NOT EXISTS skip_standing_prompt BOOLEAN DEFAULT FALSE;
    ALTER TABLE staff ADD COLUMN IF NOT EXISTS standing_prompted_roles TEXT[] DEFAULT '{}';
  `)
  await ensureAssignmentSubRoleSchema()
}

export async function GET(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    await ensureStaffPromptColumns()
    const staff = await query<Staff>(`${STAFF_SELECT} WHERE venue_id=$1 ORDER BY name ASC`, [session.venueId])
    return NextResponse.json(staff)
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Failed to fetch staff' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    await ensureStaffPromptColumns()
    const { name, email, role, password, sub_role } = await req.json()
    if (!name) return NextResponse.json({ error: 'name required' }, { status: 400 })
    const hash = password ? await hashPasswordSecure(password) : null
    const status = hash ? 'active' : 'not_activated'
    const normalizedEmail = String(email || '').toLowerCase().trim() || null
    const normalizedSubRole = role === 'bar_staff' ? normalizeBarSubRole(sub_role) : null
    const [staff] = await query<Staff>(
      `INSERT INTO staff (venue_id, name, email, role, sub_role, password_hash, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       RETURNING id, venue_id, name, email, role, sub_role, created_at, invite_expires_at,
                 COALESCE(skip_standing_prompt, false) AS skip_standing_prompt,
                 COALESCE(standing_prompted_roles, '{}') AS standing_prompted_roles,
                 status`,
      [session.venueId, String(name).trim(), normalizedEmail, role || 'sound_engineer', normalizedSubRole, hash, status]
    )
    return NextResponse.json(staff, { status: 201 })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Failed to create staff' }, { status: 500 })
  }
}
