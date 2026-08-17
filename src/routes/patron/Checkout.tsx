import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Layout } from '../../components/Layout'
import { ApiError, api, PATRON_TOKEN_KEY } from '../../lib/api-client'
import { dobProblem } from '../../lib/age'
import { clearCart, getCart } from '../../lib/cart'
import {
  clearPendingCheckout,
  getPendingCheckout,
  isReadyToPlace,
  mergePendingCheckout,
} from '../../lib/checkout'
import { formatPhone } from '../../lib/format'
import { CardError, expiryValid, formatExpiryInput, luhnValid, tokenizeCard } from '../../lib/payments'
import { normalizeUsPhone } from '../../lib/phone'
import { computeTotalsPreview } from '../../lib/tipMath'
import { useVenueSlug, venuePath } from '../../lib/venue'
import { menuItemsById } from '../../lib/menu'
import type { Menu as MenuData, MenuItem, VenuePublic } from '../../lib/types'

// The one screen where a patron is asked for anything.
//
// Everything before this — landing, menu, cart — is open, because asking a
// stranger in a loud room for a phone number and a card before they have even
// chosen a drink is where adoption goes to die (spec §12.9). They commit to a
// specific drink first; only then does the form appear.
//
// Three phases, and the patron sees at most two of them:
//
//   collect    first-timers: phone + date of birth + card, one screen
//   verifying  handed off to /auth/verify for the OTP step, then back here
//   placing    submit profile, save the card, create the order
//
// A returning patron with a saved card skips straight to `placing` and just
// confirms a total.

type Phase = 'loading' | 'collect' | 'placing' | 'returning'
type FieldName = 'phone' | 'dob' | 'card' | 'expiry' | 'cvc' | 'consent'

const FIELD_ORDER: FieldName[] = ['phone', 'dob', 'card', 'expiry', 'cvc', 'consent']

export function Checkout() {
  const navigate = useNavigate()
  const slug = useVenueSlug()
  const [phase, setPhase] = useState<Phase>('loading')
  const [venue, setVenue] = useState<VenuePublic | null>(null)
  const [menu, setMenu] = useState<MenuData | null>(null)
  const [cart] = useState(getCart(slug))
  const [pending] = useState(getPendingCheckout(slug))

  const [phone, setPhone] = useState('')
  const [dob, setDob] = useState('')
  const [cardNumber, setCardNumber] = useState('')
  const [expiry, setExpiry] = useState('')
  const [cvc, setCvc] = useState('')
  const [consent, setConsent] = useState(false)

  const [knownPhone, setKnownPhone] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<FieldName, string>>>({})

  useEffect(() => {
    api.getVenue(slug).then(setVenue).catch(() => setVenue(null))
    api.getMenu(slug).then(setMenu).catch(() => setMenu(null))
  }, [slug])

  const lines = useMemo(() => {
    const byId = menuItemsById(menu)
    return cart
      .map((line) => ({ line, item: byId.get(line.menuItemId) }))
      .filter((x): x is { line: (typeof cart)[number]; item: MenuItem } => !!x.item)
  }, [cart, menu])

  const subtotalCents = lines.reduce((sum, { line, item }) => sum + item.price_cents * line.quantity, 0)

  const totals = venue
    ? computeTotalsPreview(subtotalCents, venue.tax_rate_percent, venue.default_gratuity_percent, {
        mode: pending?.tipMode ?? 'default',
        value: pending?.tipValue,
      })
    : { subtotalCents, taxCents: 0, tipCents: 0, totalCents: subtotalCents }

  const placeOrder = useCallback(async () => {
    setBusy(true)
    setError(null)
    try {
      const stash = getPendingCheckout(slug)
      // Only sent for a patron who hasn't supplied them before; the backend
      // is the authority on whether they're already on file.
      const me = await api.getMe()
      if (!me.dob && stash?.dob) await api.submitDob(slug, stash.dob)
      if (!me.has_payment_method && stash?.paymentToken) {
        await api.savePaymentMethod(stash.paymentToken)
      }

      const order = await api.createOrder(
        slug,
        getCart(slug).map((line) => ({ menu_item_id: line.menuItemId, quantity: line.quantity })),
        stash?.tipMode ?? 'default',
        stash?.tipValue,
      )
      clearCart(slug)
      clearPendingCheckout(slug)
      navigate(venuePath(slug, `/order/status/${order.id}`), { replace: true })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong')
      setBusy(false)
      setPhase('returning')
    }
  }, [navigate, slug])

  // Decide which phase to open in. Coming back from OTP verification with a
  // token and a full stash means finish the job without asking again.
  useEffect(() => {
    const signedIn = !!localStorage.getItem(PATRON_TOKEN_KEY)
    if (!signedIn) {
      setPhase('collect')
      return
    }
    let cancelled = false
    api
      .getMe()
      .then((me) => {
        if (cancelled) return
        setKnownPhone(me.phone)
        if (isReadyToPlace(getPendingCheckout(slug)) || (me.dob && me.has_payment_method)) {
          setPhase('placing')
        } else {
          setPhase('collect')
        }
      })
      .catch(() => !cancelled && setPhase('collect'))
    return () => {
      cancelled = true
    }
  }, [slug])

  useEffect(() => {
    if (phase === 'placing' && !busy) placeOrder()
  }, [phase, busy, placeOrder])

  // One validator per field, shared by blur and submit so the two can never
  // disagree about what counts as valid. The backend re-checks all of it —
  // this only buys immediate feedback (see api/patron.py).

  function validateField(field: FieldName): string | undefined {
    switch (field) {
      case 'phone':
        return normalizeUsPhone(phone) ? undefined : 'Enter a 10-digit US mobile number.'
      case 'dob':
        // The venue's own minimum, not a hardcoded 21 — age_gate_minimum is
        // configurable per venue. Falls back to 21 only while the venue
        // request is in flight.
        return dobProblem(dob, venue?.age_gate_minimum ?? 21)?.message
      case 'card':
        return luhnValid(cardNumber.replace(/\D/g, ''))
          ? undefined
          : 'That card number doesn\u2019t look right.'
      case 'expiry':
        return expiryValid(expiry) ? undefined : 'Check the expiry date (MM/YY).'
      case 'cvc':
        return /^\d{3,4}$/.test(cvc.trim()) ? undefined : 'Check the security code.'
      case 'consent':
        return consent ? undefined : 'Please authorize the charge to continue.'
    }
  }

  /**
   * Validate when the patron *leaves* a field — never while they are still
   * filling it in for the first time. "You must be 21" appearing after the
   * first digit of a birth year is noise, and it is exactly why
   * validate-on-change feels hostile. Leaving the field is the signal that
   * they consider it finished.
   */
  function handleBlur(field: FieldName) {
    setFieldErrors((prev) => ({ ...prev, [field]: validateField(field) }))
  }

  /** Editing clears the complaint; it re-checks on the next blur. */
  function clearFieldError(field: FieldName) {
    setFieldErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev))
    setError(null)
  }

  async function submit() {
    if (busy) return

    const problems: Partial<Record<FieldName, string>> = {}
    for (const field of FIELD_ORDER) problems[field] = validateField(field)
    const firstBad = FIELD_ORDER.find((field) => problems[field])
    if (firstBad) {
      setFieldErrors(problems)
      document.getElementById(`field-${firstBad}`)?.focus()
      return
    }

    setBusy(true)
    setError(null)
    try {
      // Card goes to the provider first; only the token is ever stored.
      const paymentToken = await tokenizeCard({ number: cardNumber, expiry, cvc })
      const e164 = normalizeUsPhone(phone)!
      mergePendingCheckout(slug, { phone: e164, dob, paymentToken })

      await api.requestOtp(slug, e164)
      navigate(venuePath(slug, '/auth/verify'), {
        state: { phone: e164, returnTo: venuePath(slug, '/order/checkout') },
      })
    } catch (err) {
      if (err instanceof CardError) setError(err.message)
      else setError(err instanceof ApiError ? err.message : 'Something went wrong')
      setBusy(false)
    }
  }

  /**
   * Fill the whole form with a card the stub accepts.
   *
   * Dev builds only — `import.meta.env.DEV` is statically false in a
   * production build, so both the button and this function are dropped by the
   * bundler rather than shipped behind a runtime check.
   *
   * The values are real enough to exercise the real path: 4242… passes the
   * Luhn check the stub actually runs, and the phone is in the 555-01xx range
   * reserved for fiction, so nothing here can text a stranger.
   */
  function fillTestData() {
    setPhone('(203) 555-0147')
    setDob('1994-03-15')
    setCardNumber('4242 4242 4242 4242')
    setExpiry('12/34')
    setCvc('123')
    setConsent(true)
    setFieldErrors({})
    setError(null)
  }

  const inputClass = (field: FieldName) => `auth-input ${fieldErrors[field] ? 'auth-input-invalid' : ''}`
  const FieldError = ({ field }: { field: FieldName }) =>
    fieldErrors[field] ? <p className="field-error">{fieldErrors[field]}</p> : null

  if (lines.length === 0 && phase !== 'placing') {
    return (
      <Layout title="Checkout">
        <p className="empty-state">Your cart is empty.</p>
      </Layout>
    )
  }

  if (phase === 'loading' || phase === 'placing') {
    return (
      <Layout title="Checkout">
        <p className="empty-state">Placing your order…</p>
      </Layout>
    )
  }

  return (
    <Layout title="Checkout">
      <ul className="cart-list">
        {lines.map(({ line, item }) => (
          <li key={item.id} className="cart-row">
            <span>
              {line.quantity}× {item.name}
            </span>
            <span>${((item.price_cents * line.quantity) / 100).toFixed(2)}</span>
          </li>
        ))}
      </ul>

      <div className="totals">
        <div>
          <span>Subtotal</span>
          <span>${(totals.subtotalCents / 100).toFixed(2)}</span>
        </div>
        <div>
          <span>Tax</span>
          <span>${(totals.taxCents / 100).toFixed(2)}</span>
        </div>
        <div>
          <span>Tip</span>
          <span>${(totals.tipCents / 100).toFixed(2)}</span>
        </div>
        <div className="totals-final">
          <span>Total</span>
          <span>${(totals.totalCents / 100).toFixed(2)}</span>
        </div>
      </div>

      {phase === 'returning' && knownPhone ? (
        <p className="auth-copy">Ordering as {formatPhone(knownPhone)}.</p>
      ) : (
        <>
          {import.meta.env.DEV && (
            <button type="button" className="dev-fill" onClick={fillTestData}>
              Fill test data <span>— dev only, no real charge</span>
            </button>
          )}

          <p className="eyebrow">Your details</p>
          <input
            id="field-phone"
            className={inputClass('phone')}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="(555) 555-5555"
            value={phone}
            onChange={(e) => {
              setPhone(e.target.value)
              clearFieldError('phone')
            }}
            onBlur={() => handleBlur('phone')}
            autoFocus
          />
          <FieldError field="phone" />

          <label className="field-label" htmlFor="field-dob">
            Date of birth
          </label>
          <input
            id="field-dob"
            className={inputClass('dob')}
            type="date"
            value={dob}
            onChange={(e) => {
              setDob(e.target.value)
              clearFieldError('dob')
            }}
            onBlur={() => handleBlur('dob')}
          />
          <FieldError field="dob" />

          <p className="eyebrow">Card</p>
          <input
            id="field-card"
            className={inputClass('card')}
            inputMode="numeric"
            autoComplete="cc-number"
            placeholder="Card number"
            value={cardNumber}
            onChange={(e) => {
              setCardNumber(e.target.value)
              clearFieldError('card')
            }}
            onBlur={() => handleBlur('card')}
          />
          <FieldError field="card" />

          <div className="auth-row">
            <input
              id="field-expiry"
              className={inputClass('expiry')}
              inputMode="numeric"
              autoComplete="cc-exp"
              placeholder="MM/YY"
              maxLength={7}
              value={expiry}
              onChange={(e) => {
                // The slash is inserted for the patron as they type; the
                // previous value is passed so deletion doesn't fight them.
                setExpiry(formatExpiryInput(e.target.value, expiry))
                clearFieldError('expiry')
              }}
              onBlur={() => handleBlur('expiry')}
            />
            <input
              id="field-cvc"
              className={inputClass('cvc')}
              inputMode="numeric"
              autoComplete="cc-csc"
              placeholder="CVC"
              maxLength={4}
              value={cvc}
              onChange={(e) => {
                setCvc(e.target.value)
                clearFieldError('cvc')
              }}
              onBlur={() => handleBlur('cvc')}
            />
          </div>
          <FieldError field="expiry" />
          <FieldError field="cvc" />

          <label className={`consent-row ${fieldErrors.consent ? 'consent-row-invalid' : ''}`}>
            <input
              id="field-consent"
              type="checkbox"
              checked={consent}
              onChange={(e) => {
                setConsent(e.target.checked)
                clearFieldError('consent')
              }}
            />
            <span>
              I authorize Coaster to charge this card for orders I place by text or web, including future
              off-session charges. Your card is charged when your drink is handed to you.
            </span>
          </label>
          <FieldError field="consent" />
        </>
      )}

      {error && <p className="field-error">{error}</p>}

      {phase === 'returning' ? (
        <button className="btn btn-primary btn-lg btn-block" disabled={busy} onClick={placeOrder}>
          {busy ? 'Placing order…' : `Place order · $${(totals.totalCents / 100).toFixed(2)}`}
        </button>
      ) : (
        <button className="btn btn-primary btn-lg btn-block" disabled={busy} onClick={submit}>
          {busy ? 'Checking card…' : `Continue · $${(totals.totalCents / 100).toFixed(2)}`}
        </button>
      )}
    </Layout>
  )
}
