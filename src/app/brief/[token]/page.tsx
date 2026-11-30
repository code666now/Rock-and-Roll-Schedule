import { notFound } from 'next/navigation'
import { query } from '@/lib/db'
import { ensureArtistMemorySchema } from '@/lib/artistMemorySchema'
import styles from './brief.module.css'

type Brief = {
  event_name: string
  event_date: string | Date
  event_time: string | null
  event_notes: string | null
  event_schedule: string | null
  public_event_description: string | null
  ticket_url: string | null
  ticket_price_note: string | null
  hospitality_notes: string | null
  venue_rules: string | null
  venue_name: string
  venue_address: string | null
  maps_url: string | null
  parking_instructions: string | null
  load_in_notes: string | null
  wifi_info: string | null
  green_room_notes: string | null
  venue_contact_name: string | null
  venue_contact_phone: string | null
  venue_contact_email: string | null
  accessibility_notes: string | null
  accent_color: string | null
  logo_url: string | null
}

function eventDate(value: string | Date) {
  const raw = value instanceof Date ? value.toISOString() : value
  return raw.split('T')[0]
}

function prettyDate(value: string | Date) {
  return new Date(eventDate(value) + 'T12:00:00').toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  })
}

function prettyTime(value: string | null) {
  if (!value) return ''
  const [hours = '0', minutes = '0'] = value.split(':')
  const date = new Date()
  date.setHours(Number(hours), Number(minutes), 0, 0)
  return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
}

function compactDateTime(dateValue: string, timeValue: string | null, fallbackHour: string) {
  const [year, month, day] = dateValue.split('-')
  const [hours = fallbackHour, minutes = '00'] = timeValue ? timeValue.split(':') : [fallbackHour, '00']
  return `${year}${month}${day}T${hours.padStart(2, '0')}${minutes.padStart(2, '0')}00`
}

function calendarUrl(brief: Brief) {
  const date = eventDate(brief.event_date)
  const start = compactDateTime(date, brief.event_time, '09')
  const endHour = brief.event_time ? String((Number(brief.event_time.split(':')[0]) + 4) % 24) + ':' + brief.event_time.split(':')[1] : '13:00'
  const end = compactDateTime(date, endHour, '13')
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: brief.event_name,
    dates: `${start}/${end}`,
    location: brief.venue_address || brief.venue_name,
    details: brief.event_notes || '',
  })
  return `https://calendar.google.com/calendar/render?${params.toString()}`
}

function Field({ label, children }: { label: string; children?: string | null }) {
  if (!children) return null
  return (
    <section className={styles.field}>
      <h2>{label}</h2>
      <p>{children}</p>
    </section>
  )
}

export default async function EventBriefPage({ params }: { params: { token: string } }) {
  await ensureArtistMemorySchema()

  const [brief] = await query<Brief>(`
    SELECT
      e.name AS event_name,
      e.date AS event_date,
      e.time AS event_time,
      e.notes AS event_notes,
      e.event_schedule,
      e.public_event_description,
      e.ticket_url,
      e.ticket_price_note,
      e.hospitality_notes,
      e.venue_rules,
      v.name AS venue_name,
      COALESCE(NULLIF(e.venue_address, ''), v.venue_address, v.address) AS venue_address,
      COALESCE(NULLIF(e.maps_url, ''), v.maps_url) AS maps_url,
      v.parking_instructions AS parking_instructions,
      v.default_load_in_notes AS load_in_notes,
      v.wifi_info AS wifi_info,
      v.green_room_notes AS green_room_notes,
      COALESCE(NULLIF(e.venue_contact_name, ''), v.venue_contact_name) AS venue_contact_name,
      COALESCE(NULLIF(e.venue_contact_phone, ''), v.venue_contact_phone) AS venue_contact_phone,
      COALESCE(NULLIF(e.venue_contact_email, ''), v.venue_contact_email, v.contact_email) AS venue_contact_email,
      v.accessibility_notes AS accessibility_notes,
      v.accent_color,
      v.logo_url
    FROM events e
    JOIN venues v ON v.id = e.venue_id
    WHERE e.brief_token=$1
  `, [params.token])

  if (!brief) notFound()
  const accent = brief.accent_color || '#c8f135'
  const time = prettyTime(brief.event_time)
  const contact = [brief.venue_contact_name, brief.venue_contact_phone, brief.venue_contact_email].filter(Boolean).join(' / ')

  return (
    <main className={styles.page} style={{ ['--brief-accent' as string]: accent }}>
      <article className={styles.shell}>
        <header className={styles.hero}>
          {brief.logo_url && <img src={brief.logo_url} alt="" className={styles.logo} />}
          <p>{brief.venue_name} Event Brief</p>
          <h1>{brief.event_name}</h1>
          <span>{prettyDate(brief.event_date)}{time ? ` • ${time}` : ''}</span>
        </header>

        <div className={styles.actions}>
          <a href={calendarUrl(brief)} target="_blank" rel="noreferrer">Add to Calendar</a>
          {brief.maps_url && <a href={brief.maps_url} target="_blank" rel="noreferrer">Get Directions</a>}
        </div>

        <div className={styles.grid}>
          <Field label="Venue">{brief.venue_name}</Field>
          <Field label="Description">{brief.public_event_description}</Field>
          <Field label="Event Schedule">{brief.event_schedule}</Field>
          <Field label="Tickets">{brief.ticket_url || brief.ticket_price_note}</Field>
          <Field label="Address">{brief.venue_address}</Field>
          <Field label="Load-In">{brief.load_in_notes}</Field>
          <Field label="Parking">{brief.parking_instructions}</Field>
          <Field label="Wi-Fi">{brief.wifi_info}</Field>
          <Field label="Green Room">{brief.green_room_notes}</Field>
          <Field label="Hospitality">{brief.hospitality_notes}</Field>
          <Field label="Venue Rules">{brief.venue_rules}</Field>
          <Field label="Contact">{contact}</Field>
          <Field label="Accessibility">{brief.accessibility_notes}</Field>
          <Field label="Event Notes">{brief.event_notes}</Field>
        </div>

        <section className={styles.attachments}>
          <h2>Attachments</h2>
          <p>Files, stage plots, menus, and production notes can be added here later.</p>
        </section>
      </article>
    </main>
  )
}
