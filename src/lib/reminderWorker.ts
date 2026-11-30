import { sendDueReminders } from '@/lib/reminders'

declare global {
  // eslint-disable-next-line no-var
  var _rrsReminderWorkerStarted: boolean | undefined
  // eslint-disable-next-line no-var
  var _rrsReminderWorkerRunning: boolean | undefined
}

const CHECK_EVERY_MS = 30 * 60 * 1000
const INITIAL_DELAY_MS = 60 * 1000

async function runReminderCheck(source: string) {
  if (global._rrsReminderWorkerRunning) return
  global._rrsReminderWorkerRunning = true

  try {
    const result = await sendDueReminders()
    if (result.checked > 0 || result.sent > 0 || result.failed > 0) {
      console.log(
        `[reminders:${source}] checked=${result.checked} sent=${result.sent} failed=${result.failed}`
      )
    }
  } catch (error) {
    console.error(`[reminders:${source}] failed`, error)
  } finally {
    global._rrsReminderWorkerRunning = false
  }
}

export function startReminderWorker() {
  if (global._rrsReminderWorkerStarted) return
  if (process.env.DISABLE_INTERNAL_REMINDER_WORKER === 'true') return
  if (!process.env.DATABASE_URL || !process.env.RESEND_API_KEY) return

  global._rrsReminderWorkerStarted = true
  console.log('[reminders] internal reminder worker started')

  setTimeout(() => {
    void runReminderCheck('startup')
  }, INITIAL_DELAY_MS)

  setInterval(() => {
    void runReminderCheck('interval')
  }, CHECK_EVERY_MS)
}
