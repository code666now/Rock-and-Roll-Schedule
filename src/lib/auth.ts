import { cookies } from 'next/headers'
import { NextRequest } from 'next/server'
import crypto from 'crypto'
import { query } from '@/lib/db'
import {
  ACCESS_SESSION_SECONDS,
  REFRESH_SESSION_SECONDS,
  createRefreshSession,
  renewRefreshSession,
  revokeRefreshSession,
} from '@/lib/persistentSessions'
import { getSessionSecret, hashPassword } from '@/lib/sessionSecrets'

const COOKIE_NAME = 'rrs_session'
const REFRESH_COOKIE_NAME = 'rrs_refresh'

export type VenueSession = { venueId: number; venueSlug: string; isAdmin: boolean }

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
  } catch {
    // Server components can read cookies but cannot always mutate them.
  }
}

export function createSession(venueId: number, venueSlug: string, isAdmin: boolean): string {
  const secret = getSessionSecret()
  const payload = JSON.stringify({
    venueId,
    venueSlug,
    isAdmin,
    actorType: 'venue',
    exp: Date.now() + ACCESS_SESSION_SECONDS * 1000,
  })
  const encoded = Buffer.from(payload).toString('base64')
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('hex')
  return `${encoded}.${sig}`
}

export async function createVenueSessionBundle(venueId: number, venueSlug: string, isAdmin: boolean) {
  const accessToken = createSession(venueId, venueSlug, isAdmin)
  const refreshToken = await createRefreshSession({
    actorType: 'venue',
    actorId: venueId,
    venueId,
  })
  return { accessToken, refreshToken }
}

export function createVenueMagicToken(venueId: number, venueSlug: string): string {
  const secret = getSessionSecret()
  const payload = JSON.stringify({
    venueId,
    venueSlug,
    purpose: 'manager_review',
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
  })
  const encoded = Buffer.from(payload).toString('base64')
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('hex')
  return `${encoded}.${sig}`
}

export function verifyVenueMagicToken(token: string): { venueId: number; venueSlug: string } | null {
  try {
    const secret = getSessionSecret()
    const [encoded, sig] = token.split('.')
    const expected = crypto.createHmac('sha256', secret).update(encoded).digest('hex')
    if (sig !== expected) return null
    const payload = JSON.parse(Buffer.from(encoded, 'base64').toString())
    if (payload.exp < Date.now() || payload.purpose !== 'manager_review') return null
    return { venueId: payload.venueId, venueSlug: payload.venueSlug }
  } catch {
    return null
  }
}

export function verifySession(token: string): VenueSession | null {
  try {
    const secret = getSessionSecret()
    const [encoded, sig] = token.split('.')
    const expected = crypto.createHmac('sha256', secret).update(encoded).digest('hex')
    if (sig !== expected) return null
    const payload = JSON.parse(Buffer.from(encoded, 'base64').toString())
    if (payload.exp < Date.now()) return null
    return {
      venueId: payload.venueId,
      venueSlug: payload.venueSlug,
      isAdmin: Boolean(payload.isAdmin),
    }
  } catch {
    return null
  }
}

async function refreshVenueSession(refreshToken: string): Promise<VenueSession | null> {
  const refresh = await renewRefreshSession(refreshToken, 'venue')
  if (!refresh) return null

  const [venue] = await query<{ id: number; slug: string; status: string }>(
    'SELECT id, slug, status FROM venues WHERE id=$1',
    [refresh.actor_id]
  )
  if (!venue || venue.status === 'inactive') return null

  const session = {
    venueId: venue.id,
    venueSlug: venue.slug,
    isAdmin: venue.slug === '__admin__',
  }
  setServerCookie(COOKIE_NAME, createSession(session.venueId, session.venueSlug, session.isAdmin), ACCESS_SESSION_SECONDS)
  setServerCookie(REFRESH_COOKIE_NAME, refreshToken, REFRESH_SESSION_SECONDS)
  return session
}

export async function getSession(req?: NextRequest): Promise<VenueSession | null> {
  try {
    const cookieStore = cookies()
    const token = req ? req.cookies.get(COOKIE_NAME)?.value : cookieStore.get(COOKIE_NAME)?.value
    if (token) {
      const session = verifySession(token)
      if (session) return session
    }

    const refreshToken = req
      ? req.cookies.get(REFRESH_COOKIE_NAME)?.value
      : cookieStore.get(REFRESH_COOKIE_NAME)?.value
    if (!refreshToken) return null

    return await refreshVenueSession(refreshToken)
  } catch {
    return null
  }
}

export async function revokeVenueSession(req?: NextRequest) {
  const refreshToken = req?.cookies.get(REFRESH_COOKIE_NAME)?.value || cookies().get(REFRESH_COOKIE_NAME)?.value
  await revokeRefreshSession(refreshToken)
}

export {
  ACCESS_SESSION_SECONDS,
  COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  REFRESH_SESSION_SECONDS,
  cookieOptions,
  getSessionSecret,
  hashPassword,
}
