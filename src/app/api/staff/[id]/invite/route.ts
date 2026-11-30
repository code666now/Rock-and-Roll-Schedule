import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { getSession } from '@/lib/auth'
import { sendStaffSetupInvite } from '@/lib/staffInvites'

type StaffInviteRow = {
  id: number
  venue_id: number
  name: string
  email: string
  password_hash: string | null
  invite_expires_at: string | null
  venue_name: string
  venue_contact_name: string | null
  logo_url: string | null
  accent_color: string | null
  email_footer: string | null
  email_notifications_enabled: boolean
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  try {
    const [staff] = await query<StaffInviteRow>(
      `SELECT s.id, s.venue_id, s.name, s.email, s.password_hash, s.invite_expires_at,
              v.name AS venue_name, v.venue_contact_name, v.logo_url, v.accent_color, v.email_footer,
              v.email_notifications_enabled
       FROM staff s
       JOIN venues v ON v.id = s.venue_id
       WHERE s.id=$1 AND s.venue_id=$2`,
      [params.id, session.venueId]
    )

    if (!staff) return NextResponse.json({ error: 'Staff member not found' }, { status: 404 })
    if (staff.password_hash) {
      return NextResponse.json({ error: 'This staff member is already active. Reset their passcode if needed.' }, { status: 409 })
    }
    if (!staff.email) return NextResponse.json({ error: 'Staff member needs an email before inviting.' }, { status: 400 })

    const invite = await sendStaffSetupInvite(req, staff)

    return NextResponse.json({
      ok: true,
      ...invite,
    })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Failed to send staff invite' }, { status: 500 })
  }
}
