import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { hashPasswordSecure, verifyPassword } from '@/lib/passwords'
import {
  ACCESS_SESSION_SECONDS,
  REFRESH_SESSION_SECONDS,
  STAFF_COOKIE,
  STAFF_REFRESH_COOKIE,
  createStaffSessionBundle,
  revokeStaffSession,
  staffCookieOptions,
} from '@/lib/staffInvite'

export async function POST(req: NextRequest) {
  try {
    const { email, password } = await req.json()
    if (!email || !password) return NextResponse.json({ error: 'Missing credentials' }, { status: 400 })
    // The same email can be on staff at more than one venue. The passcode
    // decides which venue this login belongs to — verify against every match.
    const candidates = await query<{ id: number; venue_id: number; name: string; password_hash: string | null }>(
      `SELECT id, venue_id, name, password_hash
       FROM staff
       WHERE LOWER(email) = LOWER($1)
         AND COALESCE(status, 'active') = 'active'
       ORDER BY id ASC`,
      [email.toLowerCase()]
    )
    let staff: { id: number; venue_id: number; name: string; password_hash: string | null } | null = null
    let needsRehash = false
    for (const candidate of candidates) {
      const check = await verifyPassword(password, candidate.password_hash)
      if (check.ok) {
        staff = candidate
        needsRehash = check.needsRehash
        break
      }
    }
    if (!staff) return NextResponse.json({ error: 'Invalid email or password' }, { status: 401 })
    if (needsRehash) {
      await query('UPDATE staff SET password_hash=$1 WHERE id=$2 AND venue_id=$3', [await hashPasswordSecure(password), staff.id, staff.venue_id])
    }
    const { accessToken, refreshToken } = await createStaffSessionBundle(staff.id, staff.venue_id, staff.name)
    const res = NextResponse.json({ ok: true, name: staff.name })
    res.cookies.set(STAFF_COOKIE, accessToken, staffCookieOptions(ACCESS_SESSION_SECONDS))
    res.cookies.set(STAFF_REFRESH_COOKIE, refreshToken, staffCookieOptions(REFRESH_SESSION_SECONDS))
    return res
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Server error' }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest) {
  await revokeStaffSession(req)
  const res = NextResponse.json({ ok: true })
  res.cookies.delete(STAFF_COOKIE)
  res.cookies.delete(STAFF_REFRESH_COOKIE)
  return res
}
