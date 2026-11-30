import bcrypt from 'bcryptjs'
import { hashPassword as legacySha256 } from './sessionSecrets'

const BCRYPT_ROUNDS = 12

/** Hash for storing new passwords. */
export async function hashPasswordSecure(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS)
}

/**
 * Verify a password against a stored hash.
 * Supports bcrypt ($2...) and the legacy salted SHA-256 hex format.
 * When a legacy hash matches, callers should rehash via hashPasswordSecure.
 */
export async function verifyPassword(
  password: string,
  storedHash: string | null | undefined
): Promise<{ ok: boolean; needsRehash: boolean }> {
  if (!storedHash) return { ok: false, needsRehash: false }
  if (storedHash.startsWith('$2')) {
    const ok = await bcrypt.compare(password, storedHash)
    return { ok, needsRehash: false }
  }
  const ok = legacySha256(password) === storedHash
  return { ok, needsRehash: ok }
}
