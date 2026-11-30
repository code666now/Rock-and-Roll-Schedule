import { notFound } from 'next/navigation'
import { query } from '@/lib/db'
import { ensureVenueBriefColumn } from '@/lib/venueBrief'
import styles from '../../brief/[token]/brief.module.css'

type VenueBrief = {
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

function Field({ label, children }: { label: string; children?: string | null }) {
  if (!children) return null
  return (
    <section className={styles.field}>
      <h2>{label}</h2>
      <p>{children}</p>
    </section>
  )
}

export default async function VenueBriefPage({ params }: { params: { token: string } }) {
  await ensureVenueBriefColumn()
  const [brief] = await query<VenueBrief>(`
    SELECT
      v.name AS venue_name,
      COALESCE(v.venue_address, v.address) AS venue_address,
      v.maps_url,
      v.parking_instructions,
      v.default_load_in_notes AS load_in_notes,
      v.wifi_info,
      v.green_room_notes,
      v.venue_contact_name,
      v.venue_contact_phone,
      COALESCE(v.venue_contact_email, v.contact_email) AS venue_contact_email,
      v.accessibility_notes,
      v.accent_color,
      v.logo_url
    FROM venues v
    WHERE v.brief_token=$1
  `, [params.token])

  if (!brief) notFound()
  const accent = brief.accent_color || '#c8f135'
  const contact = [brief.venue_contact_name, brief.venue_contact_phone, brief.venue_contact_email].filter(Boolean).join(' / ')

  return (
    <main className={styles.page} style={{ ['--brief-accent' as string]: accent }}>
      <article className={styles.shell}>
        <header className={styles.hero}>
          {brief.logo_url && <img src={brief.logo_url} alt="" className={styles.logo} />}
          <p>Venue Brief</p>
          <h1>{brief.venue_name}</h1>
        </header>

        <div className={styles.actions}>
          {brief.maps_url && <a href={brief.maps_url} target="_blank" rel="noreferrer">Get Directions</a>}
        </div>

        <div className={styles.grid}>
          <Field label="Address">{brief.venue_address}</Field>
          <Field label="Load-In">{brief.load_in_notes}</Field>
          <Field label="Parking">{brief.parking_instructions}</Field>
          <Field label="Wi-Fi">{brief.wifi_info}</Field>
          <Field label="Green Room">{brief.green_room_notes}</Field>
          <Field label="Contact">{contact}</Field>
          <Field label="Accessibility">{brief.accessibility_notes}</Field>
        </div>
      </article>
    </main>
  )
}
