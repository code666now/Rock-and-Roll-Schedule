import { afterEach, describe, expect, it } from 'vitest'
import { getCanonicalPublicAppUrl, getPublicAppUrl } from './appUrl'

const ORIGINAL_APP_URL = process.env.NEXT_PUBLIC_APP_URL

afterEach(() => {
  if (ORIGINAL_APP_URL === undefined) {
    delete process.env.NEXT_PUBLIC_APP_URL
  } else {
    process.env.NEXT_PUBLIC_APP_URL = ORIGINAL_APP_URL
  }
})

describe('getPublicAppUrl', () => {
  it('uses a non-local request origin first', () => {
    const req = new Request('https://internal.example/api', {
      headers: { origin: 'https://venue.example.com/' },
    })

    expect(getPublicAppUrl(req)).toBe('https://venue.example.com')
  })

  it('uses forwarded host when origin is local', () => {
    const req = new Request('http://localhost:3000/api', {
      headers: {
        origin: 'http://localhost:3000',
        'x-forwarded-host': 'app.example.com',
        'x-forwarded-proto': 'https',
      },
    })

    expect(getPublicAppUrl(req)).toBe('https://app.example.com')
  })

  it('falls back to configured public URL and strips trailing slashes', () => {
    process.env.NEXT_PUBLIC_APP_URL = 'https://staging.example.com///'

    expect(getPublicAppUrl()).toBe('https://staging.example.com')
  })

  it('falls back to the canonical production URL when no public URL is available', () => {
    delete process.env.NEXT_PUBLIC_APP_URL

    expect(getPublicAppUrl()).toBe('https://app.example.com')
  })
})

describe('getCanonicalPublicAppUrl', () => {
  it('returns the production app URL used for outbound canonical links', () => {
    expect(getCanonicalPublicAppUrl()).toBe('https://app.example.com')
  })
})
