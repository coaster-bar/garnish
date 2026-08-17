import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Layout } from '../../../components/Layout'
import { ApiError, api } from '../../../lib/api-client'
import { useVenueSlug, venuePath } from '../../../lib/venue'

export function Phone() {
  const navigate = useNavigate()
  const slug = useVenueSlug()
  const [phone, setPhone] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const digits = phone.replace(/\D/g, '')
  const valid = digits.length === 10

  async function submit() {
    if (!valid || submitting) return
    setSubmitting(true)
    setError(null)
    try {
      const e164 = `+1${digits}`
      const { dev_code } = await api.requestOtp(slug, e164)
      navigate(venuePath(slug, '/auth/verify'), { state: { phone: e164, devCode: dev_code } })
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
        onChange={(e) => setPhone(e.target.value)}
        autoFocus
      />
      {error && <p className="field-error">{error}</p>}
      <button className="btn btn-primary btn-lg btn-block" disabled={!valid || submitting} onClick={submit}>
        {submitting ? 'Sending…' : 'Continue'}
      </button>
    </Layout>
  )
}
