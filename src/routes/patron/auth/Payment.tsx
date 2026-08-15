import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Layout } from '../../../components/Layout'
import { ApiError, api, PATRON_TOKEN_KEY } from '../../../lib/api-client'

export function Payment() {
  const navigate = useNavigate()
  const [cardNumber, setCardNumber] = useState('')
  const [expiry, setExpiry] = useState('')
  const [cvv, setCvv] = useState('')
  const [consent, setConsent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!localStorage.getItem(PATRON_TOKEN_KEY)) navigate('/auth')
  }, [navigate])

  const valid = cardNumber.replace(/\D/g, '').length >= 12 && expiry.length >= 4 && cvv.length >= 3 && consent

  async function submit() {
    if (!valid || submitting) return
    setSubmitting(true)
    setError(null)
    try {
      await api.savePaymentMethod(cardNumber)
      navigate('/order')
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Layout title="Payment method">
      <p className="eyebrow">Save a card</p>
      <p className="auth-copy">Charged for SMS and web orders. Stored once, not re-entered per round.</p>

      <input
        className="auth-input"
        inputMode="numeric"
        placeholder="Card number"
        value={cardNumber}
        onChange={(e) => setCardNumber(e.target.value)}
      />
      <div className="auth-row">
        <input className="auth-input" placeholder="MM/YY" value={expiry} onChange={(e) => setExpiry(e.target.value)} />
        <input className="auth-input" inputMode="numeric" placeholder="CVV" value={cvv} onChange={(e) => setCvv(e.target.value)} />
      </div>

      <label className="consent-row">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span>I authorize Coaster to charge this card for orders I place by text or web, including future off-session charges.</span>
      </label>

      {error && <p className="field-error">{error}</p>}

      <button className="btn btn-primary btn-lg btn-block" disabled={!valid || submitting} onClick={submit}>
        {submitting ? 'Saving…' : 'Save & start ordering'}
      </button>
    </Layout>
  )
}
