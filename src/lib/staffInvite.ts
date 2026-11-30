import crypto from 'crypto'
import { cookies } from 'next/headers'
import { NextRequest } from 'next/server'
import { query } from '@/lib/db'
import { getCanonicalPublicAppUrl } from '@/lib/appUrl'
import { getSessionSecret } from '@/lib/sessionSecrets'
import {
  ACCESS_SESSION_SECONDS,
  REFRESH_SESSION_SECONDS,
  createRefreshSession,
  renewRefreshSession,
  revokeRefreshSession,
} from '@/lib/persistentSessions'

export const STAFF_COOKIE = 'rrs_staff_session'
export const STAFF_REFRESH_COOKIE = 'rrs_staff_refresh'

export type StaffSession = { staffId: number; venueId: number; staffName: string }

function hashToken(token: string) {
  return crypto.createHash('sha256').update(token).digest('hex')
}

export async function ensureStaffMagicTokensTable() {
  await query(`
    CREATE TABLE IF NOT EXISTS staff_magic_tokens (
      id SERIAL PRIMARY KEY,
      staff_id INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
      venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
      token_hash VARCHAR(255) NOT NULL UNIQUE,
      expires_at TIMESTAMPTZ NOT NULL,
      used_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `)
  await query(`
    CREATE INDEX IF NOT EXISTS staff_magic_tokens_staff_idx
    ON staff_magic_tokens(staff_id, expires_at)
  `)
}

export async function staffActionUrl({
  staffId,
}: {
  staffId: number
  hasPasscode: boolean
}) {
  const token = crypto.randomBytes(32).toString('hex')
  await ensureStaffMagicTokensTable()
  await query('DELETE FROM staff_magic_tokens WHERE expires_at <= NOW()')
  await query(
    `INSERT INTO staff_magic_tokens (staff_id, venue_id, token_hash, expires_at)
     SELECT id, venue_id, $1, NOW() + INTERVAL '60 days'
     FROM staff
     WHERE id=$2`,
    [hashToken(token), staffId]
  )
  const publicOrigin = getCanonicalPublicAppUrl()
  return `${publicOrigin}/staff/magic?token=${token}`
}

export function staffInviteTokenHash(token: string) {
  return hashToken(token)
}

export function createStaffSession(staffId: number, venueId: number, staffName: string): string {
  const payload = JSON.stringify({
    staffId,
    venueId,
    staffName,
    actorType: 'staff',
    exp: Date.now() + ACCESS_SESSION_SECONDS * 1000,
  })
  const encoded = Buffer.from(payload).toString('base64')
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('hex')
  return `${encoded}.${sig}`
}

function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    maxAge,
    path: '/',
  }
}

function setServerCookie(name: string, value: string, maxAge: number) {
  try {
    cookies().set(name, value, cookieOptions(maxAge))
  } catch {}
}

export function verifyStaffSession(token: string): StaffSession | null {
  try {
    const [encoded, sig] = token.split('.')
    const expected = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('hex')
    if (sig !== expected) return null
    const payload = JSON.parse(Buffer.from(encoded, 'base64').toString())
    if (payload.exp < Date.now()) return null
    return { staffId: payload.staffId, venueId: payload.venueId, staffName: payload.staffName }
  } catch {
    return null
  }
}

export async function createStaffSessionBundle(staffId: number, venueId: number, staffName: string) {
  const accessToken = createStaffSession(staffId, venueId, staffName)
  const refreshToken = await createRefreshSession({
    actorType: 'staff',
    actorId: staffId,
    venueId,
  })
  return { accessToken, refreshToken }
}

async function refreshStaffSession(refreshToken: string): Promise<StaffSession | null> {
  const refresh = await renewRefreshSession(refreshToken, 'staff')
  if (!refresh) return null

  const [staff] = await query<{ id: number; venue_id: number; name: string; status: string; password_hash: string | null }>(
    `SELECT id, venue_id, name, COALESCE(status, 'active') AS status, password_hash
     FROM staff
     WHERE id=$1 AND venue_id=$2`,
    [refresh.actor_id, refresh.venue_id]
  )
  if (!staff || staff.status !== 'active' || !staff.password_hash) return null

  const session = { staffId: staff.id, venueId: staff.venue_id, staffName: staff.name }
  setServerCookie(STAFF_COOKIE, createStaffSession(session.staffId, session.venueId, session.staffName), ACCESS_SESSION_SECONDS)
  setServerCookie(STAFF_REFRESH_COOKIE, refreshToken, REFRESH_SESSION_SECONDS)
  return session
}

export async function getStaffSession(req: NextRequest): Promise<StaffSession | null> {
  const token = req.cookies.get(STAFF_COOKIE)?.value
  if (token) {
    const session = verifyStaffSession(token)
    if (session) return session
  }

  const refreshToken = req.cookies.get(STAFF_REFRESH_COOKIE)?.value
  if (!refreshToken) return null
  return await refreshStaffSession(refreshToken)
}

export async function revokeStaffSession(req: NextRequest) {
  await revokeRefreshSession(req.cookies.get(STAFF_REFRESH_COOKIE)?.value)
}

export { ACCESS_SESSION_SECONDS, REFRESH_SESSION_SECONDS, cookieOptions as staffCookieOptions }
