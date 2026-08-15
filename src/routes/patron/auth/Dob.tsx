import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Layout } from '../../../components/Layout'
import { ApiError, api, PATRON_TOKEN_KEY } from '../../../lib/api-client'

export function Dob() {
  const navigate = useNavigate()
  const [dob, setDob] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!localStorage.getItem(PATRON_TOKEN_KEY)) navigate('/auth')
  }, [navigate])

  async function submit() {
    if (!dob || submitting) return
    setSubmitting(true)
    setError(null)
    try {
      await api.submitDob(dob)
      navigate('/auth/payment')
    } catch (err) {
      // Backend's 422 message includes the venue's actual age-gate minimum
      // (e.g. "Must be 21+ to use Coaster") — surfaced directly, not
      // hardcoded here.
      setError(err instanceof ApiError ? err.message : 'Something went wrong')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Layout title="Date of birth">
      <p className="eyebrow">Confirm your date of birth</p>
      <p className="auth-copy">Required to serve alcohol.</p>
      <input
        className="auth-input"
        type="date"
        value={dob}
        onChange={(e) => {
          setDob(e.target.value)
          setError(null)
        }}
      />
      {error && <p className="field-error">{error}</p>}
      <button className="btn btn-primary btn-lg btn-block" disabled={!dob || submitting} onClick={submit}>
        Continue
      </button>
    </Layout>
  )
}
