'use client'
import { useMemo, useRef, useState } from 'react'
import { read, utils } from 'xlsx'
import styles from './StaffEntryForm.module.css'

export type StaffEntryFormState = {
  name: string
  email: string
  role: string
  password: string
  activateManually: boolean
}

export type StaffRoleOption = {
  value: string
  label: string
}

export type StaffImportRow = {
  name: string
  email: string
  role: string
}

type PreviewRow = StaffImportRow & {
  status: 'ready' | 'needs_email'
}

function splitCsvLine(line: string) {
  const cells: string[] = []
  let current = ''
  let quoted = false
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]
    const next = line[index + 1]
    if (char === '"' && quoted && next === '"') {
      current += '"'
      index += 1
    } else if (char === '"') {
      quoted = !quoted
    } else if (char === ',' && !quoted) {
      cells.push(current.trim())
      current = ''
    } else {
      current += char
    }
  }
  cells.push(current.trim())
  return cells
}

function normalizeHeader(value: string) {
  return value.toLowerCase().replace(/[^a-z]/g, '')
}

function roleValue(value: string, roles: StaffRoleOption[], fallback: string) {
  const normalized = value.trim().toLowerCase()
  if (!normalized) return fallback
  const match = roles.find(role =>
    role.value.toLowerCase() === normalized ||
    role.label.toLowerCase() === normalized ||
    role.label.toLowerCase().replace(/\s+/g, '') === normalized.replace(/\s+/g, '')
  )
  return match?.value || fallback
}

function parseStaffCsv(text: string, roles: StaffRoleOption[], fallbackRole: string): PreviewRow[] {
  const lines = text
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
  if (!lines.length) return []

  const firstCells = splitCsvLine(lines[0])
  const normalizedHeaders = firstCells.map(normalizeHeader)
  const hasHeader = normalizedHeaders.some(header => ['name', 'fullname', 'email', 'emailaddress', 'role'].includes(header))
  const headers = hasHeader ? normalizedHeaders : []
  const rows = hasHeader ? lines.slice(1) : lines

  function cell(cells: string[], names: string[], fallbackIndex: number) {
    const index = names.map(normalizeHeader).map(name => headers.indexOf(name)).find(found => found >= 0)
    return cells[index ?? fallbackIndex] || ''
  }

  return rows.map(line => {
    const cells = splitCsvLine(line)
    const name = cell(cells, ['name', 'fullname', 'staffname'], 0).trim()
    const email = cell(cells, ['email', 'emailaddress'], 1).trim()
    const role = roleValue(cell(cells, ['role'], 2), roles, fallbackRole)
    return {
      name,
      email,
      role,
      status: email ? 'ready' as const : 'needs_email' as const,
    }
  }).filter(row => row.name)
}

function parseSheetRows(rows: string[][], roles: StaffRoleOption[], fallbackRole: string): PreviewRow[] {
  if (!rows.length) return []
  const normalizedHeaders = rows[0].map(value => normalizeHeader(String(value || '')))
  const hasHeader = normalizedHeaders.some(header => ['name', 'fullname', 'email', 'emailaddress', 'role'].includes(header))
  const headers = hasHeader ? normalizedHeaders : []
  const dataRows = hasHeader ? rows.slice(1) : rows

  function cell(cells: string[], names: string[], fallbackIndex: number) {
    const index = names.map(normalizeHeader).map(name => headers.indexOf(name)).find(found => found >= 0)
    return String(cells[index ?? fallbackIndex] || '').trim()
  }

  return dataRows.map(cells => {
    const name = cell(cells, ['name', 'fullname', 'staffname'], 0)
    const email = cell(cells, ['email', 'emailaddress'], 1)
    const role = roleValue(cell(cells, ['role'], 2), roles, fallbackRole)
    return {
      name,
      email,
      role,
      status: email ? 'ready' as const : 'needs_email' as const,
    }
  }).filter(row => row.name)
}

export default function StaffEntryForm({
  form,
  editing,
  loading,
  roles,
  showActivation = true,
  onChange,
  onSubmit,
  onCancel,
  onBulkCreate,
}: {
  form: StaffEntryFormState
  editing: number | null
  loading: boolean
  roles: StaffRoleOption[]
  showActivation?: boolean
  onChange: React.Dispatch<React.SetStateAction<StaffEntryFormState>>
  onSubmit: (event: React.FormEvent) => void
  onCancel: () => void
  onBulkCreate?: (rows: StaffImportRow[]) => Promise<void>
}) {
  const fileRef = useRef<HTMLInputElement | null>(null)
  const [previewRows, setPreviewRows] = useState<PreviewRow[] | null>(null)
  const [importError, setImportError] = useState('')
  const readyRows = useMemo(() => previewRows?.filter(row => row.status === 'ready') || [], [previewRows])
  const needsEmailCount = (previewRows?.length || 0) - readyRows.length

  async function handleFile(file: File) {
    setImportError('')
    const extension = file.name.split('.').pop()?.toLowerCase()
    let rows: PreviewRow[] = []
    if (extension === 'xls' || extension === 'xlsx') {
      const buffer = await file.arrayBuffer()
      const workbook = read(buffer, { type: 'array' })
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]]
      const sheetRows = utils.sheet_to_json<string[]>(firstSheet, { header: 1, blankrows: false, defval: '' })
      rows = parseSheetRows(sheetRows, roles, form.role || 'unassigned')
    } else {
      const text = await file.text()
      rows = parseStaffCsv(text, roles, form.role || 'unassigned')
    }
    if (!rows.length) {
      setImportError('No staff rows found. Use columns like Name, Email, Role.')
      return
    }
    setPreviewRows(rows)
  }

  function cancel() {
    if (previewRows) {
      setPreviewRows(null)
      setImportError('')
      if (fileRef.current) fileRef.current.value = ''
      return
    }
    onCancel()
  }

  async function submitBulk(event: React.FormEvent) {
    event.preventDefault()
    if (!onBulkCreate || !readyRows.length) return
    await onBulkCreate(readyRows.map(({ name, email, role }) => ({ name, email, role })))
    setPreviewRows(null)
    if (fileRef.current) fileRef.current.value = ''
  }

  if (previewRows) {
    return (
      <form onSubmit={submitBulk} className={styles.form}>
        <div className={styles.preview}>
          <div className={styles.previewSummary}>
            Found {previewRows.length} {previewRows.length === 1 ? 'person' : 'people'} · {readyRows.length} ready · {needsEmailCount} needs email
          </div>
          <div className={styles.previewTable}>
            <div className={`${styles.previewRow} ${styles.previewHead}`}>
              <span>Name</span>
              <span>Email</span>
              <span>Role</span>
              <span>Status</span>
            </div>
            {previewRows.map((row, index) => (
              <div key={`${row.name}-${row.email}-${index}`} className={styles.previewRow}>
                <span className={row.name ? '' : styles.mutedCell}>{row.name || 'Missing name'}</span>
                <span className={row.email ? '' : styles.mutedCell}>{row.email || 'Missing email'}</span>
                <span>{roles.find(role => role.value === row.role)?.label || row.role}</span>
                <span className={`${styles.status} ${row.status === 'ready' ? styles.statusReady : styles.statusNeeds}`}>
                  {row.status === 'ready' ? 'Ready' : 'Needs email'}
                </span>
              </div>
            ))}
          </div>
        </div>
        {importError && <p className={styles.error}>{importError}</p>}
        <div className={styles.formActions}>
          <button type="submit" className="btn btn-primary" disabled={loading || readyRows.length === 0}>
            {loading ? 'Adding...' : `Add ${readyRows.length} ${readyRows.length === 1 ? 'person' : 'people'}`}
          </button>
          <button type="button" className="btn btn-ghost" onClick={cancel}>Cancel</button>
        </div>
      </form>
    )
  }

  return (
    <form onSubmit={onSubmit} className={styles.form}>
      <div className="field">
        <label className="label">Name *</label>
        <input
          autoComplete="off"
          placeholder="e.g. Riley Park"
          value={form.name}
          onChange={event => onChange(current => ({ ...current, name: event.target.value }))}
          required
        />
      </div>
      <div className="field">
        <label className="label">Email</label>
        <input
          type="email"
          autoComplete="off"
          placeholder="e.g. name@example.com"
          value={form.email}
          onChange={event => onChange(current => ({ ...current, email: event.target.value }))}
        />
      </div>
      <div className="field">
        <label className="label">Role</label>
        <select
          value={form.role}
          onChange={event => onChange(current => ({ ...current, role: event.target.value }))}
        >
          {roles.map(role => (
            <option key={role.value} value={role.value}>{role.label}</option>
          ))}
        </select>
      </div>

      {editing === null && onBulkCreate && (
        <>
          <div className={styles.divider}>or</div>
          <label className={styles.uploadTrigger}>
            Upload a spreadsheet with names and emails
            <input
              ref={fileRef}
              className={styles.hiddenInput}
              type="file"
              accept=".csv,.xls,.xlsx,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={event => {
                const file = event.target.files?.[0]
                if (file) void handleFile(file)
              }}
            />
          </label>
          {importError && <p className={styles.error}>{importError}</p>}
        </>
      )}

      {showActivation && (editing !== null || form.activateManually ? (
        <>
          <div className="field">
            <label className="label">
              {editing !== null ? 'New Passcode (leave blank to keep)' : 'Manual Passcode'}
            </label>
            <input
              type="password"
              autoComplete="new-password"
              placeholder={editing !== null ? 'Set a new passcode' : 'Set passcode now'}
              value={form.password}
              onChange={event => onChange(current => ({ ...current, password: event.target.value }))}
            />
          </div>
          <p className={styles.passwordHint}>
            Manual passcodes still work as the manager override.
          </p>
        </>
      ) : (
        <div className={styles.activationChoice}>
          <div>
            <strong>Create inactive staff profile</strong>
            <span>After saving, select the staff member and send their activation invite.</span>
          </div>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => onChange(current => ({ ...current, activateManually: true, password: '' }))}
          >
            Set Passcode Manually
          </button>
        </div>
      ))}
      <div className={styles.formActions}>
        <button type="submit" className="btn btn-primary" disabled={loading}>
          {loading ? '…' : editing !== null ? 'Save Changes' : 'Add Staff'}
        </button>
        <button type="button" className="btn btn-ghost" onClick={cancel}>Cancel</button>
      </div>
    </form>
  )
}
