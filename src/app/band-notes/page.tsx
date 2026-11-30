'use client'
import { useEffect, useRef, useState } from 'react'
import Nav from '@/components/Nav'
import { useToast } from '@/components/Toast'
import styles from './band-notes.module.css'

type ArtistResult = {
  id: number
  name: string
  aliases: string[]
  usual_setup: string | null
  last_seen_date: string | null
  note_count: number
  past_event_count: number
}

function fmtDate(value: string | null) {
  if (!value) return 'Never'
  return new Date(value.split('T')[0] + 'T12:00:00').toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

function fmtShortDate(value: string | null) {
  if (!value) return 'Never'
  return new Date(value.split('T')[0] + 'T12:00:00').toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  })
}

function memoryStatus(artist: ArtistResult) {
  if (artist.usual_setup?.trim()) return { label: 'Setup Saved', tone: 'saved' }
  if ((artist.note_count || 0) > 0) return { label: 'Notes Only', tone: 'notes' }
  return { label: 'No Memory', tone: 'empty' }
}

export default function BandNotesPage() {
  const [query, setQuery] = useState('')
  const [artists, setArtists] = useState<ArtistResult[]>([])
  const [loading, setLoading] = useState(true)
  const [canEdit, setCanEdit] = useState(false)
  const [draftSetups, setDraftSetups] = useState<Record<number, string>>({})
  const [saving, setSaving] = useState<Record<number, boolean>>({})
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const { showToast } = useToast()
  const setupRef = useRef<HTMLTextAreaElement | null>(null)

  useEffect(() => {
    fetch('/api/me')
      .then(res => setCanEdit(res.ok))
      .catch(() => setCanEdit(false))
  }, [])

  useEffect(() => {
    const timer = setTimeout(async () => {
      setLoading(true)
      const res = await fetch('/api/artists?q=' + encodeURIComponent(query))
      if (res.status === 401) {
        document.location.replace('/login')
        return
      }
      const data = await res.json()
      const list = Array.isArray(data) ? data : []
      setArtists(list)
      setSelectedId(current => list.some(artist => artist.id === current) ? current : list[0]?.id ?? null)
      setLoading(false)
    }, 180)
    return () => clearTimeout(timer)
  }, [query])

  async function saveSetup(artist: ArtistResult) {
    setSaving(current => ({ ...current, [artist.id]: true }))
    const res = await fetch('/api/artists', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: artist.name,
        aliases: artist.aliases || [],
        usual_setup: draftSetups[artist.id] ?? artist.usual_setup ?? '',
      }),
    })
    if (res.ok) {
      const updated = await res.json()
      setArtists(current => current.map(item => item.id === artist.id ? { ...item, usual_setup: updated.usual_setup || null } : item))
      showToast('Setup saved')
    } else {
      showToast('Could not save setup', { variant: 'error' })
    }
    setSaving(current => ({ ...current, [artist.id]: false }))
  }

  async function reuseSetup(artist: ArtistResult) {
    if (!artist.usual_setup?.trim()) {
      setupRef.current?.focus()
      showToast('Create a reusable setup first.', { variant: 'warning' })
      return
    }

    try {
      await navigator.clipboard.writeText(artist.usual_setup)
      showToast('Reusable setup copied.')
    } catch {
      showToast('Reusable setup ready to copy.', { variant: 'info' })
    }
  }

  const selectedArtist = artists.find(artist => artist.id === selectedId) || null
  const selectedStatus = selectedArtist ? memoryStatus(selectedArtist) : null

  return (
    <>
      {canEdit ? (
        <Nav />
      ) : (
        <nav className={styles.staffNav}>
          <span>Artist Memory</span>
          <a href="/my-shifts">My Shifts</a>
        </nav>
      )}
      <main className={styles.main}>
        <div className={styles.memoryLayout}>
          <aside className={styles.artistPane}>
            <div className={styles.header}>
              <div>
                <h1>Artist Memory</h1>
                <p>Reusable artist memory, setup notes, and past show context.</p>
              </div>
            </div>
            <input
              className={styles.search}
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Search artists, setups, notes, past events..."
              autoFocus
            />

            {loading ? (
              <div className="skeleton-stack" aria-hidden="true">
                {[0, 1, 2, 3].map(i => (
                  <div key={i} className="skeleton-card">
                    <div className="skeleton skeleton-line skeleton-line-mid" />
                    <div className="skeleton skeleton-line skeleton-line-narrow" />
                  </div>
                ))}
              </div>
            ) : artists.length === 0 ? (
              <div className={styles.empty}>
                No artist memory yet. Artist memories build up automatically as you create events.
                {canEdit && <><br /><a className={styles.emptyLink} href="/events">Go to Events →</a></>}
              </div>
            ) : (
              <div className={styles.artistList}>
                {artists.map(artist => {
                  const status = memoryStatus(artist)
                  return (
                    <button
                      key={artist.id}
                      className={`${styles.artistItem} ${artist.id === selectedId ? styles.artistItemActive : ''}`}
                      onClick={() => setSelectedId(artist.id)}
                    >
                      <span className={styles.artistName}>{artist.name}</span>
                      <span className={`${styles.statusBadge} ${styles[status.tone]}`}>{status.label}{status.tone === 'saved' ? ' ✓' : ''}</span>
                      <span className={styles.artistMeta}>
                        Last Seen {fmtShortDate(artist.last_seen_date)} · {artist.past_event_count || 0} Events
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
          </aside>

          <section className={styles.memoryWorkspace}>
            {selectedArtist ? (
              <>
                <div className={styles.workspaceHeader}>
                  <div>
                    <span className={styles.eyebrow}>Artist Memory</span>
                    <h2>{selectedArtist.name}</h2>
                    <p>Last seen {fmtDate(selectedArtist.last_seen_date)}</p>
                    {selectedStatus && (
                      <span className={`${styles.statusBadge} ${styles[selectedStatus.tone]}`}>{selectedStatus.label}{selectedStatus.tone === 'saved' ? ' ✓' : ''}</span>
                    )}
                  </div>
                  {canEdit && (
                    <button
                      className={selectedArtist.usual_setup ? styles.primaryAction : styles.secondaryAction}
                      onClick={() => reuseSetup(selectedArtist)}
                    >
                      {selectedArtist.usual_setup ? 'Reuse Setup' : 'Create Setup'}
                    </button>
                  )}
                </div>

                <section className={`${styles.memorySection} ${styles.setupHero}`}>
                  <div>
                    <span className={styles.eyebrow}>Reusable Setup</span>
                    <h3>{selectedArtist.usual_setup ? 'Known setup' : 'No reusable setup saved yet.'}</h3>
                  </div>
                  {canEdit ? (
                    <>
                      <textarea
                        ref={setupRef}
                        className={styles.setupEditor}
                        value={draftSetups[selectedArtist.id] ?? selectedArtist.usual_setup ?? ''}
                        onChange={e => setDraftSetups(current => ({ ...current, [selectedArtist.id]: e.target.value }))}
                        placeholder="e.g. 3 vocals, stereo keys DI, drummer brings SPD-SX..."
                      />
                      <button className={styles.saveBtn} onClick={() => saveSetup(selectedArtist)} disabled={saving[selectedArtist.id]}>
                        {saving[selectedArtist.id] ? 'Saving...' : 'Save Setup'}
                      </button>
                    </>
                  ) : (
                    <p>{selectedArtist.usual_setup || 'No reusable setup saved yet.'}</p>
                  )}
                </section>

                <div className={styles.workspaceGrid}>
                  <section className={styles.memorySection}>
                    <span className={styles.eyebrow}>Input List</span>
                    <p>No input list saved yet.</p>
                  </section>
                  <section className={styles.memorySection}>
                    <span className={styles.eyebrow}>Monitor Notes</span>
                    <p>No monitor notes saved yet.</p>
                  </section>
                  <section className={styles.memorySection}>
                    <span className={styles.eyebrow}>Stage Plot / Attachments</span>
                    <p>No stage plot or attachments yet.</p>
                  </section>
                  <section className={styles.memorySection}>
                    <span className={styles.eyebrow}>Past Notes</span>
                    <p>{selectedArtist.note_count || 0} saved notes. Past engineer notes will appear here as the memory gets richer.</p>
                  </section>
                  <section className={styles.memorySection}>
                    <span className={styles.eyebrow}>Event History</span>
                    <p>{selectedArtist.past_event_count || 0} past events · Last seen {fmtDate(selectedArtist.last_seen_date)}</p>
                  </section>
                </div>
              </>
            ) : (
              <div className={styles.workspaceEmpty}>
                <h2>No artist memory yet.</h2>
                <p>Artist memories build up automatically as you create events.</p>
                {canEdit && <a className={styles.emptyLink} href="/events">Go to Events →</a>}
              </div>
            )}
          </section>
        </div>
      </main>
    </>
  )
}
