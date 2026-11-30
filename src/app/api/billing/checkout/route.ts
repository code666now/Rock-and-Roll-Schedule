import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import { query } from '@/lib/db'
import { createSubscriptionCheckout, stripeConfigured } from '@/lib/stripe'

export async function POST(req: NextRequest) {
  const session = await getSession(req)
  if (!session || session.isAdmin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!stripeConfigured()) {
    return NextResponse.json({ error: 'Billing is not configured yet. Contact your administrator.' }, { status: 503 })
  }
  try {
    const [venue] = await query<{ contact_email: string | null; subscription_status: string | null }>(
      'SELECT contact_email, subscription_status FROM venues WHERE id=$1',
      [session.venueId]
    )
    if (venue?.subscription_status === 'active') {
      return NextResponse.json({ error: 'This venue already has an active subscription' }, { status: 400 })
    }
    const url = await createSubscriptionCheckout({
      venueId: session.venueId,
      venueSlug: session.venueSlug,
      email: venue?.contact_email,
    })
    if (!url) return NextResponse.json({ error: 'Could not start checkout' }, { status: 500 })
    return NextResponse.json({ url })
  } catch (error) {
    console.error('Stripe checkout error:', error)
    return NextResponse.json({ error: 'Could not start checkout' }, { status: 500 })
  }
}
