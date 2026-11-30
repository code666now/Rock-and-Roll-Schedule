import { NextRequest, NextResponse } from 'next/server'
import { runAutomatedGoogleChangeChecks } from '@/lib/googleChangeScanner'

function isAuthorized(req: NextRequest) {
  const secret = process.env.REMINDER_SECRET
  if (!secret) return false
  return req.headers.get('authorization') === `Bearer ${secret}`
}

export async function POST(req: NextRequest) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  let body: { notifyManagers?: boolean } = {}
  try {
    body = await req.json()
  } catch {
    body = {}
  }

  const result = await runAutomatedGoogleChangeChecks({
    notifyManagers: body.notifyManagers !== false,
  })
  return NextResponse.json(result)
}
