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

const KEY = 'coaster-pending-checkout'

export type PendingCheckout = {
  tipMode: TipMode
  tipValue?: number
  phone?: string
  dob?: string
  paymentToken?: string
}

export function getPendingCheckout(): PendingCheckout | null {
  const raw = sessionStorage.getItem(KEY)
  if (!raw) return null
  try {
    return JSON.parse(raw) as PendingCheckout
  } catch {
    // Corrupt or half-written — treat as absent rather than crashing checkout.
    sessionStorage.removeItem(KEY)
    return null
  }
}

export function setPendingCheckout(pending: PendingCheckout): void {
  sessionStorage.setItem(KEY, JSON.stringify(pending))
}

export function mergePendingCheckout(patch: Partial<PendingCheckout>): PendingCheckout {
  const next = { ...(getPendingCheckout() ?? { tipMode: 'default' as TipMode }), ...patch }
  setPendingCheckout(next)
  return next
}

export function clearPendingCheckout(): void {
  sessionStorage.removeItem(KEY)
}

/** Everything needed to finish the order without asking the patron again. */
export function isReadyToPlace(
  pending: PendingCheckout | null,
): pending is PendingCheckout & { dob: string; paymentToken: string } {
  return !!pending?.dob && !!pending?.paymentToken
}
