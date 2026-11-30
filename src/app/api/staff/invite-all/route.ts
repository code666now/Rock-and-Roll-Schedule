import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { getSession } from '@/lib/auth'
import { firstName, inviteSentRecently, sendStaffSetupInvite, StaffInviteCandidate } from '@/lib/staffInvites'

export async function POST(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  try {
    const candidates = await query<StaffInviteCandidate>(
      `SELECT s.id, s.venue_id, s.name, s.email, s.password_hash, s.invite_expires_at,
              v.name AS venue_name, v.venue_contact_name, v.logo_url, v.accent_color, v.email_footer,
              v.email_notifications_enabled
       FROM staff s
       JOIN venues v ON v.id = s.venue_id
       WHERE s.venue_id=$1
       ORDER BY s.name ASC`,
      [session.venueId]
    )

    const pending = candidates.filter(staff => !staff.password_hash && staff.email)
    const recentlyInvited = pending.filter(staff => inviteSentRecently(staff.invite_expires_at))
    const sendable = pending.filter(staff => !inviteSentRecently(staff.invite_expires_at))
    const results = []

    for (const staff of sendable) {
      const invite = await sendStaffSetupInvite(req, staff)
      results.push({
        staff_id: staff.id,
        name: staff.name,
        first_name: firstName(staff.name),
        email_status: invite.email_status,
        invite_expires_at: invite.invite_expires_at,
      })
    }

    return NextResponse.json({
      ok: true,
      sent_count: results.length,
      recently_invited_count: recentlyInvited.length,
      sent: results,
      recently_invited: recentlyInvited.map(staff => ({
        staff_id: staff.id,
        name: staff.name,
        first_name: firstName(staff.name),
      })),
    })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Failed to send staff invites' }, { status: 500 })
  }
}
