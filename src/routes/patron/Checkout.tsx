import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Layout } from '../../components/Layout'
import { OrderLines } from '../../components/OrderLines'
import { ApiError, api, PATRON_TOKEN_KEY } from '../../lib/api-client'
import { dobInputToIso, dobProblem, formatDobInput, formatDobLong, isoToDobInput } from '../../lib/age'
import { clearCart, getCart, toOrderLines, type CartUnit } from '../../lib/cart'
import { clearPendingCheckout, getPendingCheckout, mergePendingCheckout } from '../../lib/checkout'
import { formatPhone } from '../../lib/format'
import { menuItemsById } from '../../lib/menu'
import { unitPriceCents } from '../../lib/modifiers'
import { CardError, expiryValid, formatExpiryInput, luhnValid, stripeEnabled, tokenizeCard } from '../../lib/payments'
import { StripeCardField, type StripeCardFieldHandle } from '../../components/StripeCardField'
import { EMPTY_PHONE, phoneFromE164, phoneProblem, phoneToE164, type PhoneValue } from '../../lib/phone'
import { PhoneField } from '../../components/PhoneField'
import { SmsConsent } from '../../components/SmsConsent'
import { computeTotalsPreview } from '../../lib/tipMath'
import { useVenueSlug, venuePath } from '../../lib/venue'
import type { Menu as MenuData, PatronMe, VenuePublic } from '../../lib/types'

// Checkout: a phone number, and then only what's actually missing.
//
//   collect   the number — plus date of birth and a card if we don't know it
//   confirm   a signed-in patron with everything on file: just a total
//   placing   submitting
//
// The form adapts as the number is typed. As soon as ten valid digits are in,
// a debounced lookup asks the backend whether this checkout needs anything
// else, and the card fields slide in underneath only if it does. Someone who
// has ordered before types their number, gets a code, and is done.
//
// The tradeoff, stated plainly: that lookup is an unauthenticated endpoint
// that answers a question about a phone number, so it can be used to test
// whether a number is on file. It returns one combined boolean rather than a
// profile — it can't distinguish "no such patron" from "no card yet" — and it
// is rate limited per client address. Both narrow it; neither closes it. This
// is a deliberate product call: the form has to know before verification, or
// it can't adapt before verification.
//
// A signed-in patron skips the number and the code entirely — there is
// nothing to verify about a live session.
//
// Everything before this screen — index, menu, cart — is open. A patron
// commits to a drink before being asked for anything (spec §12.9).

type Phase = 'loading' | 'collect' | 'confirm' | 'placing'
type Field = 'phone' | 'dob' | 'card' | 'expiry' | 'cvc' | 'consent'

const LOOKUP_DEBOUNCE_MS = 300

export function Checkout() {
  const navigate = useNavigate()
  const slug = useVenueSlug()

  const [phase, setPhase] = useState<Phase>('loading')
  const [venue, setVenue] = useState<VenuePublic | null>(null)
  const [menu, setMenu] = useState<MenuData | null>(null)
  // Editable here, not just listed: this is the last screen before a card is
  // charged, and "actually, no salt on the second one" arriving at the rail
  // is a remake. Stateful so the totals below move with it.
  const [cart, setCart] = useState<CartUnit[]>(getCart(slug))
  const [pending] = useState(getPendingCheckout(slug))
  const [patron, setPatron] = useState<PatronMe | null>(null)

  const [phone, setPhone] = useState<PhoneValue>(EMPTY_PHONE)
  // What the field shows ("03 / 15 / 1994"); `dob` is the ISO date the API
  // takes, or null while the patron is part-way through typing it.
  const [dobText, setDobText] = useState('')
  const dob = dobInputToIso(dobText)
  const dobLong = dob ? formatDobLong(dob) : null
  const [cardNumber, setCardNumber] = useState('')
  const [expiry, setExpiry] = useState('')
  const [cvc, setCvc] = useState('')
  const [consent, setConsent] = useState(false)
  const cardRef = useRef<StripeCardFieldHandle>(null)

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<Field, string>>>({})

  // What the lookup said about the number currently typed. `null` means we
  // haven't asked yet, or the number isn't complete enough to ask about.
  const [needsDetails, setNeedsDetails] = useState<boolean | null>(null)
  // A patron with a card on file choosing to put this order on another one.
  const [usingOtherCard, setUsingOtherCard] = useState(false)
  const [setAsDefault, setSetAsDefault] = useState(false)
  const [checking, setChecking] = useState(false)
  // Only the newest lookup may write state: responses can land out of order,
  // and a slow answer about a half-typed number must not overwrite a fast one
  // about the finished number.
  const lookupSeq = useRef(0)
  // The menu, reachable from placeOrder without becoming one of its
  // dependencies. placeOrder is itself a dependency of the effect that
  // resumes an order after OTP verification, and giving it a new identity
  // every time the menu resolves would re-run that effect mid-placement.
  const menuRef = useRef<MenuData | null>(null)

  useEffect(() => {
    api.getVenue(slug).then(setVenue).catch(() => setVenue(null))
    api
      .getMenu(slug)
      .then((data) => {
        menuRef.current = data
        setMenu(data)
      })
      .catch(() => setMenu(null))
  }, [slug])

  const byId = useMemo(() => menuItemsById(menu), [menu])

  // Per unit — two of the same drink can be built differently and cost
  // differently. This is a preview only; the server re-prices every selection
  // from its own config when the order is placed.
  const subtotalCents = cart.reduce((sum, unit) => {
    const item = byId.get(unit.menuItemId)
    return sum + (item ? unitPriceCents(item, unit.selections) : 0)
  }, 0)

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
      // Read from storage rather than from state, and turned into lines with
      // whatever menu we have: this can run the instant a returning patron's
      // session resolves, which may be before the menu request lands.
      // toOrderLines copes with that (see lib/cart.ts).
      const order = await api.createOrder(
        slug,
        toOrderLines(getCart(slug), menuItemsById(menuRef.current)),
        stash?.tipMode ?? 'default',
        stash?.tipValue,
        // A card named for this order only rides in the stash the same way a
        // first card does, so it survives the OTP round trip.
        stash?.oneOffCardToken
          ? { token: stash.oneOffCardToken, setDefault: !!stash.oneOffCardSetDefault }
          : undefined,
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

  /** Send what the form collected before verification, now that we can. */
  const applyStashedDetails = useCallback(
    async (me: PatronMe) => {
      const stash = getPendingCheckout(slug)
      if (!me.dob && stash?.dob) await api.submitDob(slug, stash.dob)
      if (!me.has_payment_method && stash?.paymentToken) {
        await api.savePaymentMethod(stash.paymentToken)
      }
    },
    [slug],
  )

  // Where to open. A live session skips the number and the code entirely —
  // there is nothing to verify about someone already signed in.
  useEffect(() => {
    if (!localStorage.getItem(PATRON_TOKEN_KEY)) {
      setPhase('collect')
      return
    }
    let cancelled = false
    api
      .getMe()
      .then(async (me) => {
        if (cancelled) return
        setPatron(me)

        const stash = getPendingCheckout(slug)
        if (stash?.awaitingVerification) {
          // Back from the OTP screen mid-order. Hand over whatever the form
          // collected before verification, then carry straight on rather than
          // making them tap a second confirmation.
          try {
            await applyStashedDetails(me)
            if (cancelled) return
            mergePendingCheckout(slug, { awaitingVerification: false })
            await placeOrder()
          } catch (err) {
            if (cancelled) return
            setError(err instanceof ApiError ? err.message : 'Something went wrong')
            setNeedsDetails(true)
            setPhase('collect')
          }
          return
        }

        if (!me.dob || !me.has_payment_method) {
          // Signed in, but we still need something. Ask for it here rather
          // than for a phone number they've already proven.
          setNeedsDetails(true)
          setPhase('collect')
        } else {
          // A signed-in patron who opened checkout cold gets a total and a
          // button. Charging a card on arrival is not a thing to do quietly.
          setPhase('confirm')
        }
      })
      .catch(() => {
        // Expired or invalid token — treat them as a new arrival.
        if (!cancelled) setPhase('collect')
      })
    return () => {
      cancelled = true
    }
  }, [slug, placeOrder, applyStashedDetails])

  // The lookup. Fires once the number is complete enough to be a real one,
  // debounced so a fast typist doesn't produce a request per keystroke.
  useEffect(() => {
    // A signed-in patron isn't typing a number; their state came from getMe.
    if (patron) return
    const e164 = phoneToE164(phone)
    if (!e164) {
      setNeedsDetails(null)
      setChecking(false)
      return
    }

    const seq = ++lookupSeq.current
    setChecking(true)
    const timer = setTimeout(() => {
      api
        .checkoutLookup(slug, e164)
        .then((result) => {
          if (seq !== lookupSeq.current) return
          setNeedsDetails(result.needs_details)
          setChecking(false)
        })
        .catch(() => {
          if (seq !== lookupSeq.current) return
          // Rate limited, offline, whatever it was: assume we need the details.
          // Asking someone for a card they've already given is a bad minute;
          // sending an order through with no card behind it is a bad night.
          setNeedsDetails(true)
          setChecking(false)
        })
    }, LOOKUP_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [phone, slug, patron])

  // One validator per field, shared by blur and submit so the two can never
  // disagree. The backend re-checks all of it — this only buys immediate
  // feedback (see api/patron.py).
  function validateField(field: Field): string | undefined {
    switch (field) {
      case 'phone':
        return phoneProblem(phone) ?? undefined
      case 'dob':
        // The venue's own minimum, not a hardcoded 21 — age_gate_minimum is
        // configurable per venue. Falls back to 21 only while the venue
        // request is in flight.
        if (dob === null) return 'Finish the date: MM / DD / YYYY.'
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

  // What this checkout is still missing, named once. These two read the same
  // in every place that cares — what to reveal, what to validate, what the dev
  // button fills — so a change to the rule can't land in some of them only.
  const needsDob = !patron?.dob
  const needsCard = !patron?.has_payment_method || usingOtherCard

  // Whether the extra fields are on screen. For a stranger the lookup decides;
  // for a signed-in patron, getMe already did.
  const showDetails = patron ? needsDob || needsCard : needsDetails === true

  /**
   * Which fields this form is currently responsible for.
   *
   * Driven by the lookup for a stranger, and by getMe for a signed-in patron
   * who is missing something. Only ever asks for what is actually absent — a
   * patron whose card expired is not asked for their birthday again.
   */
  function requiredFields(): Field[] {
    const fields: Field[] = []
    if (!patron) fields.push('phone')
    if (!showDetails) return fields
    if (needsDob) fields.push('dob')
    // With Stripe the Payment Element validates its own fields at tokenize().
    if (needsCard) fields.push(...(stripeEnabled ? [] : (['card', 'expiry', 'cvc'] as Field[])), 'consent')
    return fields
  }

  /**
   * Dev only: fill in whatever this checkout is still missing, in one tap.
   *
   * It renders outside the reveal block deliberately. A lookup answer can
   * *retract* that block — a number that turns out to be on file sets
   * needs_details false and hides it — so a fill button living inside it can
   * set the phone and have the block it sits in disappear a debounce later.
   * That is what the two buttons this replaced did to each other.
   */
  function devFill() {
    if (!patron) {
      // A fresh number each time, so this always exercises the new-patron path
      // rather than colliding with whatever the last run left in the dev
      // database. Asserting needs_details skips the debounce; the lookup
      // agrees a moment later, so the reveal doesn't flicker.
      setPhone(phoneFromE164(`+1203555${String(Math.floor(Math.random() * 9000) + 1000)}`))
      setNeedsDetails(true)
    }
    if (needsDob) setDobText(isoToDobInput('1994-03-15'))
    if (needsCard) {
      setCardNumber('4242 4242 4242 4242')
      setExpiry('12/34')
      setCvc('123')
      setConsent(true)
    }
    setFieldErrors({})
    setError(null)
  }

  /** Flag every missing field and focus the first. True when all are filled. */
  function validateRequired(fields: Field[]): boolean {
    const problems: Partial<Record<Field, string>> = {}
    for (const field of fields) problems[field] = validateField(field)
    const firstBad = fields.find((field) => problems[field])
    if (firstBad) {
      setFieldErrors(problems)
      document.getElementById(`field-${firstBad}`)?.focus()
      return false
    }
    return true
  }

  /**
   * Apple Pay / Google Pay tapped. The sheet only opens if everything else the
   * form needs (number, birthday, consent) is already there, so a patron never
   * authenticates a wallet only to be sent back to tick a box.
   */
  function beforeWalletOpen(): boolean {
    if (busy) return false
    return validateRequired(requiredFields())
  }

  /**
   * walletToken: a PaymentMethod id the Apple Pay / Google Pay sheet already
   * produced, used in place of tokenizing the card form. Everything after
   * that is identical for both.
   */
  async function submit(walletToken?: string) {
    if (busy) return

    const fields = requiredFields()
    if (!walletToken && !validateRequired(fields)) return

    setBusy(true)
    setError(null)
    try {
      // Card goes to the provider first; only the opaque token is ever stored
      // or sent onward.
      const patch: {
        dob?: string
        paymentToken?: string
        oneOffCardToken?: string
        oneOffCardSetDefault?: boolean
      } = {}
      if (fields.includes('dob')) patch.dob = dob ?? ''
      if (fields.includes('consent')) {
        const token =
          walletToken ??
          (stripeEnabled ? await cardRef.current!.tokenize() : await tokenizeCard({ number: cardNumber, expiry, cvc }))
        if (usingOtherCard) {
          // They already have a card. This one is for this order, and only
          // becomes the default if they said so.
          patch.oneOffCardToken = token
          patch.oneOffCardSetDefault = setAsDefault
        } else {
          // Their first card. It is the default by definition — there is
          // nothing for it to be an alternative to.
          patch.paymentToken = token
        }
      }

      if (patron) {
        // Already verified — no round trip needed, send it straight through.
        mergePendingCheckout(slug, patch)
        await applyStashedDetails(patron)
        await placeOrder()
        return
      }

      // A stranger: park what they gave us and go prove the number is theirs.
      mergePendingCheckout(slug, { ...patch, awaitingVerification: true })
      const e164 = phoneToE164(phone)!
      await api.requestOtp(slug, e164)
      navigate(venuePath(slug, '/auth/verify'), {
        state: { phone: e164, returnTo: venuePath(slug, '/order/checkout') },
      })
    } catch (err) {
      if (err instanceof CardError) setError(err.message)
      else setError(err instanceof ApiError ? err.message : 'Something went wrong')
      setBusy(false)
      setPhase('collect')
    }
  }

  const inputClass = (field: Field) => `auth-input ${fieldErrors[field] ? 'auth-input-invalid' : ''}`
  const FieldError = ({ field }: { field: Field }) =>
    fieldErrors[field] ? <p className="field-error">{fieldErrors[field]}</p> : null

  if (cart.length === 0 && phase !== 'placing') {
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
      {/* Editable right up until the order is going out, then locked. That's
          not styling: the cart is re-read from storage at submit, so an edit
          landing mid-request would change what's being charged after the
          total on the button was decided. */}
      <OrderLines slug={slug} cart={cart} byId={byId} onChange={busy ? undefined : setCart} />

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

      {phase === 'collect' && !patron && (
        <>
          <p className="eyebrow">Your number</p>
          <p className="auth-copy">
            We'll text you a code, then a message when your drink is ready. If you've ordered with
            Coaster before, that's all we need.
          </p>
          <PhoneField
            id="field-phone"
            invalid={!!fieldErrors.phone}
            value={phone}
            onChange={(next) => {
              setPhone(next)
              clearFieldError('phone')
            }}
            onBlur={() => handleBlur('phone')}
            autoFocus
          />
          <FieldError field="phone" />
          <SmsConsent />
          {/* Deliberately quiet. It resolves in a few hundred milliseconds and
              nothing waits on it — announcing "checking…" would draw attention
              to a lookup the patron never asked for. */}
          {checking && <p className="lookup-note">Checking…</p>}
        </>
      )}

      {(phase === 'confirm' || (phase === 'collect' && patron?.has_payment_method)) && patron && (
        <div className="pay-with">
          <div className="pay-with-row">
            <span className="account-status-label">Paying with</span>
            <span className="pay-with-card">
              {patron.card_last4 ? `•••• ${patron.card_last4}` : 'Card on file'}
            </span>
          </div>
          <p className="lookup-note">Ordering as {formatPhone(patron.phone)}</p>
          <button
            className="link-button"
            onClick={() => {
              setUsingOtherCard((v) => !v)
              setSetAsDefault(false)
              mergePendingCheckout(slug, {
                oneOffCardToken: undefined,
                oneOffCardSetDefault: undefined,
              })
              setFieldErrors({})
              setError(null)
              // Nothing half-entered is carried between the two choices.
              setCardNumber('')
              setExpiry('')
              setCvc('')
              setConsent(false)
            }}
          >
            {usingOtherCard ? `Use •••• ${patron.card_last4 ?? 'on file'} instead` : 'Use a different card'}
          </button>
        </div>
      )}

      {(phase === 'collect' || phase === 'confirm') && showDetails && (
        <div className="details-reveal">
          {usingOtherCard ? (
            <p className="eyebrow">Different card</p>
          ) : (
            <>
              <p className="eyebrow">First time with Coaster</p>
              <p className="auth-copy">
                {patron ? `Signed in as ${formatPhone(patron.phone)}. ` : ''}
                We need these once — next time your number is all it takes.
              </p>
            </>
          )}

          {needsDob && (
            <>
              <label className="field-label" htmlFor="field-dob">
                Date of birth
              </label>
              <input
                id="field-dob"
                className={inputClass('dob')}
                inputMode="numeric"
                autoComplete="bday"
                placeholder="MM / DD / YYYY"
                aria-describedby={dobLong ? 'field-dob-readback' : undefined}
                value={dobText}
                onChange={(e) => {
                  setDobText(formatDobInput(e.target.value, dobText))
                  clearFieldError('dob')
                }}
                onBlur={() => handleBlur('dob')}
              />
              <FieldError field="dob" />
              {dobLong && !fieldErrors.dob && (
                <p id="field-dob-readback" className="dob-readback">
                  {dobLong}
                </p>
              )}
            </>
          )}

          {needsCard && (
            <>
              <p className="eyebrow">Card</p>
              {stripeEnabled ? (
                <StripeCardField
                  ref={cardRef}
                  wallet={{ beforeOpen: beforeWalletOpen, onToken: (token) => submit(token) }}
                />
              ) : (
                <>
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
                </>
              )}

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
                  I authorize the bar I order from to charge this card through Coaster for orders
                  I place, without re-entering it. Each order is held when I place it and charged
                  when my drink is handed over, or about 20 minutes after it's ready if I don't
                  pick it up (I'll get a text first). See the{' '}
                  <a href="/terms" target="_blank" rel="noopener">
                    Terms
                  </a>
                  .
                </span>
              </label>
              <FieldError field="consent" />

              {/* Only for someone who already has a card — for a first card
                  there is nothing to make it the default of. Unchecked by
                  default on purpose: a round put on a friend's card should
                  not become what every future order charges. */}
              {usingOtherCard && (
                <label className="consent-row">
                  <input
                    type="checkbox"
                    checked={setAsDefault}
                    onChange={(e) => setSetAsDefault(e.target.checked)}
                  />
                  <span>
                    Use this card for my future orders too. Otherwise it's just for this one, and
                    your saved card stays put.
                  </span>
                </label>
              )}
            </>
          )}
        </div>
      )}

      {error && <p className="field-error">{error}</p>}

      {/* Hidden when there is nothing left to fill. */}
      {import.meta.env.DEV && requiredFields().length > 0 && (
        <button type="button" className="dev-fill" onClick={devFill}>
          Fill test data <span>— dev only, no real charge</span>
        </button>
      )}

      {/* Always enabled, whatever the lookup is doing. A button that goes
          dead while a background request the patron never asked for is in
          flight is indistinguishable from a broken page. */}
      <button
        className="btn btn-primary btn-lg btn-block"
        disabled={busy}
        onClick={phase === 'confirm' && !usingOtherCard ? placeOrder : () => submit()}
      >
        {busy
          ? patron
            ? 'Placing order…'
            : 'Sending code…'
          : patron
            ? `Place order · ${totalLabel}`
            : `Continue · ${totalLabel}`}
      </button>
    </Layout>
  )
}
