import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Layout } from '../../components/Layout'
import { ApiError, api, PATRON_TOKEN_KEY } from '../../lib/api-client'
import { dobProblem } from '../../lib/age'
import { clearCart, getCart } from '../../lib/cart'
import { clearPendingCheckout, getPendingCheckout, mergePendingCheckout } from '../../lib/checkout'
import { formatPhone } from '../../lib/format'
import { menuItemsById } from '../../lib/menu'
import { CardError, expiryValid, formatExpiryInput, luhnValid, tokenizeCard } from '../../lib/payments'
import { normalizeUsPhone } from '../../lib/phone'
import { computeTotalsPreview } from '../../lib/tipMath'
import { useVenueSlug, venuePath } from '../../lib/venue'
import type { Menu as MenuData, MenuItem, PatronMe, VenuePublic } from '../../lib/types'

// Checkout, in two parts — and most people only ever see the first.
//
//   phone     who are you?  (skipped entirely when there's a live session)
//   details   we don't know you yet: date of birth and a card
//   confirm   we know you: here's the total, place it
//
// What decides between `details` and `confirm` is the OTP result, not a
// lookup on the phone number as it's typed. A public "is this number
// registered?" endpoint is a phone-number enumeration oracle — anyone could
// test numbers against it, and there is no rate limiting in front of it yet.
// Verification answers the same question authoritatively, and we were already
// asking it, so the card step is gated on a fact rather than on a claim. The
// patron sees exactly the promised behaviour either way: a returning drinker
// enters a number and never sees a card field.
//
// The reordering has a second effect worth having. A card is now tokenized
// only after someone has proven they hold the phone number; before, an
// unverified visitor could push card details at the payment provider.
//
// Everything before this screen — index, menu, cart — is open. A patron
// commits to a drink before being asked for anything (spec §12.9).

type Phase = 'loading' | 'phone' | 'details' | 'confirm' | 'placing'
type Field = 'phone' | 'dob' | 'card' | 'expiry' | 'cvc' | 'consent'

export function Checkout() {
  const navigate = useNavigate()
  const slug = useVenueSlug()

  const [phase, setPhase] = useState<Phase>('loading')
  const [venue, setVenue] = useState<VenuePublic | null>(null)
  const [menu, setMenu] = useState<MenuData | null>(null)
  const [cart] = useState(getCart(slug))
  const [pending] = useState(getPendingCheckout(slug))
  const [patron, setPatron] = useState<PatronMe | null>(null)

  const [phone, setPhone] = useState('')
  const [dob, setDob] = useState('')
  const [cardNumber, setCardNumber] = useState('')
  const [expiry, setExpiry] = useState('')
  const [cvc, setCvc] = useState('')
  const [consent, setConsent] = useState(false)

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<Field, string>>>({})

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

  const totalLabel = `$${(totals.totalCents / 100).toFixed(2)}`

  const placeOrder = useCallback(async () => {
    setBusy(true)
    setError(null)
    setPhase('placing')
    try {
      const stash = getPendingCheckout(slug)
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
      setPhase('confirm')
    }
  }, [navigate, slug])

  // Where to open. A live session skips the phone step entirely — there is
  // nothing to verify about someone who is already signed in.
  useEffect(() => {
    if (!localStorage.getItem(PATRON_TOKEN_KEY)) {
      setPhase('phone')
      return
    }
    let cancelled = false
    api
      .getMe()
      .then((me) => {
        if (cancelled) return
        setPatron(me)
        if (!me.dob || !me.has_payment_method) {
          setPhase('details')
          return
        }
        if (getPendingCheckout(slug)?.awaitingVerification) {
          // They verified as part of placing *this* order — carry straight on
          // rather than making them tap a second confirmation.
          mergePendingCheckout(slug, { awaitingVerification: false })
          placeOrder()
        } else {
          // A signed-in patron who opened checkout cold gets a total and a
          // button. Charging a card on arrival is not a thing to do quietly.
          setPhase('confirm')
        }
      })
      .catch(() => {
        // Expired or invalid token — treat them as a new arrival.
        if (!cancelled) setPhase('phone')
      })
    return () => {
      cancelled = true
    }
  }, [slug, placeOrder])

  // One validator per field, shared by blur and submit so the two can never
  // disagree. The backend re-checks all of it — this only buys immediate
  // feedback (see api/patron.py).
  function validateField(field: Field): string | undefined {
    switch (field) {
      case 'phone':
        return normalizeUsPhone(phone) ? undefined : 'Enter a 10-digit US mobile number.'
      case 'dob':
        // The venue's own minimum, not a hardcoded 21 — age_gate_minimum is
        // configurable per venue. Falls back to 21 only while the venue
        // request is in flight.
        return dobProblem(dob, venue?.age_gate_minimum ?? 21)?.message
      case 'card':
        return luhnValid(cardNumber.replace(/\D/g, '')) ? undefined : 'That card number doesn’t look right.'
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
   * validate-on-change feels hostile.
   */
  function handleBlur(field: Field) {
    setFieldErrors((prev) => ({ ...prev, [field]: validateField(field) }))
  }

  /** Editing clears the complaint; it re-checks on the next blur. */
  function clearFieldError(field: Field) {
    setFieldErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev))
    setError(null)
  }

  /** Step one: prove the number is theirs. */
  async function submitPhone() {
    if (busy) return
    const problem = validateField('phone')
    if (problem) {
      setFieldErrors({ phone: problem })
      document.getElementById('field-phone')?.focus()
      return
    }

    setBusy(true)
    setError(null)
    try {
      const e164 = normalizeUsPhone(phone)!
      // The flag is what tells us, on the way back, that this verification was
      // part of placing this order.
      mergePendingCheckout(slug, { awaitingVerification: true })
      await api.requestOtp(slug, e164)
      navigate(venuePath(slug, '/auth/verify'), {
        state: { phone: e164, returnTo: venuePath(slug, '/order/checkout') },
      })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong')
      setBusy(false)
    }
  }

  /** Step two, only for patrons we don't know yet. */
  async function submitDetails() {
    if (busy) return

    // Only what's actually missing. Someone whose card expired and who is
    // adding a new one is not asked for their birthday again.
    const needed: Field[] = []
    if (!patron?.dob) needed.push('dob')
    if (!patron?.has_payment_method) needed.push('card', 'expiry', 'cvc', 'consent')

    const problems: Partial<Record<Field, string>> = {}
    for (const field of needed) problems[field] = validateField(field)
    const firstBad = needed.find((field) => problems[field])
    if (firstBad) {
      setFieldErrors(problems)
      document.getElementById(`field-${firstBad}`)?.focus()
      return
    }

    setBusy(true)
    setError(null)
    try {
      if (!patron?.dob) await api.submitDob(slug, dob)
      if (!patron?.has_payment_method) {
        // Card goes to the provider first; only the opaque token reaches our
        // backend, and it is never parked in browser storage on the way.
        await api.savePaymentMethod(await tokenizeCard({ number: cardNumber, expiry, cvc }))
      }
      mergePendingCheckout(slug, { awaitingVerification: false })
      await placeOrder()
    } catch (err) {
      if (err instanceof CardError) setError(err.message)
      else setError(err instanceof ApiError ? err.message : 'Something went wrong')
      setBusy(false)
      setPhase('details')
    }
  }

  const inputClass = (field: Field) => `auth-input ${fieldErrors[field] ? 'auth-input-invalid' : ''}`
  const FieldError = ({ field }: { field: Field }) =>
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
        <p className="empty-state">{phase === 'placing' ? 'Placing your order…' : 'Loading…'}</p>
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
          <span>{totalLabel}</span>
        </div>
      </div>

      {phase === 'phone' && (
        <>
          <p className="eyebrow">Your number</p>
          <p className="auth-copy">
            We'll text you a code, then a message when your drink is ready. If you've ordered with
            Coaster before, that's all we need.
          </p>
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
          {import.meta.env.DEV && (
            <button type="button" className="dev-fill" onClick={() => setPhone('(203) 555-0147')}>
              Fill test number <span>— dev only</span>
            </button>
          )}
        </>
      )}

      {phase === 'details' && (
        <>
          <p className="eyebrow">One more step</p>
          <p className="auth-copy">
            {patron ? `Signed in as ${formatPhone(patron.phone)}. ` : ''}
            We need this before your first drink — next time your number is enough.
          </p>

          {import.meta.env.DEV && (
            <button
              type="button"
              className="dev-fill"
              onClick={() => {
                setDob('1994-03-15')
                setCardNumber('4242 4242 4242 4242')
                setExpiry('12/34')
                setCvc('123')
                setConsent(true)
                setFieldErrors({})
              }}
            >
              Fill test data <span>— dev only, no real charge</span>
            </button>
          )}

          {!patron?.dob && (
            <>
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
            </>
          )}

          {!patron?.has_payment_method && (
            <>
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
                  I authorize Coaster to charge this card for orders I place by text or web,
                  including future off-session charges. Your card is charged when your drink is
                  handed to you.
                </span>
              </label>
              <FieldError field="consent" />
            </>
          )}
        </>
      )}

      {phase === 'confirm' && patron && (
        <p className="auth-copy">Ordering as {formatPhone(patron.phone)}, card on file.</p>
      )}

      {error && <p className="field-error">{error}</p>}

      {phase === 'phone' ? (
        <button className="btn btn-primary btn-lg btn-block" disabled={busy} onClick={submitPhone}>
          {busy ? 'Sending code…' : 'Continue'}
        </button>
      ) : (
        <button
          className="btn btn-primary btn-lg btn-block"
          disabled={busy}
          onClick={phase === 'details' ? submitDetails : placeOrder}
        >
          {busy ? 'Placing order…' : `Place order · ${totalLabel}`}
        </button>
      )}
    </Layout>
  )
}
