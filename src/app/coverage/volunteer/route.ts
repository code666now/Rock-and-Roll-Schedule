import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { ensureCoverageRequestSchema } from '@/lib/coverageRequests'
import {
  ACCESS_SESSION_SECONDS,
  REFRESH_SESSION_SECONDS,
  STAFF_COOKIE,
  STAFF_REFRESH_COOKIE,
  createStaffSessionBundle,
  staffCookieOptions,
  staffInviteTokenHash,
} from '@/lib/staffInvite'
import { getCanonicalPublicAppUrl } from '@/lib/appUrl'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  await ensureCoverageRequestSchema()
  const token = req.nextUrl.searchParams.get('token') || ''
  const requestId = Number(req.nextUrl.searchParams.get('request'))
  const publicOrigin = getCanonicalPublicAppUrl()
  const loginUrl = new URL('/login?mode=staff', publicOrigin)
  if (!token || !Number.isInteger(requestId)) return NextResponse.redirect(loginUrl)

  const [staff] = await query<{ id: number; venue_id: number; name: string; role: string }>(
    `SELECT id, venue_id, name, role
     FROM staff
     WHERE invite_token_hash=$1 AND invite_expires_at > NOW() AND COALESCE(status, 'active')='active'`,
    [staffInviteTokenHash(token)]
  )
  if (!staff) return NextResponse.redirect(loginUrl)

  const [coverage] = await query<{ id: number; role: string; venue_id: number }>(
    `SELECT id, role, venue_id
     FROM coverage_requests
     WHERE id=$1 AND venue_id=$2 AND status='coverage_needed'`,
    [requestId, staff.venue_id]
  )
  if (!coverage) return NextResponse.redirect(new URL('/my-shifts?coverage=not-found', publicOrigin))
  if (staff.role !== coverage.role && !(coverage.role === 'sound_engineer' && staff.role === 'sound engineer')) {
    return NextResponse.redirect(new URL('/my-shifts?coverage=wrong-role', publicOrigin))
  }

  await query(
    `INSERT INTO coverage_volunteers (coverage_request_id, staff_id, venue_id, status)
     VALUES ($1,$2,$3,'volunteer')
     ON CONFLICT (coverage_request_id, staff_id)
     DO UPDATE SET status='volunteer', updated_at=NOW()`,
    [coverage.id, staff.id, staff.venue_id]
  )

  const { accessToken, refreshToken } = await createStaffSessionBundle(staff.id, staff.venue_id, staff.name)
  const res = NextResponse.redirect(new URL('/my-shifts?coverage=volunteered', publicOrigin))
  res.cookies.set(STAFF_COOKIE, accessToken, staffCookieOptions(ACCESS_SESSION_SECONDS))
  res.cookies.set(STAFF_REFRESH_COOKIE, refreshToken, staffCookieOptions(REFRESH_SESSION_SECONDS))
  return res
}
