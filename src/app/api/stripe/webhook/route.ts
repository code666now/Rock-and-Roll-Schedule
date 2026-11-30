import { NextRequest, NextResponse } from 'next/server'
import type Stripe from 'stripe'
import { query } from '@/lib/db'
import { getStripe, stripeConfigured } from '@/lib/stripe'

export async function POST(req: NextRequest) {
  if (!stripeConfigured()) return NextResponse.json({ error: 'Not configured' }, { status: 503 })
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET
  if (!webhookSecret) {
    console.error('Stripe webhook received but STRIPE_WEBHOOK_SECRET is not set')
    return NextResponse.json({ error: 'Webhook not configured' }, { status: 503 })
  }

  const signature = req.headers.get('stripe-signature')
  if (!signature) return NextResponse.json({ error: 'Missing signature' }, { status: 400 })

  let event: Stripe.Event
  try {
    const payload = await req.text()
    event = await getStripe().webhooks.constructEventAsync(payload, signature, webhookSecret)
  } catch (error) {
    console.error('Stripe webhook signature verification failed:', error)
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 })
  }

  try {
    if (event.type === 'checkout.session.completed') {
      const session = event.data.object as Stripe.Checkout.Session
      const venueId = Number(session.client_reference_id)
      if (Number.isInteger(venueId) && session.mode === 'subscription') {
        await query(
          `UPDATE venues
              SET subscription_status='active',
                  subscribed_at=NOW(),
                  stripe_customer_id=COALESCE($2, stripe_customer_id)
            WHERE id=$1`,
          [venueId, typeof session.customer === 'string' ? session.customer : null]
        )
        console.log(`Stripe: venue ${venueId} subscribed`)
      }
    } else if (event.type === 'customer.subscription.deleted') {
      const subscription = event.data.object as Stripe.Subscription
      const customerId = typeof subscription.customer === 'string' ? subscription.customer : null
      if (customerId) {
        await query(
          `UPDATE venues SET subscription_status='canceled' WHERE stripe_customer_id=$1`,
          [customerId]
        )
        console.log(`Stripe: subscription canceled for customer ${customerId}`)
      }
    } else if (event.type === 'invoice.payment_failed') {
      const invoice = event.data.object as Stripe.Invoice
      const customerId = typeof invoice.customer === 'string' ? invoice.customer : null
      if (customerId) {
        await query(
          `UPDATE venues SET subscription_status='past_due' WHERE stripe_customer_id=$1 AND subscription_status='active'`,
          [customerId]
        )
        console.log(`Stripe: payment failed for customer ${customerId}`)
      }
    }
    return NextResponse.json({ received: true })
  } catch (error) {
    console.error('Stripe webhook handling error:', error)
    return NextResponse.json({ error: 'Webhook handling failed' }, { status: 500 })
  }
}
