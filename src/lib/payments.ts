// Client-side card tokenization.
//
// Two implementations behind one contract (an opaque token in, never a PAN):
//
//   - Stripe, when VITE_STRIPE_PUBLISHABLE_KEY is set: the Payment Element in
//     components/StripeCardField.tsx creates a PaymentMethod and its id is the
//     token. The backend saves it to the patron's platform customer.
//   - The stub below otherwise, for the DEV_STUB_PAYMENTS stack, where the
//     backend never calls Stripe and accepts pm_stub_ tokens.
//
// The stub's original rationale, still true of both:
// This is the seam a real provider SDK drops into: Stripe Elements, or Square's
// Web Payments SDK. Both work the same way and the shape here matches theirs
// deliberately — the card details go straight from the form to the provider,
// which hands back an opaque token, and only that token is ever given to our
// backend or held in browser storage.
//
// That property is the reason this function exists at all rather than the
// checkout screen posting a card number. A raw PAN must never reach our server,
// our logs, or sessionStorage, and building the flow around a token from the
// start means swapping the stub for a real SDK changes this file and nothing
// else. The backend already takes a `payment_method_token` (see
// api.savePaymentMethod), so the contract on the other side is unchanged too.

import { loadStripe, type Stripe } from '@stripe/stripe-js'

const publishableKey = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY as string | undefined

/** Whether card entry goes to Stripe (true) or the dev stub (false). */
export const stripeEnabled = Boolean(publishableKey)

if (publishableKey && /^pk_live_/.test(publishableKey)) {
  // Same rule as the backend's settings: sandbox only until Connect has been
  // run live on purpose.
  throw new Error('VITE_STRIPE_PUBLISHABLE_KEY is a live key; use a pk_test_ key.')
}

let stripePromise: Promise<Stripe | null> | null = null

/** Stripe.js, loaded once, on first use — never on pages without a card field. */
export function getStripe(): Promise<Stripe | null> {
  if (!publishableKey) return Promise.resolve(null)
  stripePromise ??= loadStripe(publishableKey)
  return stripePromise
}

export type CardInput = {
  number: string
  expiry: string
  cvc: string
}

export class CardError extends Error {}

const STUB_PREFIX = 'pm_stub'

/** Luhn check — the one piece of real validation a stub can honestly do. */
export function luhnValid(digits: string): boolean {
  let sum = 0
  let double = false
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48
    if (double) {
      d *= 2
      if (d > 9) d -= 9
    }
    sum += d
    double = !double
  }
  return digits.length >= 12 && sum % 10 === 0
}

/**
 * Accepts what people actually type: 8/29, 08/29, 0829, 08 / 2029, 08-2029.
 *
 * The first version demanded exactly two digits for each half, which quietly
 * rejected a single-digit month and a four-digit year — both of which look
 * completely reasonable to the person typing them.
 */
export function expiryValid(expiry: string): boolean {
  const digits = expiry.replace(/\D/g, '')
  let month: number
  let year: number

  if (digits.length === 3 || digits.length === 4) {
    // M/YY or MM/YY
    const split = digits.length - 2
    month = Number(digits.slice(0, split))
    year = 2000 + Number(digits.slice(split))
  } else if (digits.length === 5 || digits.length === 6) {
    // M/YYYY or MM/YYYY
    const split = digits.length - 4
    month = Number(digits.slice(0, split))
    year = Number(digits.slice(split))
  } else {
    return false
  }

  if (month < 1 || month > 12) return false
  // Last moment of the expiry month — cards are valid through it.
  return new Date(year, month, 0, 23, 59, 59) > new Date()
}

/**
 * Format an expiry field as the patron types, inserting the slash for them.
 *
 * Takes the raw input and the previously displayed value, because the hard
 * case is deletion and it cannot be detected from the new value alone. Once
 * the field reads "12/" and the patron presses backspace, the browser hands
 * back "12" — and a formatter that only looks forward re-appends the slash, so
 * the caret never moves and the field appears frozen. Comparing lengths tells
 * us they were deleting, and we leave the slash off.
 *
 * A single leading digit above 1 is unambiguous — nobody means month 30 — so
 * "3" becomes "03/" rather than waiting for a second digit.
 *
 * Years are allowed to run to four digits so a pasted "12/2029" survives;
 * expiryValid() accepts both widths.
 */
export function formatExpiryInput(next: string, previous: string): string {
  const digits = next.replace(/\D/g, '').slice(0, 6)
  const deleting = next.length < previous.length

  if (digits.length === 0) return ''

  if (digits.length === 1) {
    // 2-9 can only be a zero-padded month. Don't pad while deleting, or
    // backspacing from "03/" to "0" would immediately restore "03/".
    if (!deleting && digits >= '2') return `0${digits}/`
    return digits
  }

  if (digits.length === 2) {
    return deleting ? digits : `${digits}/`
  }

  return `${digits.slice(0, 2)}/${digits.slice(2)}`
}

/**
 * Exchange card details for an opaque token.
 *
 * Real providers reject the card here — wrong number, expired, declined BIN —
 * which is why this returns a rejected promise rather than a boolean. Keeping
 * that shape means the checkout screen's error handling is already correct
 * when the stub is replaced.
 */
export async function tokenizeCard(card: CardInput): Promise<string> {
  const digits = card.number.replace(/\D/g, '')

  if (!luhnValid(digits)) throw new CardError("That card number doesn't look right.")
  if (!expiryValid(card.expiry)) throw new CardError('Check the expiry date.')
  if (!/^\d{3,4}$/.test(card.cvc.trim())) throw new CardError('Check the security code.')

  // Simulated network hop, so the button's pending state is exercised in dev.
  await new Promise((resolve) => setTimeout(resolve, 350))

  const last4 = digits.slice(-4)
  const nonce = Math.random().toString(36).slice(2, 10)
  return `${STUB_PREFIX}_${last4}_${nonce}`
}

/** Last four digits, for display. Never re-derive this from a stored PAN. */
export function last4FromToken(token: string): string | null {
  const match = token.match(/^pm_stub_(\d{4})_/)
  return match ? match[1] : null
}

export function isStubToken(token: string): boolean {
  return token.startsWith(STUB_PREFIX)
}
