import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Layout } from '../../../components/Layout'
import { ApiError, api } from '../../../lib/api-client'
import { CardError, expiryValid, formatExpiryInput, luhnValid, stripeEnabled, tokenizeCard } from '../../../lib/payments'
import { StripeCardField, type StripeCardFieldHandle } from '../../../components/StripeCardField'
import { useVenueSlug, venuePath } from '../../../lib/venue'
import type { PatronMe } from '../../../lib/types'

// Payment settings, reachable from the account menu.
//
// Checkout still collects a card when there isn't one — this is not a step in
// the ordering flow and never blocks it. It exists so a patron whose card
// expired, or who wants to switch cards, has somewhere to do that other than
// abandoning an order.

type Field = 'card' | 'expiry' | 'cvc'

export function AccountPayment() {
  const slug = useVenueSlug()
  const navigate = useNavigate()
  const [patron, setPatron] = useState<PatronMe | null>(null)
  const [cardNumber, setCardNumber] = useState('')
  const [expiry, setExpiry] = useState('')
  const [cvc, setCvc] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<Field, string>>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const cardRef = useRef<StripeCardFieldHandle>(null)

  useEffect(() => {
    api.getMe().then(setPatron).catch(() => setPatron(null))
  }, [])

  function validateField(field: Field): string | undefined {
    switch (field) {
      case 'card':
        return luhnValid(cardNumber.replace(/\D/g, '')) ? undefined : 'That card number doesn’t look right.'
      case 'expiry':
        return expiryValid(expiry) ? undefined : 'Check the expiry date (MM/YY).'
      case 'cvc':
        return /^\d{3,4}$/.test(cvc.trim()) ? undefined : 'Check the security code.'
    }
  }

  // Same rules as checkout, same moment: on blur, never while they're still
  // typing the field for the first time.
  function handleBlur(field: Field) {
    setFieldErrors((prev) => ({ ...prev, [field]: validateField(field) }))
  }

  function clearFieldError(field: Field) {
    setFieldErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev))
    setError(null)
    setSaved(false)
  }

  /** walletToken: from the Apple Pay / Google Pay sheet, in place of the card form. */
  async function save(walletToken?: string) {
    if (busy) return
    const problems: Partial<Record<Field, string>> = {}
    // The Payment Element validates itself, at tokenize().
    const fields: Field[] = stripeEnabled ? [] : ['card', 'expiry', 'cvc']
    for (const field of fields) problems[field] = validateField(field)
    const firstBad = walletToken ? undefined : fields.find((f) => problems[f])
    if (firstBad) {
      setFieldErrors(problems)
      document.getElementById(`pay-${firstBad}`)?.focus()
      return
    }

    setBusy(true)
    setError(null)
    try {
      // Card goes to the provider first; only the token reaches our backend.
      const token =
        walletToken ??
        (stripeEnabled ? await cardRef.current!.tokenize() : await tokenizeCard({ number: cardNumber, expiry, cvc }))
      setPatron(await api.savePaymentMethod(token))
      setCardNumber('')
      setExpiry('')
      setCvc('')
      setSaved(true)
    } catch (err) {
      if (err instanceof CardError) setError(err.message)
      else setError(err instanceof ApiError ? err.message : 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }

  const inputClass = (field: Field) => `auth-input ${fieldErrors[field] ? 'auth-input-invalid' : ''}`
  const FieldError = ({ field }: { field: Field }) =>
    fieldErrors[field] ? <p className="field-error">{fieldErrors[field]}</p> : null

  return (
    <Layout title="Payment">
      <div className="account-status">
        {/* The last four come from what the payment provider reports at
            attach time, stored alongside the token — never derived from a card
            number, which never reaches our side at all. */}
        <span className="account-status-label">Card on file</span>
        <span className={patron?.has_payment_method ? 'account-status-yes' : 'account-status-no'}>
          {patron?.card_last4 ? `•••• ${patron.card_last4}` : patron?.has_payment_method ? 'Yes' : 'None yet'}
        </span>
      </div>

      <p className="auth-copy">
        {patron?.has_payment_method
          ? 'Adding a card here replaces the one on file. Orders you have already placed are unaffected.'
          : 'Add a card now, or leave it — checkout will ask when you order.'}
      </p>

      {import.meta.env.DEV && !stripeEnabled && (
        <button
          type="button"
          className="dev-fill"
          onClick={() => {
            setCardNumber('4242 4242 4242 4242')
            setExpiry('12/34')
            setCvc('123')
            setFieldErrors({})
          }}
        >
          Fill test card <span>— dev only, no real charge</span>
        </button>
      )}

      {stripeEnabled ? (
        <StripeCardField ref={cardRef} wallet={{ beforeOpen: () => !busy, onToken: (token) => save(token) }} />
      ) : (
        <>
          <input
            id="pay-card"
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
              id="pay-expiry"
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
              id="pay-cvc"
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

      {error && <p className="field-error">{error}</p>}
      {saved && <p className="save-confirm">Card saved.</p>}

      <button className="btn btn-primary btn-lg btn-block" disabled={busy} onClick={() => save()}>
        {busy ? 'Saving…' : patron?.has_payment_method ? 'Replace card' : 'Save card'}
      </button>

      <button className="link-button" onClick={() => navigate(venuePath(slug, '/order'))}>
        Back to the menu
      </button>
    </Layout>
  )
}
