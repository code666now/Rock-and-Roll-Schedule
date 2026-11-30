import crypto from 'crypto'

const DEV_SALT = 'rrs_salt_2026'
const DEV_SECRET = 'rrs_session_secret_2026'

function requiredSecret(name: 'PASSWORD_SALT' | 'SESSION_SECRET', fallback: string): string {
  const value = process.env[name]
  if (value) return value
  if (process.env.NODE_ENV === 'production') {
    throw new Error(name + ' must be set in production')
  }
  return fallback
}

function getPasswordSalt(): string {
  return requiredSecret('PASSWORD_SALT', DEV_SALT)
}

export function getSessionSecret(): string {
  return requiredSecret('SESSION_SECRET', DEV_SECRET)
}

export function hashPassword(password: string): string {
  return crypto.createHash('sha256').update(password + getPasswordSalt()).digest('hex')
}
