import crypto from 'crypto'
import { query } from '@/lib/db'

export type SessionActorType = 'venue' | 'staff'

export const ACCESS_SESSION_SECONDS = 15 * 60
export const REFRESH_SESSION_SECONDS = 30 * 24 * 60 * 60

const REFRESH_SESSION_MS = REFRESH_SESSION_SECONDS * 1000

function hashToken(token: string) {
  return crypto.createHash('sha256').update(token).digest('hex')
}

export async function ensureAuthSessionsTable() {
  await query(`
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
    )
  `)
  await query(`
    CREATE INDEX IF NOT EXISTS auth_sessions_actor_idx
    ON auth_sessions(actor_type, actor_id, expires_at)
  `)
  await query(`
    CREATE INDEX IF NOT EXISTS auth_sessions_venue_idx
    ON auth_sessions(venue_id, expires_at)
  `)
}

export async function createRefreshSession({
  actorType,
  actorId,
  venueId,
}: {
  actorType: SessionActorType
  actorId: number
  venueId: number
}) {
  await ensureAuthSessionsTable()
  await query('DELETE FROM auth_sessions WHERE expires_at <= NOW() OR revoked_at IS NOT NULL AND revoked_at < NOW() - INTERVAL \'30 days\'')

  const id = crypto.randomUUID()
  const secret = crypto.randomBytes(32).toString('hex')
  const token = `${id}.${secret}`
  const expiresAt = new Date(Date.now() + REFRESH_SESSION_MS)

  await query(
    `INSERT INTO auth_sessions (id, actor_type, actor_id, venue_id, token_hash, expires_at, last_used_at)
     VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
    [id, actorType, actorId, venueId, hashToken(token), expiresAt]
  )

  return token
}

export async function renewRefreshSession(token: string, actorType: SessionActorType) {
  await ensureAuthSessionsTable()

  const [id] = token.split('.')
  if (!id) return null

  const [session] = await query<{
    id: string
    actor_type: SessionActorType
    actor_id: number
    venue_id: number
  }>(
    `UPDATE auth_sessions
     SET last_used_at=NOW(), expires_at=$4
     WHERE id=$1
       AND actor_type=$2
       AND token_hash=$3
       AND revoked_at IS NULL
       AND expires_at > NOW()
     RETURNING id, actor_type, actor_id, venue_id`,
    [id, actorType, hashToken(token), new Date(Date.now() + REFRESH_SESSION_MS)]
  )

  return session || null
}

export async function revokeRefreshSession(token: string | undefined) {
  if (!token) return
  await ensureAuthSessionsTable()
  const [id] = token.split('.')
  if (!id) return
  await query(
    `UPDATE auth_sessions
     SET revoked_at=NOW()
     WHERE id=$1 AND token_hash=$2 AND revoked_at IS NULL`,
    [id, hashToken(token)]
  )
}

export async function revokeActorSessions(actorType: SessionActorType, actorId: number) {
  await ensureAuthSessionsTable()
  await query(
    `UPDATE auth_sessions
     SET revoked_at=NOW()
     WHERE actor_type=$1 AND actor_id=$2 AND revoked_at IS NULL`,
    [actorType, actorId]
  )
}
