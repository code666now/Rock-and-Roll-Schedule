import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import {
  ACCESS_SESSION_SECONDS,
  REFRESH_SESSION_SECONDS,
  STAFF_COOKIE,
  STAFF_REFRESH_COOKIE,
  createStaffSessionBundle,
  ensureStaffMagicTokensTable,
  staffCookieOptions,
  staffInviteTokenHash,
} from '@/lib/staffInvite'
import { getCanonicalPublicAppUrl } from '@/lib/appUrl'

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get('token') || ''
  const publicOrigin = getCanonicalPublicAppUrl()
  const loginUrl = new URL('/login?mode=staff', publicOrigin)

  if (!token) return NextResponse.redirect(loginUrl)

  await ensureStaffMagicTokensTable()

  const [staff] = await query<{ id: number; venue_id: number; name: string }>(
    `SELECT s.id, s.venue_id, s.name
     FROM staff_magic_tokens t
     JOIN staff s ON s.id = t.staff_id
     WHERE t.token_hash=$1
       AND t.expires_at > NOW()
       AND s.password_hash IS NOT NULL
       AND COALESCE(s.status, 'active') = 'active'`,
    [staffInviteTokenHash(token)]
  )

  if (!staff) {
    const [inviteStaff] = await query<{ id: number }>(
      `SELECT id
       FROM staff
       WHERE invite_token_hash=$1
         AND invite_expires_at > NOW()
         AND password_hash IS NULL`,
      [staffInviteTokenHash(token)]
    )
    if (inviteStaff) return NextResponse.redirect(new URL(`/staff/accept?token=${encodeURIComponent(token)}`, publicOrigin))
  }

  if (!staff) return NextResponse.redirect(loginUrl)

  await query('UPDATE staff_magic_tokens SET used_at=NOW() WHERE token_hash=$1', [staffInviteTokenHash(token)])

  const { accessToken, refreshToken } = await createStaffSessionBundle(staff.id, staff.venue_id, staff.name)
  const res = NextResponse.redirect(new URL('/my-shifts', publicOrigin))
  res.cookies.set(STAFF_COOKIE, accessToken, staffCookieOptions(ACCESS_SESSION_SECONDS))
  res.cookies.set(STAFF_REFRESH_COOKIE, refreshToken, staffCookieOptions(REFRESH_SESSION_SECONDS))
  return res
}
