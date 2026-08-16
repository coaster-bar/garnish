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
import { CardError, tokenizeCard } from '../../lib/payments'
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

  const digits = phone.replace(/\D/g, '')
  const canSubmit =
    digits.length === 10 && !!dob && cardNumber.replace(/\D/g, '').length >= 12 && !!expiry && !!cvc && consent

  async function submit() {
    if (!canSubmit || busy) return
    setBusy(true)
    setError(null)
    try {
      // Card goes to the provider first; only the token is ever stored.
      const paymentToken = await tokenizeCard({ number: cardNumber, expiry, cvc })
      const e164 = `+1${digits}`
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
            className="auth-input"
            type="tel"
            inputMode="tel"
            placeholder="(555) 555-5555"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            autoFocus
          />
          <label className="field-label" htmlFor="dob">
            Date of birth
          </label>
          <input
            id="dob"
            className="auth-input"
            type="date"
            value={dob}
            onChange={(e) => setDob(e.target.value)}
          />

          <p className="eyebrow">Card</p>
          <input
            className="auth-input"
            inputMode="numeric"
            autoComplete="cc-number"
            placeholder="Card number"
            value={cardNumber}
            onChange={(e) => setCardNumber(e.target.value)}
          />
          <div className="auth-row">
            <input
              className="auth-input"
              autoComplete="cc-exp"
              placeholder="MM/YY"
              value={expiry}
              onChange={(e) => setExpiry(e.target.value)}
            />
            <input
              className="auth-input"
              inputMode="numeric"
              autoComplete="cc-csc"
              placeholder="CVC"
              value={cvc}
              onChange={(e) => setCvc(e.target.value)}
            />
          </div>

          <label className="consent-row">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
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
        <button className="btn btn-primary btn-lg btn-block" disabled={!canSubmit || busy} onClick={submit}>
          {busy ? 'Checking card…' : `Continue · $${(totals.totalCents / 100).toFixed(2)}`}
        </button>
      )}
    </Layout>
  )
}
