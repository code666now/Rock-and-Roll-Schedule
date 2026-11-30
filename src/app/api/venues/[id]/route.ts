import { NextRequest, NextResponse } from 'next/server'
import { hashPasswordSecure } from '@/lib/passwords'
import { query } from '@/lib/db'
import { hashPassword, getSession } from '@/lib/auth'

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession(req)
  if (!session?.isAdmin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { name, password, contact_email, notes, status, logo_url, accent_color, email_footer, subscription_status, extend_trial_days } = await req.json()
  const updates: string[] = []
  const values: unknown[] = []
  let i = 1
  if (accent_color && !/^#[0-9a-fA-F]{6}$/.test(accent_color)) {
    return NextResponse.json({ error: 'Accent color must be a hex color like #c8f135' }, { status: 400 })
  }
  if (name)          { updates.push(`name=$${i++}`);          values.push(name) }
  if (password)      { updates.push(`password_hash=$${i++}`); values.push(await hashPasswordSecure(password)) }
  if (contact_email !== undefined) { updates.push(`contact_email=$${i++}`); values.push(contact_email) }
  if (notes !== undefined)         { updates.push(`notes=$${i++}`);         values.push(notes) }
  if (status)        { updates.push(`status=$${i++}`);        values.push(status) }
  if (subscription_status !== undefined) {
    const allowed = new Set(['trialing', 'active', 'past_due', 'canceled', 'expired'])
    if (!allowed.has(subscription_status)) return NextResponse.json({ error: 'Invalid subscription status' }, { status: 400 })
    updates.push(`subscription_status=$${i++}`)
    values.push(subscription_status)
    if (subscription_status === 'active') updates.push(`subscribed_at=COALESCE(subscribed_at, NOW())`)
  }
  if (extend_trial_days !== undefined) {
    const days = Number(extend_trial_days)
    if (!Number.isInteger(days) || days < 1 || days > 365) {
      return NextResponse.json({ error: 'Trial extension must be between 1 and 365 days' }, { status: 400 })
    }
    updates.push(`trial_ends_at = GREATEST(COALESCE(trial_ends_at, NOW()), NOW()) + ($${i++} || ' days')::interval`)
    values.push(String(days))
  }
  if (logo_url !== undefined)      { updates.push(`logo_url=$${i++}`);      values.push(logo_url || null) }
  if (accent_color !== undefined)  { updates.push(`accent_color=$${i++}`);  values.push(accent_color || '#c8f135') }
  if (email_footer !== undefined)  { updates.push(`email_footer=$${i++}`);  values.push(email_footer || null) }
  if (!updates.length) return NextResponse.json({ error: 'Nothing to update' }, { status: 400 })
  values.push(params.id)
  const [venue] = await query(
    `UPDATE venues
     SET ${updates.join(',')}
     WHERE id=$${i}
     RETURNING id, name, slug, status, plan, trial_started_at, trial_ends_at, subscription_status, subscribed_at`,
    values
  )
  return NextResponse.json(venue)
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession(req)
  if (!session?.isAdmin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  await query('DELETE FROM venues WHERE id=$1 AND slug != $2', [params.id, '__admin__'])
  return NextResponse.json({ ok: true })
}
