const { Pool } = require('pg')

const pool = new Pool({ connectionString: process.env.DATABASE_URL })

async function migrate() {
  const client = await pool.connect()
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS venues (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        slug VARCHAR(100) NOT NULL UNIQUE,
        password_hash VARCHAR(255) NOT NULL,
        reminder_hour INTEGER DEFAULT 10,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );

      ALTER TABLE venues ADD COLUMN IF NOT EXISTS contact_email VARCHAR(255);
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS city VARCHAR(255);
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS notes TEXT;
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS status VARCHAR(50) NOT NULL DEFAULT 'active';
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS plan VARCHAR(50) NOT NULL DEFAULT 'FULL_PRODUCT';
      ALTER TABLE venues ALTER COLUMN plan SET DEFAULT 'FULL_PRODUCT';
      UPDATE venues SET plan='FULL_PRODUCT' WHERE plan IS DISTINCT FROM 'FULL_PRODUCT';
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS trial_started_at TIMESTAMPTZ;
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS trial_ends_at TIMESTAMPTZ;
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS subscription_status VARCHAR(50) NOT NULL DEFAULT 'trialing';
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS subscribed_at TIMESTAMPTZ;
      UPDATE venues
      SET trial_started_at=COALESCE(trial_started_at, NOW()),
          trial_ends_at=COALESCE(trial_ends_at, NOW() + INTERVAL '30 days')
      WHERE slug != '__admin__';
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS last_login TIMESTAMPTZ;
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS stripe_customer_id VARCHAR(255);
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS welcome_seen_at TIMESTAMPTZ;
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS address TEXT;
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS email_notifications_enabled BOOLEAN NOT NULL DEFAULT TRUE;
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS assignment_emails_enabled BOOLEAN NOT NULL DEFAULT TRUE;
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS reminder_emails_enabled BOOLEAN NOT NULL DEFAULT TRUE;
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS reminder_hours_before INTEGER NOT NULL DEFAULT 24;
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS batch_notify_threshold INTEGER NOT NULL DEFAULT 5;
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS planning_mode_window_days INTEGER NOT NULL DEFAULT 7;
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS planning_mode_min_events INTEGER NOT NULL DEFAULT 5;
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS planning_mode_low_fill_percent INTEGER NOT NULL DEFAULT 20;
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS planning_mode_complete_percent INTEGER NOT NULL DEFAULT 80;
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS planning_complete_month VARCHAR(7);
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS default_shift_roles TEXT[] NOT NULL DEFAULT ARRAY['sound_engineer'];
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS event_source VARCHAR(50);
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS onboarding_completed_at TIMESTAMPTZ;
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS logo_url TEXT;
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS accent_color VARCHAR(7) NOT NULL DEFAULT '#c8f135';
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS email_footer TEXT;
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS venue_address TEXT;
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS maps_url TEXT;
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS parking_instructions TEXT;
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS default_load_in_notes TEXT;
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS wifi_info TEXT;
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS green_room_notes TEXT;
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS venue_contact_name VARCHAR(255);
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS venue_contact_phone VARCHAR(100);
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS venue_contact_email VARCHAR(255);
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS accessibility_notes TEXT;
      ALTER TABLE venues ADD COLUMN IF NOT EXISTS brief_token VARCHAR(255);

      CREATE TABLE IF NOT EXISTS staff (
        id SERIAL PRIMARY KEY,
        venue_id INTEGER REFERENCES venues(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        email VARCHAR(255) NOT NULL,
        role VARCHAR(100) NOT NULL DEFAULT 'sound_engineer',
        password_hash VARCHAR(255),
        invite_token_hash VARCHAR(255),
        invite_expires_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE(venue_id, email)
      );
      ALTER TABLE staff ADD COLUMN IF NOT EXISTS invite_token_hash VARCHAR(255);
      ALTER TABLE staff ADD COLUMN IF NOT EXISTS invite_expires_at TIMESTAMPTZ;
      ALTER TABLE staff ADD COLUMN IF NOT EXISTS status VARCHAR(50) NOT NULL DEFAULT 'active';
      ALTER TABLE staff ADD COLUMN IF NOT EXISTS sub_role VARCHAR(100);
      ALTER TABLE staff ADD COLUMN IF NOT EXISTS skip_standing_prompt BOOLEAN DEFAULT FALSE;
      ALTER TABLE staff ADD COLUMN IF NOT EXISTS standing_prompted_roles TEXT[] DEFAULT '{}';
      ALTER TABLE staff ADD COLUMN IF NOT EXISTS welcome_seen_at TIMESTAMPTZ;
      ALTER TABLE staff ALTER COLUMN email DROP NOT NULL;
      ALTER TABLE staff DROP CONSTRAINT IF EXISTS staff_email_key;
      ALTER TABLE staff DROP CONSTRAINT IF EXISTS staff_venue_id_email_key;
      CREATE UNIQUE INDEX IF NOT EXISTS staff_active_email_unique_idx
        ON staff(venue_id, LOWER(email))
        WHERE email IS NOT NULL AND password_hash IS NOT NULL AND COALESCE(status, 'not_activated') = 'active';

      CREATE TABLE IF NOT EXISTS staff_magic_tokens (
        id SERIAL PRIMARY KEY,
        staff_id INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
        venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
        token_hash VARCHAR(255) NOT NULL UNIQUE,
        expires_at TIMESTAMPTZ NOT NULL,
        used_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS staff_magic_tokens_staff_idx
        ON staff_magic_tokens(staff_id, expires_at);

      CREATE TABLE IF NOT EXISTS auth_sessions (
        id UUID PRIMARY KEY,
        actor_type VARCHAR(30) NOT NULL,
        actor_id INTEGER NOT NULL,
        venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
        token_hash VARCHAR(255) NOT NULL UNIQUE,
        expires_at TIMESTAMPTZ NOT NULL,
        last_used_at TIMESTAMPTZ,
        revoked_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS auth_sessions_actor_idx
        ON auth_sessions(actor_type, actor_id, expires_at);
      CREATE INDEX IF NOT EXISTS auth_sessions_venue_idx
        ON auth_sessions(venue_id, expires_at);

      CREATE TABLE IF NOT EXISTS events (
        id SERIAL PRIMARY KEY,
        venue_id INTEGER REFERENCES venues(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        date DATE NOT NULL,
        time TIME,
        notes TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      ALTER TABLE events ADD COLUMN IF NOT EXISTS venue_address TEXT;
      ALTER TABLE events ADD COLUMN IF NOT EXISTS maps_url TEXT;
      ALTER TABLE events ADD COLUMN IF NOT EXISTS parking_instructions TEXT;
      ALTER TABLE events ADD COLUMN IF NOT EXISTS load_in_notes TEXT;
      ALTER TABLE events ADD COLUMN IF NOT EXISTS wifi_info TEXT;
      ALTER TABLE events ADD COLUMN IF NOT EXISTS green_room_notes TEXT;
      ALTER TABLE events ADD COLUMN IF NOT EXISTS venue_contact_name VARCHAR(255);
      ALTER TABLE events ADD COLUMN IF NOT EXISTS venue_contact_phone VARCHAR(100);
      ALTER TABLE events ADD COLUMN IF NOT EXISTS venue_contact_email VARCHAR(255);
      ALTER TABLE events ADD COLUMN IF NOT EXISTS accessibility_notes TEXT;
      ALTER TABLE events ADD COLUMN IF NOT EXISTS brief_token VARCHAR(255);
      ALTER TABLE events ADD COLUMN IF NOT EXISTS promoter_email VARCHAR(255);
      ALTER TABLE events ADD COLUMN IF NOT EXISTS band_contact_email VARCHAR(255);
      ALTER TABLE events ADD COLUMN IF NOT EXISTS event_schedule TEXT;
      ALTER TABLE events ADD COLUMN IF NOT EXISTS public_event_description TEXT;
      ALTER TABLE events ADD COLUMN IF NOT EXISTS ticket_url TEXT;
      ALTER TABLE events ADD COLUMN IF NOT EXISTS ticket_price_note TEXT;
      ALTER TABLE events ADD COLUMN IF NOT EXISTS hospitality_notes TEXT;
      ALTER TABLE events ADD COLUMN IF NOT EXISTS venue_rules TEXT;
      DROP INDEX IF EXISTS events_promoter_token_idx;
      ALTER TABLE events DROP COLUMN IF EXISTS promoter_id;
      ALTER TABLE events DROP COLUMN IF EXISTS promoter_token;
      ALTER TABLE events DROP COLUMN IF EXISTS promoter_token_created_at;
      ALTER TABLE events DROP COLUMN IF EXISTS promoter_token_revoked_at;
      ALTER TABLE events DROP COLUMN IF EXISTS promoter_confirmation_sent_at;
      ALTER TABLE events DROP COLUMN IF EXISTS promoter_updated_at;
      ALTER TABLE events DROP COLUMN IF EXISTS promoter_ready_at;
      ALTER TABLE events DROP COLUMN IF EXISTS promoter_reviewed_at;
      ALTER TABLE events DROP COLUMN IF EXISTS promoter_review_status;
      DROP TABLE IF EXISTS promoters;
      ALTER TABLE events ADD COLUMN IF NOT EXISTS source VARCHAR(100) NOT NULL DEFAULT 'manual';
      ALTER TABLE events ADD COLUMN IF NOT EXISTS google_calendar_id TEXT;
      ALTER TABLE events ADD COLUMN IF NOT EXISTS google_event_id TEXT;
      ALTER TABLE events ADD COLUMN IF NOT EXISTS google_event_etag TEXT;
      ALTER TABLE events ADD COLUMN IF NOT EXISTS google_sync_status VARCHAR(50) NOT NULL DEFAULT 'current';
      ALTER TABLE events ADD COLUMN IF NOT EXISTS google_sync_status_updated_at TIMESTAMPTZ;
      ALTER TABLE events ADD COLUMN IF NOT EXISTS staffing_roles TEXT[];
      ALTER TABLE events ADD COLUMN IF NOT EXISTS hidden_from_staffing BOOLEAN NOT NULL DEFAULT false;
      ALTER TABLE events ADD COLUMN IF NOT EXISTS bar_notes TEXT;
      ALTER TABLE events ADD COLUMN IF NOT EXISTS door_notes TEXT;
      ALTER TABLE events ADD COLUMN IF NOT EXISTS assistant_prep_notes TEXT;
      ALTER TABLE events ADD COLUMN IF NOT EXISTS engineer_notes TEXT;
      ALTER TABLE events ADD COLUMN IF NOT EXISTS estimated_setup TEXT;
      ALTER TABLE events ADD COLUMN IF NOT EXISTS prep_confidence VARCHAR(20) NOT NULL DEFAULT 'medium';
      CREATE UNIQUE INDEX IF NOT EXISTS events_brief_token_idx ON events(brief_token) WHERE brief_token IS NOT NULL;
      CREATE UNIQUE INDEX IF NOT EXISTS venues_brief_token_idx ON venues(brief_token) WHERE brief_token IS NOT NULL;
      CREATE UNIQUE INDEX IF NOT EXISTS events_google_source_idx
        ON events(venue_id, google_calendar_id, google_event_id)
        WHERE google_event_id IS NOT NULL;
      UPDATE venues
      SET event_source='undecided',
          onboarding_completed_at=COALESCE(onboarding_completed_at, NOW())
      WHERE event_source IS NULL
        AND slug != '__admin__'
        AND EXISTS (SELECT 1 FROM events WHERE events.venue_id=venues.id);

      CREATE TABLE IF NOT EXISTS artists (
        id SERIAL PRIMARY KEY,
        venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        aliases TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
        instagram_handle VARCHAR(255),
        tiktok_url TEXT,
        spotify_url TEXT,
        bandcamp_url TEXT,
        website_url TEXT,
        usual_setup TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS artists_venue_lower_name_idx
        ON artists(venue_id, LOWER(name));
      ALTER TABLE artists ADD COLUMN IF NOT EXISTS instagram_handle VARCHAR(255);
      ALTER TABLE artists ADD COLUMN IF NOT EXISTS tiktok_url TEXT;
      ALTER TABLE artists ADD COLUMN IF NOT EXISTS spotify_url TEXT;
      ALTER TABLE artists ADD COLUMN IF NOT EXISTS bandcamp_url TEXT;
      ALTER TABLE artists ADD COLUMN IF NOT EXISTS website_url TEXT;

      CREATE TABLE IF NOT EXISTS event_artists (
        id SERIAL PRIMARY KEY,
        event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
        artist_id INTEGER NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE(event_id, artist_id)
      );

      CREATE TABLE IF NOT EXISTS event_prep_notes (
        id SERIAL PRIMARY KEY,
        event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
        venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
        staff_id INTEGER REFERENCES staff(id) ON DELETE SET NULL,
        note_type VARCHAR(50) NOT NULL DEFAULT 'engineer',
        body TEXT NOT NULL,
        confidence VARCHAR(20),
        created_by VARCHAR(255),
        created_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS artist_notes (
        id SERIAL PRIMARY KEY,
        artist_id INTEGER NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
        venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
        body TEXT NOT NULL,
        source_event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
        created_by VARCHAR(255),
        created_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS google_calendar_connections (
        id SERIAL PRIMARY KEY,
        venue_id INTEGER NOT NULL UNIQUE REFERENCES venues(id) ON DELETE CASCADE,
        google_account_email VARCHAR(255),
        access_token_encrypted TEXT NOT NULL,
        refresh_token_encrypted TEXT,
        token_expires_at TIMESTAMPTZ,
        selected_calendar_id TEXT,
        selected_calendar_summary TEXT,
        last_change_checked_at TIMESTAMPTZ,
        last_change_check_status VARCHAR(50),
        last_change_check_message TEXT,
        import_mode VARCHAR(50),
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      ALTER TABLE google_calendar_connections ADD COLUMN IF NOT EXISTS last_change_checked_at TIMESTAMPTZ;
      ALTER TABLE google_calendar_connections ADD COLUMN IF NOT EXISTS last_change_check_status VARCHAR(50);
      ALTER TABLE google_calendar_connections ADD COLUMN IF NOT EXISTS last_change_check_message TEXT;
      ALTER TABLE google_calendar_connections ADD COLUMN IF NOT EXISTS import_mode VARCHAR(50);

      CREATE TABLE IF NOT EXISTS google_imported_events (
        id SERIAL PRIMARY KEY,
        venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
        google_calendar_id TEXT NOT NULL,
        google_event_id TEXT NOT NULL,
        google_event_etag TEXT,
        title TEXT NOT NULL,
        description TEXT,
        location TEXT,
        google_status VARCHAR(100),
        start_at TIMESTAMPTZ,
        end_at TIMESTAMPTZ,
        all_day BOOLEAN NOT NULL DEFAULT FALSE,
        import_status VARCHAR(50) NOT NULL DEFAULT 'pending',
        rrs_event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
        raw_json JSONB,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE(venue_id, google_calendar_id, google_event_id)
      );

      CREATE TABLE IF NOT EXISTS google_event_changes (
        id SERIAL PRIMARY KEY,
        venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
        event_id INTEGER REFERENCES events(id) ON DELETE CASCADE,
        google_imported_event_id INTEGER REFERENCES google_imported_events(id) ON DELETE SET NULL,
        google_calendar_id TEXT NOT NULL,
        google_event_id TEXT NOT NULL,
        change_type VARCHAR(50) NOT NULL,
        summary TEXT NOT NULL,
        status VARCHAR(50) NOT NULL DEFAULT 'pending',
        local_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
        google_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
        diffs JSONB NOT NULL DEFAULT '[]'::jsonb,
        resolution VARCHAR(50),
        notified_count INTEGER NOT NULL DEFAULT 0,
        detected_at TIMESTAMPTZ DEFAULT NOW(),
        resolved_at TIMESTAMPTZ,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS google_event_changes_venue_status_idx
        ON google_event_changes(venue_id, status, detected_at DESC);
      CREATE UNIQUE INDEX IF NOT EXISTS google_event_changes_pending_unique_idx
        ON google_event_changes(venue_id, google_calendar_id, google_event_id, change_type)
        WHERE status='pending';

      CREATE TABLE IF NOT EXISTS google_synced_months (
        id SERIAL PRIMARY KEY,
        venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
        google_calendar_id TEXT NOT NULL,
        month_value VARCHAR(7) NOT NULL,
        synced_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE(venue_id, google_calendar_id, month_value)
      );

      CREATE TABLE IF NOT EXISTS assignments (
        id SERIAL PRIMARY KEY,
        event_id INTEGER REFERENCES events(id) ON DELETE CASCADE,
        staff_id INTEGER REFERENCES staff(id) ON DELETE SET NULL,
        venue_id INTEGER REFERENCES venues(id) ON DELETE CASCADE,
        role VARCHAR(100) NOT NULL DEFAULT 'sound_engineer',
        sub_role VARCHAR(100),
        notification_sent BOOLEAN DEFAULT FALSE,
        reminder_sent_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );

      ALTER TABLE assignments ADD COLUMN IF NOT EXISTS reminder_sent_at TIMESTAMPTZ;
      ALTER TABLE assignments ADD COLUMN IF NOT EXISTS sub_role VARCHAR(100);
      ALTER TABLE assignments ADD COLUMN IF NOT EXISTS notification_sent_at TIMESTAMPTZ;
      ALTER TABLE assignments ADD COLUMN IF NOT EXISTS notification_status VARCHAR(20);
      ALTER TABLE assignments DROP CONSTRAINT IF EXISTS assignments_event_id_role_key;
      CREATE UNIQUE INDEX IF NOT EXISTS assignments_staff_event_role_idx
        ON assignments(staff_id, event_id, role)
        WHERE staff_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS assignments_event_role_sub_role_idx
        ON assignments(event_id, role, sub_role);

      CREATE TABLE IF NOT EXISTS standing_assignments (
        id SERIAL PRIMARY KEY,
        venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
        staff_id INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
        role VARCHAR(100) NOT NULL,
        day_of_week INTEGER NOT NULL CHECK (day_of_week >= 0 AND day_of_week <= 6),
        shift_start_time TIME,
        shift_end_time TIME,
        active_from DATE,
        active_until DATE,
        created_by INTEGER,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      ALTER TABLE standing_assignments ADD COLUMN IF NOT EXISTS shift_start_time TIME;
      ALTER TABLE standing_assignments ADD COLUMN IF NOT EXISTS shift_end_time TIME;
      CREATE INDEX IF NOT EXISTS standing_assignments_venue_day_idx
        ON standing_assignments(venue_id, day_of_week, role);
      CREATE INDEX IF NOT EXISTS standing_assignments_staff_idx
        ON standing_assignments(venue_id, staff_id);

      CREATE TABLE IF NOT EXISTS shift_requests (
        id SERIAL PRIMARY KEY,
        shift_id INTEGER REFERENCES events(id) ON DELETE CASCADE,
        staff_id INTEGER REFERENCES staff(id) ON DELETE CASCADE,
        venue_id INTEGER REFERENCES venues(id) ON DELETE CASCADE,
        role VARCHAR(100) NOT NULL DEFAULT 'sound_engineer',
        status VARCHAR(50) NOT NULL DEFAULT 'requested',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE(shift_id, staff_id, role)
      );

      CREATE TABLE IF NOT EXISTS coverage_requests (
        id SERIAL PRIMARY KEY,
        assignment_id INTEGER REFERENCES assignments(id) ON DELETE SET NULL,
        event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
        venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
        role VARCHAR(100) NOT NULL DEFAULT 'sound_engineer',
        original_staff_id INTEGER REFERENCES staff(id) ON DELETE SET NULL,
        note TEXT,
        status VARCHAR(50) NOT NULL DEFAULT 'coverage_needed',
        approved_volunteer_staff_id INTEGER REFERENCES staff(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW(),
        resolved_at TIMESTAMPTZ
      );
      CREATE UNIQUE INDEX IF NOT EXISTS coverage_requests_open_assignment_idx
        ON coverage_requests(assignment_id)
        WHERE status='coverage_needed' AND assignment_id IS NOT NULL;

      CREATE TABLE IF NOT EXISTS coverage_volunteers (
        id SERIAL PRIMARY KEY,
        coverage_request_id INTEGER NOT NULL REFERENCES coverage_requests(id) ON DELETE CASCADE,
        staff_id INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
        venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
        note TEXT,
        status VARCHAR(50) NOT NULL DEFAULT 'volunteer',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE(coverage_request_id, staff_id)
      );

      CREATE TABLE IF NOT EXISTS event_activity (
        id SERIAL PRIMARY KEY,
        venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
        event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
        actor_type VARCHAR(30) NOT NULL DEFAULT 'admin',
        actor_id INTEGER,
        activity_type VARCHAR(80) NOT NULL,
        message TEXT NOT NULL,
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS event_activity_event_idx
        ON event_activity(venue_id, event_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS event_notes (
        id SERIAL PRIMARY KEY,
        venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
        event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
        author_type VARCHAR(30) NOT NULL DEFAULT 'admin',
        author_id INTEGER,
        body TEXT NOT NULL,
        visibility VARCHAR(30) NOT NULL DEFAULT 'shared',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS event_notes_event_idx
        ON event_notes(venue_id, event_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS event_announcements (
        id SERIAL PRIMARY KEY,
        venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
        event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
        author_type VARCHAR(30) NOT NULL DEFAULT 'admin',
        author_id INTEGER,
        title VARCHAR(255),
        body TEXT NOT NULL,
        audience VARCHAR(30) NOT NULL DEFAULT 'internal',
        email_sent_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS event_announcements_event_idx
        ON event_announcements(venue_id, event_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS event_updates (
        id SERIAL PRIMARY KEY,
        venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
        event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
        author_type VARCHAR(30) NOT NULL DEFAULT 'admin',
        author_id INTEGER,
        category VARCHAR(50) NOT NULL,
        message TEXT NOT NULL,
        target_scope VARCHAR(30) NOT NULL DEFAULT 'roles',
        target_roles TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
        notify BOOLEAN NOT NULL DEFAULT FALSE,
        notified_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS event_updates_event_idx
        ON event_updates(venue_id, event_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS event_updates_roles_idx
        ON event_updates USING GIN(target_roles);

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
    console.log('✅ Migration complete')
  } finally {
    client.release()
    await pool.end()
  }
}

migrate().catch(err => { console.error(err); process.exit(1) })
