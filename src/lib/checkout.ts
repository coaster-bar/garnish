import type { TipMode } from './tipMath'

// What the patron has committed to but not yet placed.
//
// This survives the trip out to OTP verification and back, which is the whole
// reason it exists: the tip was chosen on the cart screen, the patron leaves
// the page to read a text message, and they must not come back to a checkout
// that has forgotten it. sessionStorage rather than router state so a reload
// or an accidental back-swipe doesn't lose it either.
//
// A date of birth and a payment token ride along, because the card form is
// filled in before the OTP round trip and neither can be sent to the backend
// until there's a patron token to send them with.
//
// Note what is NOT in here, and must never be: a card number. Only the opaque
// token from lib/payments.ts — see the note at the top of that file. A raw PAN
// in sessionStorage would outlive the tab's memory and be readable by any
// script on the origin.
//
// Keyed by venue, for the same reason the cart is (see lib/cart.ts): the tip
// was chosen against one venue's default gratuity and preset list, so it must
// not be inherited by the next bar's checkout screen.

const key = (slug: string) => `coaster-pending-checkout:${slug}`

export type PendingCheckout = {
  tipMode: TipMode
  tipValue?: number
  dob?: string
  /** Opaque provider token for a first card. Never a card number. */
  paymentToken?: string
  /**
   * A card named for this order by someone who already has one on file. Kept
   * apart from `paymentToken` because that one is saved as the default and
   * this one is not — unless `oneOffCardSetDefault` says otherwise.
   */
  oneOffCardToken?: string
  oneOffCardSetDefault?: boolean
  /**
   * Set when checkout hands off to the OTP screen, cleared when it takes over
   * again. It's how the screen tells "the patron just verified as part of
   * placing this order" from "a signed-in patron opened checkout" — the first
   * should carry straight on, the second should stop and show them a total to
   * confirm rather than charging a card on arrival.
   */
  awaitingVerification?: boolean
}

export function getPendingCheckout(slug: string): PendingCheckout | null {
  const raw = sessionStorage.getItem(key(slug))
  if (!raw) return null
  try {
    return JSON.parse(raw) as PendingCheckout
  } catch {
    // Corrupt or half-written — treat as absent rather than crashing checkout.
    sessionStorage.removeItem(key(slug))
    return null
  }
}

export function setPendingCheckout(slug: string, pending: PendingCheckout): void {
  sessionStorage.setItem(key(slug), JSON.stringify(pending))
}

export function mergePendingCheckout(slug: string, patch: Partial<PendingCheckout>): PendingCheckout {
  const next = { ...(getPendingCheckout(slug) ?? { tipMode: 'default' as TipMode }), ...patch }
  setPendingCheckout(slug, next)
  return next
}

export function clearPendingCheckout(slug: string): void {
  sessionStorage.removeItem(key(slug))
}
