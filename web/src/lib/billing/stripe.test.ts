import { describe, expect, it } from 'vitest'
import type Stripe from 'stripe'
import { subscriptionIdFromCheckout, subscriptionIdFromInvoice } from './stripe'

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
