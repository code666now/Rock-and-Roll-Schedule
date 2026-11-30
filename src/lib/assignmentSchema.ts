import { query } from './db'
export { displayBarSubRole, normalizeBarSubRole } from './barSubRoles'
export type { BarSubRole } from './barSubRoles'

export async function ensureAssignmentSubRoleSchema() {
  await query('ALTER TABLE staff ADD COLUMN IF NOT EXISTS sub_role VARCHAR(100)')
  await query('ALTER TABLE assignments ADD COLUMN IF NOT EXISTS sub_role VARCHAR(100)')
  await query('ALTER TABLE assignments DROP CONSTRAINT IF EXISTS assignments_event_id_role_key')
  await query('ALTER TABLE assignments DROP CONSTRAINT IF EXISTS assignments_staff_event_role_idx')
  await query(`
    CREATE UNIQUE INDEX IF NOT EXISTS assignments_staff_event_role_idx
      ON assignments(staff_id, event_id, role)
      WHERE staff_id IS NOT NULL
  `)
  await query(`
    CREATE INDEX IF NOT EXISTS assignments_event_role_sub_role_idx
      ON assignments(event_id, role, sub_role)
  `)
  await query(`
    UPDATE staff
       SET sub_role='bartender'
     WHERE role='bar_staff'
       AND LOWER(name) = ANY($1::text[])
  `, [
    ['tom sandoval', 'wren kim', 'dana reyes', 'priya nair', 'carlos mendez', 'sofia ruiz', 'jade washington'],
  ])
  await query(`
    UPDATE staff
       SET sub_role='bar_back'
     WHERE role='bar_staff'
       AND LOWER(name) = ANY($1::text[])
  `, [
    ['marco vega', 'eli torres', 'nadia osei'],
  ])
  await query(`
    UPDATE assignments a
       SET sub_role=s.sub_role
      FROM staff s
     WHERE s.id=a.staff_id
       AND a.role='bar_staff'
       AND a.sub_role IS NULL
       AND s.sub_role IS NOT NULL
  `)
}
