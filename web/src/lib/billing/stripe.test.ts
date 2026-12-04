import { describe, expect, it } from 'vitest'
import type Stripe from 'stripe'
import { ensureStripeCustomer, purchaseFromCheckoutSession, subscriptionIdFromCheckout, subscriptionIdFromInvoice } from './stripe'

describe('subscriptionIdFromCheckout', () => {
  it('returns the subscription after a paid checkout', () => {
    expect(subscriptionIdFromCheckout({ mode: 'subscription', payment_status: 'paid', subscription: 'sub_1' } as Stripe.Checkout.Session)).toBe('sub_1')
  })

  it('waits when the session is still unpaid', () => {
    expect(subscriptionIdFromCheckout({ mode: 'subscription', payment_status: 'unpaid', subscription: 'sub_1' } as Stripe.Checkout.Session)).toBeNull()
  })
})

describe('subscriptionIdFromInvoice', () => {
  it('reads the subscription from the invoice parent', () => {
    expect(
      subscriptionIdFromInvoice({
        parent: { subscription_details: { subscription: 'sub_2' } },
      } as Stripe.Invoice),
    ).toBe('sub_2')
  })

  it('returns null when the invoice is not from a subscription', () => {
    expect(subscriptionIdFromInvoice({ parent: null } as Stripe.Invoice)).toBeNull()
  })
})

describe('purchaseFromCheckoutSession', () => {
  const paid = {
    id: 'cs_test_1',
    client_reference_id: 'user-1',
    payment_status: 'paid',
    status: 'complete',
    amount_total: 1500,
    currency: 'usd',
  } as Stripe.Checkout.Session

  it('returns amount in major units for the owning user', () => {
    expect(purchaseFromCheckoutSession(paid, 'user-1')).toEqual({
      transactionId: 'cs_test_1',
      value: 15,
      currency: 'USD',
    })
  })

  it('ignores another user, unpaid, or expired sessions', () => {
    expect(purchaseFromCheckoutSession(paid, 'user-2')).toBeNull()
    expect(purchaseFromCheckoutSession({ ...paid, payment_status: 'unpaid' }, 'user-1')).toBeNull()
    expect(purchaseFromCheckoutSession({ ...paid, status: 'expired' }, 'user-1')).toBeNull()
  })
})

describe('ensureStripeCustomer', () => {
  it('does nothing when Stripe is not configured', async () => {
    const previous = process.env.STRIPE_SECRET_KEY
    delete process.env.STRIPE_SECRET_KEY
    await expect(ensureStripeCustomer({ id: 'user-1', email: 'a@b.c' })).resolves.toBeUndefined()
    if (previous === undefined) delete process.env.STRIPE_SECRET_KEY
    else process.env.STRIPE_SECRET_KEY = previous
  })
})
