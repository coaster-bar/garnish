import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Layout } from '../../components/Layout'
import { ApiError, api, PATRON_TOKEN_KEY } from '../../lib/api-client'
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
import type { MenuItem, VenuePublic } from '../../lib/types'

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

export function Checkout() {
  const navigate = useNavigate()
  const [phase, setPhase] = useState<Phase>('loading')
  const [venue, setVenue] = useState<VenuePublic | null>(null)
  const [menu, setMenu] = useState<MenuItem[]>([])
  const [cart] = useState(getCart())
  const [pending] = useState(getPendingCheckout())

  const [phone, setPhone] = useState('')
  const [dob, setDob] = useState('')
  const [cardNumber, setCardNumber] = useState('')
  const [expiry, setExpiry] = useState('')
  const [cvc, setCvc] = useState('')
  const [consent, setConsent] = useState(false)

  const [knownPhone, setKnownPhone] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [invalidField, setInvalidField] = useState<string | null>(null)

  useEffect(() => {
    api.getVenue().then(setVenue).catch(() => setVenue(null))
    api.getMenu().then(setMenu).catch(() => setMenu([]))
  }, [])

  const lines = useMemo(
    () =>
      cart
        .map((line) => ({ line, item: menu.find((m) => m.id === line.menuItemId) }))
        .filter((x): x is { line: (typeof cart)[number]; item: MenuItem } => !!x.item),
    [cart, menu],
  )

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
      const stash = getPendingCheckout()
      // Only sent for a patron who hasn't supplied them before; the backend
      // is the authority on whether they're already on file.
      const me = await api.getMe()
      if (!me.dob && stash?.dob) await api.submitDob(stash.dob)
      if (!me.has_payment_method && stash?.paymentToken) {
        await api.savePaymentMethod(stash.paymentToken)
      }

      const order = await api.createOrder(
        getCart().map((line) => ({ menu_item_id: line.menuItemId, quantity: line.quantity })),
        stash?.tipMode ?? 'default',
        stash?.tipValue,
      )
      clearCart()
      clearPendingCheckout()
      navigate(`/order/status/${order.id}`, { replace: true })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong')
      setBusy(false)
      setPhase('returning')
    }
  }, [navigate])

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
        if (isReadyToPlace(getPendingCheckout()) || (me.dob && me.has_payment_method)) {
          setPhase('placing')
        } else {
          setPhase('collect')
        }
      })
      .catch(() => !cancelled && setPhase('collect'))
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (phase === 'placing' && !busy) placeOrder()
  }, [phase, busy, placeOrder])

  // Validation returns the FIRST thing wrong and which field it belongs to,
  // rather than a boolean that disables the button. A disabled primary action
  // with no explanation is indistinguishable from a broken page — the patron
  // presses Continue, nothing happens, and nothing tells them why.
  type FieldName = 'phone' | 'dob' | 'card' | 'expiry' | 'cvc' | 'consent'

  function firstProblem(): { field: FieldName; message: string } | null {
    if (!normalizeUsPhone(phone))
      return { field: 'phone', message: 'Enter a 10-digit US mobile number.' }
    if (!dob) return { field: 'dob', message: 'Enter your date of birth.' }
    if (!luhnValid(cardNumber.replace(/\D/g, '')))
      return { field: 'card', message: "That card number doesn't look right." }
    if (!expiryValid(expiry)) return { field: 'expiry', message: 'Check the expiry date (MM/YY).' }
    if (!/^\d{3,4}$/.test(cvc.trim())) return { field: 'cvc', message: 'Check the security code.' }
    if (!consent)
      return { field: 'consent', message: 'Please authorize the charge to continue.' }
    return null
  }

  async function submit() {
    if (busy) return

    const problem = firstProblem()
    if (problem) {
      setError(problem.message)
      setInvalidField(problem.field)
      document.getElementById(`field-${problem.field}`)?.focus()
      return
    }

    setBusy(true)
    setError(null)
    setInvalidField(null)
    try {
      // Card goes to the provider first; only the token is ever stored.
      const paymentToken = await tokenizeCard({ number: cardNumber, expiry, cvc })
      const e164 = normalizeUsPhone(phone)!
      mergePendingCheckout({ phone: e164, dob, paymentToken })

      const { dev_code } = await api.requestOtp(e164)
      navigate('/auth/verify', { state: { phone: e164, devCode: dev_code, returnTo: '/order/checkout' } })
    } catch (err) {
      if (err instanceof CardError) setError(err.message)
      else setError(err instanceof ApiError ? err.message : 'Something went wrong')
      setBusy(false)
    }
  }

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
          <p className="eyebrow">Your details</p>
          <input
            id="field-phone"
            className={`auth-input ${invalidField === 'phone' ? 'auth-input-invalid' : ''}`}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="(555) 555-5555"
            value={phone}
            onChange={(e) => {
              setPhone(e.target.value)
              setInvalidField(null)
              setError(null)
            }}
            autoFocus
          />
          <label className="field-label" htmlFor="field-dob">
            Date of birth
          </label>
          <input
            id="field-dob"
            className={`auth-input ${invalidField === 'dob' ? 'auth-input-invalid' : ''}`}
            type="date"
            value={dob}
            onChange={(e) => {
              setDob(e.target.value)
              setInvalidField(null)
              setError(null)
            }}
          />

          <p className="eyebrow">Card</p>
          {import.meta.env.DEV && (
            <div className="dev-hint">
              Dev — no real charge. Use <strong>4242 4242 4242 4242</strong>, any future expiry, any
              CVC. The stub still runs a real Luhn check, so made-up numbers are rejected exactly as
              a live provider would reject them.
            </div>
          )}
          <input
            id="field-card"
            className={`auth-input ${invalidField === 'card' ? 'auth-input-invalid' : ''}`}
            inputMode="numeric"
            autoComplete="cc-number"
            placeholder="Card number"
            value={cardNumber}
            onChange={(e) => {
              setCardNumber(e.target.value)
              setInvalidField(null)
              setError(null)
            }}
          />
          <div className="auth-row">
            <input
              id="field-expiry"
              className={`auth-input ${invalidField === 'expiry' ? 'auth-input-invalid' : ''}`}
              inputMode="numeric"
              autoComplete="cc-exp"
              placeholder="MM/YY"
              maxLength={7}
              value={expiry}
              onChange={(e) => {
                // The slash is inserted for the patron as they type; the
                // previous value is passed so deletion doesn't fight them.
                setExpiry(formatExpiryInput(e.target.value, expiry))
                setInvalidField(null)
                setError(null)
              }}
            />
            <input
              id="field-cvc"
              className={`auth-input ${invalidField === 'cvc' ? 'auth-input-invalid' : ''}`}
              inputMode="numeric"
              autoComplete="cc-csc"
              placeholder="CVC"
              value={cvc}
              onChange={(e) => {
                setCvc(e.target.value)
                setInvalidField(null)
                setError(null)
              }}
            />
          </div>

          <label className={`consent-row ${invalidField === 'consent' ? 'consent-row-invalid' : ''}`}>
            <input
              id="field-consent"
              type="checkbox"
              checked={consent}
              onChange={(e) => {
                setConsent(e.target.checked)
                setInvalidField(null)
                setError(null)
              }}
            />
            <span>
              I authorize Coaster to charge this card for orders I place by text or web, including future
              off-session charges. Your card is charged when your drink is handed to you.
            </span>
          </label>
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
