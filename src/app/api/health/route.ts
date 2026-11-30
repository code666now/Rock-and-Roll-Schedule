import { NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { checkSchemaHealth } from '@/lib/schemaHealth'
import { ensureEventStaffingRolesColumn } from '@/lib/eventStaffing'
import { ensureAssignmentSubRoleSchema } from '@/lib/assignmentSchema'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    await query('SELECT 1')
    await ensureEventStaffingRolesColumn()
    await ensureAssignmentSubRoleSchema()
    await query('ALTER TABLE venues ADD COLUMN IF NOT EXISTS batch_notify_threshold INTEGER NOT NULL DEFAULT 5')
    await query('ALTER TABLE venues ADD COLUMN IF NOT EXISTS planning_mode_window_days INTEGER NOT NULL DEFAULT 7')
    await query('ALTER TABLE venues ADD COLUMN IF NOT EXISTS planning_mode_min_events INTEGER NOT NULL DEFAULT 5')
    await query('ALTER TABLE venues ADD COLUMN IF NOT EXISTS planning_mode_low_fill_percent INTEGER NOT NULL DEFAULT 20')
    await query('ALTER TABLE venues ADD COLUMN IF NOT EXISTS planning_mode_complete_percent INTEGER NOT NULL DEFAULT 80')
    await query('ALTER TABLE venues ADD COLUMN IF NOT EXISTS planning_complete_month VARCHAR(7)')
    const schema = await checkSchemaHealth()
    return NextResponse.json(
      {
        ok: schema.ok,
        database: 'ok',
        schema: schema.ok ? 'ok' : 'missing_migrations',
        missing_columns: schema.missingColumns,
      },
      { status: schema.ok ? 200 : 503 }
    )
  } catch (e) {
    console.error('Health check failed:', e)
    return NextResponse.json({ ok: false, database: 'error', schema: 'unknown' }, { status: 503 })
  }
}
