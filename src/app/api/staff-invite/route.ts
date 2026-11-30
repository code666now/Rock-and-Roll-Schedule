import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { hashPasswordSecure } from '@/lib/passwords'
import {
  ACCESS_SESSION_SECONDS,
  REFRESH_SESSION_SECONDS,
  STAFF_COOKIE,
  STAFF_REFRESH_COOKIE,
  createStaffSessionBundle,
  staffCookieOptions,
  staffInviteTokenHash,
} from '@/lib/staffInvite'

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get('token') || ''
  if (!token) return NextResponse.json({ error: 'Missing invite token' }, { status: 400 })

  const tokenHash = staffInviteTokenHash(token)
  const [expiredStaff] = await query<{ id: number }>(
    `UPDATE staff
     SET status='invite_expired'
     WHERE invite_token_hash=$1
       AND invite_expires_at <= NOW()
       AND password_hash IS NULL
     RETURNING id`,
    [tokenHash]
  )
  if (expiredStaff) return NextResponse.json({ error: 'Invite link is invalid or expired' }, { status: 404 })

  const [staff] = await query<{ id: number; name: string; email: string; password_hash: string | null }>(
    `SELECT id, name, email, password_hash
     FROM staff
     WHERE invite_token_hash=$1 AND invite_expires_at > NOW()`,
    [tokenHash]
  )
  if (!staff) return NextResponse.json({ error: 'Invite link is invalid or expired' }, { status: 404 })

  return NextResponse.json({ ok: true, name: staff.name, email: staff.email, reset: Boolean(staff.password_hash) })
}

export async function POST(req: NextRequest) {
  const { token, password } = await req.json()
  if (!token || !password) return NextResponse.json({ error: 'Missing invite token or passcode' }, { status: 400 })
  if (String(password).length < 8) return NextResponse.json({ error: 'Passcode must be at least 8 characters' }, { status: 400 })

  const tokenHash = staffInviteTokenHash(token)
  const [expiredStaff] = await query<{ id: number }>(
    `UPDATE staff
     SET status='invite_expired'
     WHERE invite_token_hash=$1
       AND invite_expires_at <= NOW()
       AND password_hash IS NULL
     RETURNING id`,
    [tokenHash]
  )
  if (expiredStaff) return NextResponse.json({ error: 'Invite link is invalid or expired' }, { status: 404 })

  const [staff] = await query<{ id: number; venue_id: number; name: string; password_hash: string | null }>(
    `SELECT id, venue_id, name, password_hash
     FROM staff
     WHERE invite_token_hash=$1 AND invite_expires_at > NOW()`,
    [tokenHash]
  )
  if (!staff) return NextResponse.json({ error: 'Invite link is invalid or expired' }, { status: 404 })

  await query(
    `UPDATE staff
     SET password_hash=$1, status='active', invite_token_hash=NULL, invite_expires_at=NULL
     WHERE id=$2`,
    [await hashPasswordSecure(password), staff.id]
  )

  const { accessToken, refreshToken } = await createStaffSessionBundle(staff.id, staff.venue_id, staff.name)
  const res = NextResponse.json({ ok: true })
  res.cookies.set(STAFF_COOKIE, accessToken, staffCookieOptions(ACCESS_SESSION_SECONDS))
  res.cookies.set(STAFF_REFRESH_COOKIE, refreshToken, staffCookieOptions(REFRESH_SESSION_SECONDS))
  return res
}
