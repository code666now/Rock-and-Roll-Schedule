import crypto from 'crypto'
import { NextRequest } from 'next/server'
import { query } from '@/lib/db'
import { getPublicAppUrl } from '@/lib/appUrl'
import { sendStaffInviteEmail } from '@/lib/email'
import { staffInviteTokenHash } from '@/lib/staffInvite'

const INVITE_DAYS = 7

export type StaffInviteCandidate = {
  id: number
  venue_id: number
  name: string
  email: string | null
  password_hash: string | null
  invite_expires_at: string | null
  venue_name: string
  venue_contact_name: string | null
  logo_url: string | null
  accent_color: string | null
  email_footer: string | null
  email_notifications_enabled: boolean
}

export function firstName(name: string) {
  return name.trim().split(/\s+/)[0] || name
}

export function inviteSentRecently(inviteExpiresAt?: string | null) {
  if (!inviteExpiresAt) return false
  const expiresAt = new Date(inviteExpiresAt)
  if (Number.isNaN(expiresAt.getTime())) return false
  return expiresAt.getTime() > Date.now() + (INVITE_DAYS - 1) * 24 * 60 * 60 * 1000
}

export async function sendStaffSetupInvite(req: NextRequest, staff: StaffInviteCandidate) {
  const token = crypto.randomBytes(32).toString('hex')
  const expiresAt = new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60 * 1000)
  await query(
    `UPDATE staff
     SET invite_token_hash=$1, invite_expires_at=$2, status='invited'
     WHERE id=$3 AND venue_id=$4`,
    [staffInviteTokenHash(token), expiresAt.toISOString(), staff.id, staff.venue_id]
  )

  const inviteUrl = `${getPublicAppUrl(req)}/staff/accept?token=${token}`
  let emailStatus: 'sent' | 'off' | 'failed' = 'off'
  if (staff.email_notifications_enabled && staff.email) {
    const sent = await sendStaffInviteEmail({
      to: staff.email,
      staffName: staff.name,
      managerName: staff.venue_contact_name,
      venueBrand: {
        name: staff.venue_name,
        logoUrl: staff.logo_url,
        accentColor: staff.accent_color,
        emailFooter: staff.email_footer,
      },
      inviteUrl,
    })
    emailStatus = sent ? 'sent' : 'failed'
  }

  return {
    status: 'invited' as const,
    invite_expires_at: expiresAt.toISOString(),
    email_status: emailStatus,
    invite_url: inviteUrl,
  }
}

export async function sendStaffPasscodeReset(req: NextRequest, staffId: number, venueId: number) {
  const token = crypto.randomBytes(32).toString('hex')
  const expiresAt = new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60 * 1000)
  await query(
    `UPDATE staff
     SET invite_token_hash=$1, invite_expires_at=$2
     WHERE id=$3 AND venue_id=$4`,
    [staffInviteTokenHash(token), expiresAt.toISOString(), staffId, venueId]
  )
  return `${getPublicAppUrl(req)}/staff/accept?token=${token}`
}
