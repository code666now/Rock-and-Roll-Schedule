import { NextRequest } from 'next/server'

type Bucket = number[]

const buckets = new Map<string, Bucket>()
const MAX_KEYS = 10000

/**
 * Simple in-memory sliding-window rate limiter (per app instance).
 * Returns true when the request is allowed.
 */
export function rateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now()
  const cutoff = now - windowMs
  let bucket = buckets.get(key)
  if (!bucket) {
    if (buckets.size >= MAX_KEYS) buckets.clear()
    bucket = []
    buckets.set(key, bucket)
  }
  while (bucket.length && bucket[0] <= cutoff) bucket.shift()
  if (bucket.length >= limit) return false
  bucket.push(now)
  return true
}

export function clientIp(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for')
  if (forwarded) return forwarded.split(',')[0].trim()
  return req.headers.get('x-real-ip') || 'unknown'
}
