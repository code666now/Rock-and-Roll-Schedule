import { query } from './db'

export async function ensureDemoLeadsTable() {
  await query(`
    CREATE TABLE IF NOT EXISTS demo_leads (
      id SERIAL PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      email VARCHAR(255) NOT NULL,
      phone VARCHAR(100),
      venue VARCHAR(255) NOT NULL,
      employee_count VARCHAR(50) NOT NULL,
      scheduling_method VARCHAR(100) NOT NULL,
      scheduling_method_other TEXT,
      staff_types TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
      notes TEXT,
      routing_decision VARCHAR(80) NOT NULL,
      lead_status VARCHAR(50) NOT NULL DEFAULT 'new',
      contacted_at TIMESTAMPTZ,
      submitted_at TIMESTAMPTZ DEFAULT NOW()
    );
    ALTER TABLE demo_leads ADD COLUMN IF NOT EXISTS lead_status VARCHAR(50) NOT NULL DEFAULT 'new';
    ALTER TABLE demo_leads ADD COLUMN IF NOT EXISTS contacted_at TIMESTAMPTZ;
    CREATE INDEX IF NOT EXISTS demo_leads_submitted_at_idx
      ON demo_leads(submitted_at DESC);
    CREATE INDEX IF NOT EXISTS demo_leads_routing_decision_idx
      ON demo_leads(routing_decision, submitted_at DESC);
    CREATE INDEX IF NOT EXISTS demo_leads_status_idx
      ON demo_leads(lead_status, submitted_at DESC);
  `)
}
