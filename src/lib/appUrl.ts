import type { NextRequest } from 'next/server'

const DEFAULT_PUBLIC_URL = 'https://app.example.com'

function cleanPublicUrl(value?: string | null) {
  if (!value) return ''
  const trimmed = value.trim().replace(/\/+$/, '')
  if (!trimmed) return ''
  try {
    const url = new URL(trimmed)
    const host = url.hostname.toLowerCase()
    if (
      host === '0.0.0.0' ||
      host === '127.0.0.1' ||
      host === 'localhost' ||
      host === '::1'
    ) return ''
    return `${url.protocol}//${url.host}`
  } catch {
    return ''
  }
}

export function getPublicAppUrl(req?: Request | NextRequest) {
  const origin = cleanPublicUrl(req?.headers.get('origin'))
  if (origin) return origin

  const forwardedHost = req?.headers.get('x-forwarded-host')
  const host = forwardedHost || req?.headers.get('host')
  if (host && !host.includes('0.0.0.0') && !host.includes('localhost') && !host.includes('127.0.0.1')) {
    const proto = req?.headers.get('x-forwarded-proto') || 'https'
    const forwarded = cleanPublicUrl(`${proto}://${host}`)
    if (forwarded) return forwarded
  }

  const envUrl = cleanPublicUrl(process.env.NEXT_PUBLIC_APP_URL)
  if (envUrl) return envUrl

  return DEFAULT_PUBLIC_URL
}

export function getCanonicalPublicAppUrl() {
  return DEFAULT_PUBLIC_URL
}
