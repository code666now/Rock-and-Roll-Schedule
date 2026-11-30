import { runAutomatedGoogleChangeChecks } from '@/lib/googleChangeScanner'

declare global {
  // eslint-disable-next-line no-var
  var _rrsGoogleChangeWorkerStarted: boolean | undefined
  // eslint-disable-next-line no-var
  var _rrsGoogleChangeWorkerRunning: boolean | undefined
}

const CHECK_EVERY_MS = 6 * 60 * 60 * 1000
const INITIAL_DELAY_MS = 2 * 60 * 1000

async function runGoogleChangeCheck(source: string) {
  if (global._rrsGoogleChangeWorkerRunning) return
  global._rrsGoogleChangeWorkerRunning = true

  try {
    const result = await runAutomatedGoogleChangeChecks()
    if (result.checked > 0 || result.new_changes > 0 || result.failed > 0) {
      console.log(
        `[google-calendar-auto-check:${source}] checked=${result.checked} scanned=${result.scanned} new=${result.new_changes} alerts=${result.alerts_sent} failed=${result.failed}`
      )
    }
  } catch (error) {
    console.error(`[google-calendar-auto-check:${source}] failed`, error)
  } finally {
    global._rrsGoogleChangeWorkerRunning = false
  }
}

export function startGoogleChangeWorker() {
  if (global._rrsGoogleChangeWorkerStarted) return
  if (process.env.DISABLE_INTERNAL_GOOGLE_CHANGE_WORKER === 'true') return
  if (!process.env.DATABASE_URL || !process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) return

  global._rrsGoogleChangeWorkerStarted = true
  console.log('[google-calendar-auto-check] internal worker started')

  setTimeout(() => {
    void runGoogleChangeCheck('startup')
  }, INITIAL_DELAY_MS)

  setInterval(() => {
    void runGoogleChangeCheck('interval')
  }, CHECK_EVERY_MS)
}
