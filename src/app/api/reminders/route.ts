import { NextRequest, NextResponse } from 'next/server'
import { sendDueReminders, sendTestReminderForStaff } from '@/lib/reminders'

function isAuthorized(req: NextRequest) {
  const secret = process.env.REMINDER_SECRET
  if (!secret) return false
  return req.headers.get('authorization') === `Bearer ${secret}`
}

export async function POST(req: NextRequest) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  let body: { testStaff?: string; confirmTestSend?: boolean } = {}
  try {
    body = await req.json()
  } catch {
    body = {}
  }

  if (body.testStaff) {
    if (body.confirmTestSend !== true) {
      return NextResponse.json(
        { error: 'Test reminders send real email. Pass confirmTestSend=true to continue.' },
        { status: 400 }
      )
    }
    return NextResponse.json(await sendTestReminderForStaff(body.testStaff))
  }

  return NextResponse.json(await sendDueReminders())
}
