import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { createVenueMagicToken } from '@/lib/auth'
import { sendPasswordResetEmail } from '@/lib/email'
import { getCanonicalPublicAppUrl } from '@/lib/appUrl'
import { clientIp, rateLimit } from '@/lib/rateLimit'

// Always returns ok — never reveals whether an account exists.
export async function POST(req: NextRequest) {
  if (!rateLimit(`forgot-venue:${clientIp(req)}`, 5, 60 * 60 * 1000)) {
    return NextResponse.json({ error: 'Too many reset requests. Try again later.' }, { status: 429 })
  }
  try {
    const body = await req.json().catch(() => ({}))
    const identifier = typeof body.identifier === 'string' ? body.identifier.trim().toLowerCase() : ''
    if (!identifier) return NextResponse.json({ ok: true })

    const venues = await query<{
      id: number
      slug: string
      name: string
      contact_email: string | null
      logo_url: string | null
      accent_color: string | null
      email_footer: string | null
    }>(
      `SELECT id, slug, name, contact_email, logo_url, accent_color, email_footer
       FROM venues
       WHERE status='active' AND (slug = $1 OR LOWER(contact_email) = $1)
       LIMIT 3`,
      [identifier]
    )

    for (const venue of venues) {
      if (!venue.contact_email) continue
      const token = createVenueMagicToken(venue.id, venue.slug)
      const resetUrl = `${getCanonicalPublicAppUrl()}/manager/magic?token=${encodeURIComponent(token)}&next=${encodeURIComponent(`/${venue.slug}/settings?reset=1`)}`
      await sendPasswordResetEmail({
        to: venue.contact_email,
        recipientName: venue.name,
        venueBrand: {
          name: venue.name,
          logoUrl: venue.logo_url,
          accentColor: venue.accent_color,
          emailFooter: venue.email_footer,
        },
        resetUrl,
        audience: 'manager',
      })
    }
    return NextResponse.json({ ok: true })
  } catch (e) {
    console.error('Venue password reset failed:', e)
    return NextResponse.json({ ok: true })
  }
}
