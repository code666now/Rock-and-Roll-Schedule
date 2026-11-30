export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { startReminderWorker } = await import('@/lib/reminderWorker')
    const { startGoogleChangeWorker } = await import('@/lib/googleChangeWorker')
    startReminderWorker()
    startGoogleChangeWorker()
  }
}
