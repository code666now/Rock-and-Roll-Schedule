import { NextRequest, NextResponse } from 'next/server'
import { hashPasswordSecure } from '@/lib/passwords'
import { query } from '@/lib/db'
import { getSession, hashPassword } from '@/lib/auth'
import { revokeActorSessions } from '@/lib/persistentSessions'
import { Staff } from '@/lib/types'
import { ensureAssignmentSubRoleSchema, normalizeBarSubRole } from '@/lib/assignmentSchema'

async function ensureStaffPromptColumns() {
  await query(`
    ALTER TABLE staff ADD COLUMN IF NOT EXISTS skip_standing_prompt BOOLEAN DEFAULT FALSE;
    ALTER TABLE staff ADD COLUMN IF NOT EXISTS standing_prompted_roles TEXT[] DEFAULT '{}';
  `)
  await ensureAssignmentSubRoleSchema()
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    await ensureStaffPromptColumns()
    const { name, email, role, sub_role, password, skip_standing_prompt, standing_prompted_role } = await req.json()
    const updates: string[] = []
    const values: unknown[] = []
    let i = 1
    if (name)     { updates.push(`name=$${i++}`);          values.push(String(name).trim()) }
    if (email !== undefined) {
      updates.push(`email=$${i++}`)
      values.push(String(email || '').toLowerCase().trim() || null)
    }
    if (role)     { updates.push(`role=$${i++}`);          values.push(role) }
    if (sub_role !== undefined || role) {
      updates.push(`sub_role=$${i++}`)
      values.push((role || '') === 'bar_staff' || sub_role !== undefined ? normalizeBarSubRole(sub_role) : null)
    }
    if (skip_standing_prompt !== undefined) {
      updates.push(`skip_standing_prompt=$${i++}`)
      values.push(Boolean(skip_standing_prompt))
    }
    if (standing_prompted_role) {
      updates.push(`standing_prompted_roles=ARRAY(SELECT DISTINCT unnest(array_append(COALESCE(standing_prompted_roles, '{}'), $${i++}::text)))`)
      values.push(String(standing_prompted_role))
    }
    if (password) {
      updates.push(`password_hash=$${i++}`)
      values.push(await hashPasswordSecure(password))
      updates.push(`status='active'`, `invite_token_hash=NULL`, `invite_expires_at=NULL`)
    }
    if (!updates.length) return NextResponse.json({ error: 'Nothing to update' }, { status: 400 })
    values.push(params.id, session.venueId)
    const [staff] = await query<Staff>(
      `UPDATE staff SET ${updates.join(',')}
       WHERE id=$${i} AND venue_id=$${i+1}
       RETURNING id, venue_id, name, email, role, sub_role, created_at, invite_expires_at,
                 COALESCE(skip_standing_prompt, false) AS skip_standing_prompt,
                 COALESCE(standing_prompted_roles, '{}') AS standing_prompted_roles,
                 status`,
      values
    )
    if (!staff) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    if (password) await revokeActorSessions('staff', Number(params.id))
    return NextResponse.json(staff)
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Failed to update' }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  await revokeActorSessions('staff', Number(params.id))
  await query('DELETE FROM staff WHERE id=$1 AND venue_id=$2', [params.id, session.venueId])
  return NextResponse.json({ ok: true })
}
