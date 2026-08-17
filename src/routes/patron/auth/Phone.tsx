import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Layout } from '../../../components/Layout'
import { ApiError, api } from '../../../lib/api-client'
import { normalizeUsPhone } from '../../../lib/phone'
import { useVenueSlug, venuePath } from '../../../lib/venue'

export function Phone() {
  const navigate = useNavigate()
  const slug = useVenueSlug()
  const [phone, setPhone] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function submit() {
    if (submitting) return
    // normalizeUsPhone rather than a bare ten-digit count, which silently
    // rejected "+1 203 555 0147" and "1 (203) 555-0147" — both eleven digits,
    // both what a person or an autofill routinely produces. And the button
    // stays enabled, so a rejection says why instead of doing nothing.
    const e164 = normalizeUsPhone(phone)
    if (!e164) {
      setError('Enter a 10-digit US mobile number.')
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      await api.requestOtp(slug, e164)
      navigate(venuePath(slug, '/auth/verify'), { state: { phone: e164 } })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Layout title="Sign in">
      <p className="eyebrow">Enter your phone number</p>
      <p className="auth-copy">We'll text you a code — no password needed.</p>
      <input
        className="auth-input"
        type="tel"
        inputMode="tel"
        placeholder="(555) 555-5555"
        value={phone}
        onChange={(e) => {
          setPhone(e.target.value)
          setError(null)
        }}
        autoFocus
      />
      {error && <p className="field-error">{error}</p>}
      <button className="btn btn-primary btn-lg btn-block" disabled={submitting} onClick={submit}>
        {submitting ? 'Sending…' : 'Continue'}
      </button>
    </Layout>
  )
}
