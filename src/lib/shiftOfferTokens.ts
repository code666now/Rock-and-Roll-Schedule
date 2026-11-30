import crypto from 'crypto'
import { getSessionSecret } from './sessionSecrets'
import { getCanonicalPublicAppUrl } from './appUrl'

export type ShiftOfferTokenPayload = {
  venueId: number
  eventId: number
  staffId: number
  role: 'sound_engineer'
  action: 'accept' | 'decline'
  exp: number
}

function base64UrlJson(value: unknown) {
  return Buffer.from(JSON.stringify(value)).toString('base64url')
}

function sign(value: string) {
  return crypto.createHmac('sha256', getSessionSecret()).update(value).digest('base64url')
}

export function createShiftOfferToken(payload: ShiftOfferTokenPayload) {
  const encoded = base64UrlJson(payload)
  return `${encoded}.${sign(encoded)}`
}

export function verifyShiftOfferToken(token: string): ShiftOfferTokenPayload | null {
  const [encoded, signature] = token.split('.')
  if (!encoded || !signature) return null
  const expected = sign(encoded)
  if (signature.length !== expected.length) return null
  if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as ShiftOfferTokenPayload
    if (!payload || payload.exp < Math.floor(Date.now() / 1000)) return null
    if (payload.role !== 'sound_engineer') return null
    if (payload.action !== 'accept' && payload.action !== 'decline') return null
    if (![payload.venueId, payload.eventId, payload.staffId].every(Number.isInteger)) return null
    return payload
  } catch {
    return null
  }
}

export function shiftOfferResponseUrl(token: string) {
  return `${getCanonicalPublicAppUrl()}/api/shift-offers/respond?token=${encodeURIComponent(token)}`
}
