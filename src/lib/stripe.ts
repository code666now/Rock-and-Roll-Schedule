import Stripe from 'stripe'
import { getCanonicalPublicAppUrl } from './appUrl'

const PRICE_LOOKUP_KEY = 'rrs_monthly_99'
const PRODUCT_NAME = 'Rock and Roll Schedule'

let client: Stripe | null = null

export function stripeConfigured() {
  return Boolean(process.env.STRIPE_SECRET_KEY)
}

export function getStripe(): Stripe {
  if (!process.env.STRIPE_SECRET_KEY) throw new Error('STRIPE_SECRET_KEY is not set')
  if (!client) client = new Stripe(process.env.STRIPE_SECRET_KEY)
  return client
}

/** Finds the $99/month price by lookup key, creating product + price on first use. */
export async function getOrCreateMonthlyPrice(): Promise<string> {
  const stripe = getStripe()
  const existing = await stripe.prices.list({ lookup_keys: [PRICE_LOOKUP_KEY], limit: 1 })
  if (existing.data[0]) return existing.data[0].id
  const product = await stripe.products.create({ name: PRODUCT_NAME })
  const price = await stripe.prices.create({
    product: product.id,
    unit_amount: 9900,
    currency: 'usd',
    recurring: { interval: 'month' },
    lookup_key: PRICE_LOOKUP_KEY,
  })
  return price.id
}

export async function createSubscriptionCheckout({
  venueId,
  venueSlug,
  email,
}: {
  venueId: number
  venueSlug: string
  email?: string | null
}) {
  const stripe = getStripe()
  const priceId = await getOrCreateMonthlyPrice()
  const settingsUrl = `${getCanonicalPublicAppUrl()}/${venueSlug}/settings`
  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    line_items: [{ price: priceId, quantity: 1 }],
    client_reference_id: String(venueId),
    customer_email: email || undefined,
    success_url: `${settingsUrl}?subscribed=1`,
    cancel_url: `${settingsUrl}?subscribed=0`,
    allow_promotion_codes: true,
  })
  return session.url
}
