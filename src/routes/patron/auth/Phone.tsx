import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Layout } from '../../../components/Layout'
import { ApiError, api } from '../../../lib/api-client'
import { EMPTY_PHONE, phoneProblem, phoneToE164, type PhoneValue } from '../../../lib/phone'
import { PhoneField } from '../../../components/PhoneField'
import { useVenueSlug, venuePath } from '../../../lib/venue'
import { SmsConsent } from '../../../components/SmsConsent'

export function Phone() {
  const navigate = useNavigate()
  const slug = useVenueSlug()
  const [phone, setPhone] = useState<PhoneValue>(EMPTY_PHONE)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function submit() {
    if (submitting) return
    // The button stays enabled, so a rejection says why instead of doing
    // nothing (see lib/phone.ts for why that matters).
    const e164 = phoneToE164(phone)
    if (!e164) {
      setError(phoneProblem(phone))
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
      <PhoneField
        value={phone}
        invalid={!!error}
        onChange={(next) => {
          setPhone(next)
          setError(null)
        }}
        autoFocus
      />
      {error && <p className="field-error">{error}</p>}
      <SmsConsent />
      <button className="btn btn-primary btn-lg btn-block" disabled={submitting} onClick={submit}>
        {submitting ? 'Sending…' : 'Continue'}
      </button>
    </Layout>
  )
}
