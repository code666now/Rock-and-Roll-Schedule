import { query } from './db'

let schemaReady = false

export async function ensureNotificationTrackingSchema() {
  if (schemaReady) return
  await query('ALTER TABLE assignments ADD COLUMN IF NOT EXISTS notification_sent_at TIMESTAMPTZ')
  await query('ALTER TABLE assignments ADD COLUMN IF NOT EXISTS notification_status VARCHAR(20)')
  schemaReady = true
}

export async function recordAssignmentNotification(assignmentIds: number[], status: 'sent' | 'failed') {
  if (!assignmentIds.length) return
  await ensureNotificationTrackingSchema()
  if (status === 'sent') {
    await query(
      `UPDATE assignments
          SET notification_sent = true, notification_sent_at = NOW(), notification_status = 'sent'
        WHERE id = ANY($1::int[])`,
      [assignmentIds]
    )
  } else {
    await query(
      `UPDATE assignments
          SET notification_status = 'failed'
        WHERE id = ANY($1::int[])`,
      [assignmentIds]
    )
  }
}
