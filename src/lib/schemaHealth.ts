import { query } from './db'

type RequiredColumn = {
  table: string
  column: string
}

const REQUIRED_COLUMNS: RequiredColumn[] = [
  { table: 'venues', column: 'plan' },
  { table: 'venues', column: 'trial_started_at' },
  { table: 'venues', column: 'trial_ends_at' },
  { table: 'venues', column: 'subscription_status' },
  { table: 'venues', column: 'subscribed_at' },
  { table: 'venues', column: 'default_shift_roles' },
  { table: 'venues', column: 'city' },
  { table: 'venues', column: 'email_notifications_enabled' },
  { table: 'venues', column: 'assignment_emails_enabled' },
  { table: 'venues', column: 'reminder_emails_enabled' },
  { table: 'venues', column: 'batch_notify_threshold' },
  { table: 'venues', column: 'planning_mode_window_days' },
  { table: 'venues', column: 'planning_mode_min_events' },
  { table: 'venues', column: 'planning_mode_low_fill_percent' },
  { table: 'venues', column: 'planning_mode_complete_percent' },
  { table: 'venues', column: 'planning_complete_month' },
  { table: 'venues', column: 'event_source' },
  { table: 'venues', column: 'onboarding_completed_at' },
  { table: 'events', column: 'hidden_from_staffing' },
  { table: 'google_calendar_connections', column: 'import_mode' },
  { table: 'google_calendar_connections', column: 'last_change_checked_at' },
  { table: 'google_calendar_connections', column: 'last_change_check_status' },
  { table: 'google_calendar_connections', column: 'last_change_check_message' },
  { table: 'staff', column: 'status' },
  { table: 'staff', column: 'sub_role' },
  { table: 'staff', column: 'invite_token_hash' },
  { table: 'staff', column: 'invite_expires_at' },
  { table: 'assignments', column: 'sub_role' },
]

export type SchemaHealth = {
  ok: boolean
  missingColumns: string[]
}

export async function checkSchemaHealth(): Promise<SchemaHealth> {
  const rows = await query<{ table_name: string; column_name: string }>(
    `SELECT table_name, column_name
     FROM information_schema.columns
     WHERE table_schema='public'
       AND table_name = ANY($1::text[])`,
    [Array.from(new Set(REQUIRED_COLUMNS.map(item => item.table)))]
  )
  const existing = new Set(rows.map(row => `${row.table_name}.${row.column_name}`))
  const missingColumns = REQUIRED_COLUMNS
    .map(item => `${item.table}.${item.column}`)
    .filter(column => !existing.has(column))

  return {
    ok: missingColumns.length === 0,
    missingColumns,
  }
}
