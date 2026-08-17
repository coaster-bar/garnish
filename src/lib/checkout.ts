import type { TipMode } from './tipMath'

// What the patron has committed to but not yet placed.
//
// This survives the trip out to OTP verification and back, which is the whole
// reason it exists: the checkout screen collects everything, then the patron
// leaves the page to read a text message, and they must not come back to an
// empty form. sessionStorage rather than router state so a reload or an
// accidental back-swipe doesn't lose it either.
//
// Note what is NOT in here: a card number. Only the opaque token from
// lib/payments.ts, so a raw PAN never lands in browser storage. Deliberate —
// see the note at the top of that file.

// Keyed by venue, for the same reason the cart is (see lib/cart.ts): the tip
// carried in here was chosen against one venue's default gratuity and preset
// list, so it must not be inherited by the next bar's checkout screen.
const key = (slug: string) => `coaster-pending-checkout:${slug}`

export type PendingCheckout = {
  tipMode: TipMode
  tipValue?: number
  phone?: string
  dob?: string
  paymentToken?: string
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

/** Everything needed to finish the order without asking the patron again. */
export function isReadyToPlace(
  pending: PendingCheckout | null,
): pending is PendingCheckout & { dob: string; paymentToken: string } {
  return !!pending?.dob && !!pending?.paymentToken
}
