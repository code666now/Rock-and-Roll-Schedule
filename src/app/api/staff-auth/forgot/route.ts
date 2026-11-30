import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { sendPasswordResetEmail } from '@/lib/email'
import { sendStaffPasscodeReset } from '@/lib/staffInvites'
import { clientIp, rateLimit } from '@/lib/rateLimit'

// Always returns ok — never reveals whether an account exists.
export async function POST(req: NextRequest) {
  if (!rateLimit(`forgot-staff:${clientIp(req)}`, 5, 60 * 60 * 1000)) {
    return NextResponse.json({ error: 'Too many reset requests. Try again later.' }, { status: 429 })
  }
  try {
    const body = await req.json().catch(() => ({}))
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    if (!email) return NextResponse.json({ ok: true })

    const staffRows = await query<{
      id: number
      venue_id: number
      name: string
      email: string
      venue_name: string
      logo_url: string | null
      accent_color: string | null
      email_footer: string | null
    }>(
      `SELECT s.id, s.venue_id, s.name, s.email,
              v.name AS venue_name, v.logo_url, v.accent_color, v.email_footer
       FROM staff s
       JOIN venues v ON v.id = s.venue_id
       WHERE LOWER(s.email) = $1
         AND COALESCE(s.status, 'active') = 'active'
         AND s.password_hash IS NOT NULL
       LIMIT 3`,
      [email]
    )

    for (const staff of staffRows) {
      const resetUrl = await sendStaffPasscodeReset(req, staff.id, staff.venue_id)
      await sendPasswordResetEmail({
        to: staff.email,
        recipientName: staff.name,
        venueBrand: {
          name: staff.venue_name,
          logoUrl: staff.logo_url,
          accentColor: staff.accent_color,
          emailFooter: staff.email_footer,
        },
        resetUrl,
        audience: 'staff',
      })
    }
    return NextResponse.json({ ok: true })
  } catch (e) {
    console.error('Staff passcode reset failed:', e)
    return NextResponse.json({ ok: true })
  }
}
