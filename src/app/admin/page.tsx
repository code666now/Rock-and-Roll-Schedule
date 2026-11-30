'use client'
import { useEffect, useState, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import AppLogo from '@/components/AppLogo'
import { useToast } from '@/components/Toast'
import { useConfirm } from '@/components/ConfirmDialog'
import styles from './admin.module.css'

interface Venue {
  id: number
  name: string
  slug: string
  contact_email: string | null
  notes: string | null
  status: string
  plan: 'FULL_PRODUCT'
  trial_started_at: string | null
  trial_ends_at: string | null
  subscription_status: 'trialing' | 'active' | 'past_due' | 'canceled' | 'expired' | null
  subscribed_at: string | null
  logo_url: string | null
  accent_color: string | null
  email_footer: string | null
  last_login: string | null
  stripe_customer_id: string | null
  created_at: string
  event_count: number
  staff_count: number
}

interface DemoLead {
  id: number
  name: string
  email: string
  phone: string | null
  venue: string
  employee_count: string
  scheduling_method: string
  scheduling_method_other: string | null
  staff_types: string[]
  notes: string | null
  routing_decision: 'instant_booking' | 'manual_follow_up'
  lead_status: 'new' | 'contacted'
  contacted_at: string | null
  submitted_at: string
}

const EMPTY_FORM = {
  name: '',
  slug: '',
  password: '',
  contact_email: '',
  notes: '',
  logo_url: '',
  accent_color: '#c8f135',
  email_footer: '',
}

function timeAgo(date: string | null) {
  if (!date) return 'Never'
  const diff = Date.now() - new Date(date).getTime()
  const days = Math.floor(diff / 86400000)
  if (days === 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 30) return `${days}d ago`
  return new Date(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

function billingLabel(venue: Venue) {
  if (venue.subscription_status === 'active') return 'Subscribed'
  if (venue.subscription_status === 'past_due') return 'Past due'
  if (venue.subscription_status === 'canceled') return 'Canceled'
  if (venue.subscription_status === 'expired') return 'Expired'
  if (!venue.trial_ends_at) return '30-day trial'
  const end = new Date(venue.trial_ends_at).getTime()
  const days = Math.ceil((end - Date.now()) / 86400000)
  if (days <= 0) return 'Trial expired'
  return `${days}d trial left`
}

export default function AdminPage() {
  const [venues, setVenues]     = useState<Venue[]>([])
  const [form, setForm]         = useState(EMPTY_FORM)
  const [editing, setEditing]   = useState<number | null>(null)
  const [loading, setLoading]   = useState(false)
  const [leads, setLeads]       = useState<DemoLead[]>([])
  const { showToast } = useToast()
  const confirmAction = useConfirm()
  const [search, setSearch]     = useState('')
  const [filter, setFilter]     = useState<'all' | 'active' | 'inactive'>('all')
  const router = useRouter()

  const load = useCallback(async () => {
    const res = await fetch('/api/venues')
    if (res.status === 401) { router.push('/login?admin=1'); return }
    setVenues(await res.json())
  }, [router])

  const loadLeads = useCallback(async () => {
    const res = await fetch('/api/demo-leads/admin')
    if (res.status === 401) { router.push('/login?admin=1'); return }
    if (res.ok) setLeads(await res.json())
  }, [router])

  useEffect(() => { load(); loadLeads() }, [load, loadLeads])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    try {
      if (editing !== null) {
        const res = await fetch(`/api/venues/${editing}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(form),
        })
        if (!res.ok) { const d = await res.json(); showToast(d.error || 'Could not update venue', { variant: 'error' }); return }
        showToast('Venue updated')
        setEditing(null)
      } else {
        const res = await fetch('/api/venues', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(form),
        })
        if (!res.ok) { const d = await res.json(); showToast(d.error || 'Could not create venue', { variant: 'error' }); return }
        showToast(`${form.name} created`)
      }
      setForm(EMPTY_FORM)
      await load()
    } finally {
      setLoading(false)
    }
  }

  async function toggleStatus(v: Venue) {
    const newStatus = v.status === 'active' ? 'inactive' : 'active'
    await fetch(`/api/venues/${v.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: newStatus }),
    })
    await load()
    showToast(`${v.name} ${newStatus === 'active' ? 'activated' : 'deactivated'}`)
  }

  async function deleteVenue(v: Venue) {
    const confirmed = await confirmAction({
      title: `Delete ${v.name}?`,
      body: 'The venue and everything in it will be permanently deleted.',
      detail: 'All of their events, staff, and assignments are removed. This cannot be undone.',
      confirmLabel: 'Delete Venue',
    })
    if (!confirmed) return
    await fetch(`/api/venues/${v.id}`, { method: 'DELETE' })
    await load()
    showToast(`${v.name} deleted`)
  }

  async function markSubscribed(v: Venue) {
    const next = v.subscription_status === 'active' ? 'trialing' : 'active'
    const confirmed = await confirmAction({
      title: next === 'active' ? `Mark ${v.name} as subscribed?` : `Move ${v.name} back to trial?`,
      body: next === 'active'
        ? 'Use this when a payment happened outside the app or the webhook missed it.'
        : 'The venue returns to trial status and may hit the trial-ended lock.',
      confirmLabel: next === 'active' ? 'Mark Subscribed' : 'Back to Trial',
      tone: 'primary',
    })
    if (!confirmed) return
    const res = await fetch(`/api/venues/${v.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subscription_status: next }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      showToast(data.error || 'Could not update subscription', { variant: 'error' })
      return
    }
    await load()
    showToast(next === 'active' ? `${v.name} marked subscribed` : `${v.name} moved back to trial`)
  }

  async function extendTrial(v: Venue) {
    const confirmed = await confirmAction({
      title: `Give ${v.name} 30 more trial days?`,
      body: 'Their trial end date moves 30 days out from today or their current end date, whichever is later.',
      detail: 'Use this for promos and comps. For percentage discounts, create a promo code in Stripe — the checkout accepts them.',
      confirmLabel: 'Extend Trial +30d',
      tone: 'primary',
    })
    if (!confirmed) return
    const res = await fetch(`/api/venues/${v.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ extend_trial_days: 30 }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      showToast(data.error || 'Could not extend trial', { variant: 'error' })
      return
    }
    await load()
    showToast(`${v.name} trial extended 30 days`)
  }

  function startEdit(v: Venue) {
    setEditing(v.id)
    setForm({
      name: v.name,
      slug: v.slug,
      password: '',
      contact_email: v.contact_email || '',
      notes: v.notes || '',
      logo_url: v.logo_url || '',
      accent_color: v.accent_color || '#c8f135',
      email_footer: v.email_footer || '',
    })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function logout() {
    await fetch('/api/auth', { method: 'DELETE' })
    document.location.replace('/login')
  }

  async function setLeadStatus(lead: DemoLead, status: 'new' | 'contacted') {
    const res = await fetch(`/api/demo-leads/admin/${lead.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lead_status: status }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      showToast(data.error || 'Could not update lead', { variant: 'error' })
      return
    }
    await loadLeads()
    showToast(status === 'contacted' ? `${lead.name} marked contacted` : `${lead.name} moved back to new`)
  }

  const filtered = venues
    .filter(v => filter === 'all' || v.status === filter)
    .filter(v => !search || v.name.toLowerCase().includes(search.toLowerCase()) || v.slug.includes(search.toLowerCase()))

  const activeCount = venues.filter(v => v.status === 'active').length
  const totalEvents = venues.reduce((a, v) => a + Number(v.event_count), 0)
  const newLeads = leads.filter(lead => lead.lead_status === 'new').length

  return (
    <div className={styles.page}>
      <div className={styles.topbar}>
        <div className={styles.topbarLeft}>
          <span className={styles.logo}>
            <AppLogo className={styles.logoMark} imageClassName={styles.logoImage} alt="" />
            God Mode
          </span>
          <span className={styles.badge}>Super Admin</span>
        </div>
        <button className="btn btn-ghost" onClick={logout}>Sign Out</button>
      </div>

      {/* Stats */}
      <div className={styles.stats}>
        <div className={styles.stat}>
          <div className={styles.statNum}>{venues.length}</div>
          <div className={styles.statLabel}>Total Venues</div>
        </div>
        <div className={styles.stat}>
          <div className={styles.statNum}>{activeCount}</div>
          <div className={styles.statLabel}>Active</div>
        </div>
        <div className={styles.stat}>
          <div className={styles.statNum}>{totalEvents}</div>
          <div className={styles.statLabel}>Total Events</div>
        </div>
        <div className={styles.stat}>
          <div className={styles.statNum}>{newLeads}</div>
          <div className={styles.statLabel}>New Leads</div>
        </div>
      </div>

      <section className={styles.leadsPanel}>
        <div className={styles.leadsHeader}>
          <div>
            <h2 className={styles.sectionTitle}>Demo Leads ({leads.length})</h2>
            <p>New qualification requests from the Book Demo flow.</p>
          </div>
          <button className="btn btn-ghost" onClick={loadLeads}>Refresh</button>
        </div>

        {leads.length === 0 ? (
          <p className={styles.empty}>No demo leads yet.</p>
        ) : (
          <div className={styles.leadList}>
            {leads.map(lead => (
              <article key={lead.id} className={`${styles.leadCard} ${lead.lead_status === 'contacted' ? styles.leadContacted : ''}`}>
                <div className={styles.leadTop}>
                  <div>
                    <span className={styles.leadVenue}>{lead.venue}</span>
                    <strong>{lead.name}</strong>
                  </div>
                  <div className={styles.venueBadges}>
                    <span className={`${styles.routeBadge} ${lead.routing_decision === 'manual_follow_up' ? styles.manualRoute : ''}`}>
                      {lead.routing_decision === 'instant_booking' ? 'Instant Booking' : 'Manual Follow-Up'}
                    </span>
                    <span className={`badge ${lead.lead_status === 'new' ? 'badge-green' : ''}`}>{lead.lead_status}</span>
                  </div>
                </div>
                <div className={styles.leadMeta}>
                  <a href={`mailto:${lead.email}`}>{lead.email}</a>
                  {lead.phone && <a href={`tel:${lead.phone}`}>{lead.phone}</a>}
                  <span>{lead.employee_count} employees</span>
                  <span>{lead.scheduling_method_other || lead.scheduling_method}</span>
                  <span>{new Date(lead.submitted_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
                </div>
                <div className={styles.staffTags}>
                  {lead.staff_types.map(type => <span key={type}>{type}</span>)}
                </div>
                {lead.notes && <p className={styles.leadNotes}>{lead.notes}</p>}
                <div className={styles.leadActions}>
                  {lead.lead_status === 'new' ? (
                    <button className="btn btn-primary" onClick={() => setLeadStatus(lead, 'contacted')}>Mark Contacted</button>
                  ) : (
                    <button className="btn btn-ghost" onClick={() => setLeadStatus(lead, 'new')}>Reopen</button>
                  )}
                  <a className="btn btn-ghost" href={`mailto:${lead.email}?subject=RR Schedule demo for ${encodeURIComponent(lead.venue)}`}>
                    Email Lead
                  </a>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <div className={styles.grid}>
        {/* Form */}
        <div>
          <h2 className={styles.sectionTitle}>{editing !== null ? 'Edit Venue' : 'Add Venue'}</h2>
          <form onSubmit={submit} className={styles.form}>
            <div className="field">
              <label className="label">Venue Name *</label>
              <input
                placeholder="e.g. The Velvet Hollow"
                value={form.name}
                onChange={e => {
                  const name = e.target.value
                  setForm(f => ({
                    ...f,
                    name,
                    slug: editing === null ? name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '') : f.slug
                  }))
                }}
                required
              />
            </div>
            <div className="field">
              <label className="label">Venue ID (slug) *</label>
              <input
                placeholder="e.g. make-out-room"
                value={form.slug}
                onChange={e => setForm(f => ({ ...f, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') }))}
                required={editing === null}
                disabled={editing !== null}
              />
            </div>
            <div className="field">
              <label className="label">{editing !== null ? 'New Password (leave blank to keep)' : 'Password *'}</label>
              <input
                type="password"
                placeholder="••••••••"
                value={form.password}
                onChange={e => setForm(f => ({ ...f, password: e.target.value }))}
                required={editing === null}
              />
            </div>
            <div className={styles.billingNote}>
              <strong>One product</strong>
              <span>30-day full-access trial, then $99/month. All features included.</span>
            </div>
            <div className="field">
              <label className="label">Contact Email</label>
              <input
                type="email"
                placeholder="manager@venue.com"
                value={form.contact_email}
                onChange={e => setForm(f => ({ ...f, contact_email: e.target.value }))}
              />
            </div>
            <div className="field">
              <label className="label">Internal Notes</label>
              <textarea
                placeholder="e.g. comp account, needs onboarding..."
                value={form.notes}
                onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
              />
            </div>
            <div className={styles.brandBox}>
              <div className={styles.brandHeader}>Venue Personality</div>
              <div className="field">
                <label className="label">Logo URL</label>
                <input
                  placeholder="https://..."
                  value={form.logo_url}
                  onChange={e => setForm(f => ({ ...f, logo_url: e.target.value }))}
                />
                <small className={styles.helpText}>Use a public PNG, JPG, or WebP link from Google Drive, Dropbox, your website, or CDN. Square logos around 400x400px work best.</small>
              </div>
              <div className={styles.colorRow}>
                <div className="field">
                  <label className="label">Accent Color</label>
                  <input
                    value={form.accent_color}
                    onChange={e => setForm(f => ({ ...f, accent_color: e.target.value }))}
                    placeholder="#c8f135"
                  />
                </div>
                <input
                  className={styles.colorPicker}
                  type="color"
                  value={form.accent_color || '#c8f135'}
                  onChange={e => setForm(f => ({ ...f, accent_color: e.target.value }))}
                  aria-label="Pick accent color"
                />
              </div>
              <div className="field">
                <label className="label">Email Footer Line</label>
                <input
                  placeholder="e.g. See you at load-in."
                  value={form.email_footer}
                  onChange={e => setForm(f => ({ ...f, email_footer: e.target.value }))}
                />
              </div>
            <div className={styles.emailPreview}>
                {form.logo_url && <img src={form.logo_url} alt="" />}
                <span style={{ color: form.accent_color || '#c8f135' }}>{form.name || 'Venue'} Shifts</span>
                <small>{form.email_footer || 'Rock & Roll Schedule - Venue Staffing Made Simple'}</small>
              </div>
            </div>
            <div className={styles.formActions}>
              <button type="submit" className="btn btn-primary" disabled={loading}>
                {loading ? '…' : editing !== null ? 'Save Changes' : 'Create Venue'}
              </button>
              {editing !== null && (
                <button type="button" className="btn btn-ghost" onClick={() => { setEditing(null); setForm(EMPTY_FORM) }}>
                  Cancel
                </button>
              )}
            </div>
          </form>
        </div>

        {/* Venue list */}
        <div>
          <div className={styles.listHeader}>
            <h2 className={styles.sectionTitle}>Venues ({filtered.length})</h2>
            <div className={styles.filters}>
              <input
                className={styles.search}
                placeholder="Search…"
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
              <div className={styles.filterBtns}>
                {(['all','active','inactive'] as const).map(f => (
                  <button
                    key={f}
                    className={`${styles.filterBtn} ${filter === f ? styles.filterActive : ''}`}
                    onClick={() => setFilter(f)}
                  >{f}</button>
                ))}
              </div>
            </div>
          </div>

          {filtered.length === 0 ? (
            <p className={styles.empty}>No venues found.</p>
          ) : (
            <div className={styles.list}>
              {filtered.map(v => (
                <div key={v.id} className={`${styles.venueCard} ${v.status === 'inactive' ? styles.inactive : ''}`}>
                  <div className={styles.venueTop}>
                    <div className={styles.venueName}>{v.name}</div>
                    <div className={styles.venueBadges}>
                      <span className={styles.planBadge}>{billingLabel(v)}</span>
                      <span className={`badge ${v.status === 'active' ? 'badge-green' : ''}`}>{v.status}</span>
                    </div>
                  </div>
                  <div className={styles.venueMeta}>
                    <span className={styles.metaItem}>🔑 {v.slug}</span>
                    {v.contact_email && <span className={styles.metaItem}>✉ {v.contact_email}</span>}
                    {v.accent_color && <span className={styles.metaItem}>■ {v.accent_color}</span>}
                    <span className={styles.metaItem}>🗓 {Number(v.event_count)} events</span>
                    <span className={styles.metaItem}>👤 {Number(v.staff_count)} staff</span>
                    <span className={styles.metaItem}>🕐 Last login: {timeAgo(v.last_login)}</span>
                    <span className={styles.metaItem}>📅 Since: {new Date(v.created_at).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}</span>
                  </div>
                  {v.notes && <div className={styles.venueNotes}>{v.notes}</div>}
                  <div className={styles.venueActions}>
                    <button className="btn btn-ghost" onClick={() => startEdit(v)}>Edit</button>
                    <button className="btn btn-ghost" onClick={() => toggleStatus(v)}>
                      {v.status === 'active' ? 'Deactivate' : 'Activate'}
                    </button>
                    <button className="btn btn-ghost" onClick={() => markSubscribed(v)}>
                      {v.subscription_status === 'active' ? 'Back to Trial' : 'Mark Subscribed'}
                    </button>
                    {v.subscription_status !== 'active' && (
                      <button className="btn btn-ghost" onClick={() => extendTrial(v)}>
                        Extend Trial +30d
                      </button>
                    )}
                    <button className="btn btn-danger" onClick={() => deleteVenue(v)}>Delete</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

    </div>
  )
}
