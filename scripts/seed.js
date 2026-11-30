/**
 * Demo seed: one fictional venue with staff, a two-month show calendar,
 * recurring bar/door shifts and a realistic mix of filled and open roles.
 *
 * Every name, band and email address below is invented. Emails use the
 * reserved example.com domain so nothing can ever be delivered.
 *
 *   DATABASE_URL=postgres://localhost/rrs_demo npm run db:seed
 *
 * Manager login:  venue slug "velvet-hollow"
 * Staff login:    "riley.park@example.com"
 * Both use DEMO_PASSWORD (default "demo-password"). Local demo use only.
 */
const { Pool } = require('pg')
const bcrypt = require('bcryptjs')

const pool = new Pool({ connectionString: process.env.DATABASE_URL })
const DEMO_PASSWORD = process.env.DEMO_PASSWORD || 'demo-password'

const VENUE = {
  name: 'The Velvet Hollow',
  slug: 'velvet-hollow',
  city: 'Portland, OR',
  address: '100 Example Ave, Portland, OR',
}

// [name, role, sub_role]
const STAFF = [
  ['Riley Park', 'sound_engineer', null],
  ['Jonah Ellis', 'sound_engineer', null],
  ['Mara Quinn', 'sound_engineer', null],
  ['Theo Brandt', 'bar_staff', 'bartender'],
  ['Lena Ortiz', 'bar_staff', 'bartender'],
  ['Kai Morrow', 'bar_staff', 'bartender'],
  ['Ivy Chen', 'bar_staff', 'bar_back'],
  ['Omar Haddad', 'door_staff', null],
  ['Nina Sato', 'door_staff', null],
  ['Felix Grant', 'door_staff', null],
  ['Bea Lawson', 'security', null],
  ['Dmitri Vale', 'security', null],
]

// Fictional acts
const BANDS = [
  'Static Orchard', 'The Low Tides', 'Paper Lanterns', 'Velvet Static', 'Neon Harbor',
  'The Quiet Riots', 'Moth & Lantern', 'Copper Wolves', 'Saint Juniper', 'Midnight Ferry',
  'The Hollow Pines', 'Golden Hour Radio', 'Silver Thread', 'Dust Bowl Choir', 'Analog Hearts',
  'Western Static', 'Lucky Satellites', 'Blue Hour Band', 'Cedar & Smoke', 'The Night Owls Trio',
]
const NIGHTS = ['Soul Night', 'Indie Dance Party', 'Comedy Showcase', 'Open Decks', 'Karaoke Night']

// [staff name, role, weekday 0=Sun]
const STANDING = [
  ['Theo Brandt', 'bar_staff', 5], ['Theo Brandt', 'bar_staff', 6],
  ['Lena Ortiz', 'bar_staff', 4], ['Kai Morrow', 'bar_staff', 6],
  ['Ivy Chen', 'bar_staff', 5],
  ['Omar Haddad', 'door_staff', 5], ['Nina Sato', 'door_staff', 6],
  ['Felix Grant', 'door_staff', 4],
  ['Bea Lawson', 'security', 5], ['Bea Lawson', 'security', 6],
]

function isoDate(d) {
  return d.toISOString().slice(0, 10)
}

function emailFor(name) {
  return name.toLowerCase().replace(/[^a-z]+/g, '.') + '@example.com'
}

async function seed() {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const hash = await bcrypt.hash(DEMO_PASSWORD, 10)

    await client.query('DELETE FROM venues WHERE slug=$1', [VENUE.slug])
    const venue = (await client.query(
      `INSERT INTO venues
         (name, slug, password_hash, status, city, contact_email, venue_address,
          default_shift_roles, event_source, onboarding_completed_at, welcome_seen_at,
          email_notifications_enabled, venue_contact_name, venue_contact_email,
          parking_instructions, default_load_in_notes, green_room_notes,
          trial_started_at, trial_ends_at)
       VALUES ($1,$2,$3,'active',$4,'manager@example.com',$5,
          ARRAY['sound_engineer','bar_staff','door_staff','security'],'manual',NOW(),NOW(),
          false,'Sam Rivera','manager@example.com',
          'Street parking on Example Ave. Loading zone out front until 6pm.',
          'Load in through the side alley door. Stage is 16x12.',
          'Green room upstairs with water and a mirror.',
          NOW(), NOW() + INTERVAL '30 days')
       RETURNING id`,
      [VENUE.name, VENUE.slug, hash, VENUE.city, VENUE.address]
    )).rows[0]

    const staffIds = {}
    for (const [name, role, subRole] of STAFF) {
      const row = (await client.query(
        `INSERT INTO staff (venue_id, name, email, role, sub_role, password_hash, status, welcome_seen_at)
         VALUES ($1,$2,$3,$4,$5,$6,'active',NOW()) RETURNING id`,
        [venue.id, name, emailFor(name), role, subRole, hash]
      )).rows[0]
      staffIds[name] = { id: row.id, role, subRole }
    }

    for (const [name, role, day] of STANDING) {
      await client.query(
        `INSERT INTO standing_assignments (venue_id, staff_id, role, day_of_week, shift_start_time, shift_end_time)
         VALUES ($1,$2,$3,$4,'19:00','02:00')`,
        [venue.id, staffIds[name].id, role, day]
      )
    }

    // Shows Wed–Sun for this month and next. Past shows are fully staffed and
    // upcoming shows get progressively emptier, so the planner has work to show.
    const today = new Date()
    const start = new Date(Date.UTC(today.getFullYear(), today.getMonth(), 1))
    const end = new Date(Date.UTC(today.getFullYear(), today.getMonth() + 2, 1))
    const sound = ['Riley Park', 'Jonah Ellis', 'Mara Quinn']
    let n = 0
    let assignments = 0

    for (let d = new Date(start); d < end; d.setUTCDate(d.getUTCDate() + 1)) {
      const dow = d.getUTCDay()
      if (dow === 1 || dow === 2) continue
      const isWeekend = dow === 5 || dow === 6
      const name = dow === 0 || dow === 3
        ? NIGHTS[n % NIGHTS.length]
        : `${BANDS[n % BANDS.length]} + ${BANDS[(n + 7) % BANDS.length]}`
      const roles = isWeekend
        ? ['sound_engineer', 'bar_staff', 'door_staff', 'security']
        : ['sound_engineer', 'bar_staff', 'door_staff']
      const event = (await client.query(
        `INSERT INTO events (venue_id, name, date, time, staffing_roles, source, notes, event_schedule)
         VALUES ($1,$2,$3,$4,$5,'manual',$6,$7) RETURNING id`,
        [
          venue.id, name, isoDate(d), isWeekend ? '20:00' : '19:30', roles,
          'Fictional demo show.',
          'Doors 7:30 · Opener 8:15 · Headliner 9:30 · Curfew 11:30',
        ]
      )).rows[0]

      const daysOut = (d - today) / 86400000
      const fill = daysOut < 0 ? 1 : daysOut < 10 ? 0.8 : daysOut < 24 ? 0.5 : 0.25
      const pick = (k) => ((k * 9301 + 49297) % 233280) / 233280 < fill

      if (pick(n * 3 + 1)) {
        const engineer = sound[n % sound.length]
        await client.query(
          `INSERT INTO assignments (event_id, staff_id, venue_id, role) VALUES ($1,$2,$3,'sound_engineer')`,
          [event.id, staffIds[engineer].id, venue.id]
        )
        assignments++
      }
      for (const [staffName, role, day] of STANDING) {
        if (day !== dow || !roles.includes(role) || !pick(n * 7 + staffName.length)) continue
        await client.query(
          `INSERT INTO assignments (event_id, staff_id, venue_id, role, sub_role)
           VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
          [event.id, staffIds[staffName].id, venue.id, role, staffIds[staffName].subRole]
        )
        assignments++
      }
      n++
    }

    if (process.env.ADMIN_PASSWORD) {
      await client.query(
        `INSERT INTO venues (name, slug, password_hash, status) VALUES ('__admin__','__admin__',$1,'active')
         ON CONFLICT (slug) DO UPDATE SET password_hash=EXCLUDED.password_hash`,
        [await bcrypt.hash(process.env.ADMIN_PASSWORD, 10)]
      )
    }

    await client.query('COMMIT')
    console.log(`Seeded "${VENUE.name}": ${STAFF.length} staff, ${n} events, ${assignments} assignments.`)
    console.log(`Manager login: slug=${VENUE.slug}  ·  Staff login: ${emailFor('Riley Park')}`)
    console.log('Password: value of DEMO_PASSWORD (default "demo-password")')
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
    await pool.end()
  }
}

seed().catch(err => { console.error(err); process.exit(1) })
