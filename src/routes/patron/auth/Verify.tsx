import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Layout } from '../../../components/Layout'
import { NumericPad } from '../../../components/NumericPad'
import { CodeDots } from '../../../components/CodeDots'
import { api, PATRON_TOKEN_KEY } from '../../../lib/api-client'
import { formatPhone } from '../../../lib/format'
import { useVenueSlug, venuePath } from '../../../lib/venue'

const CODE_LENGTH = 6
const RESEND_COOLDOWN = 15

type LocationState = { phone: string; devCode: string | null; returnTo?: string } | undefined

export function Verify() {
  const navigate = useNavigate()
  const slug = useVenueSlug()
  const location = useLocation()
  const state = location.state as LocationState

  const [phone] = useState(state?.phone ?? null)
  const [returnTo] = useState(state?.returnTo ?? null)
  const [devCode, setDevCode] = useState(state?.devCode ?? null)
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [cooldown, setCooldown] = useState(RESEND_COOLDOWN)

  useEffect(() => {
    if (!phone) navigate(venuePath(slug, '/auth'))
  }, [phone, navigate, slug])

  useEffect(() => {
    if (cooldown <= 0) return
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000)
    return () => clearTimeout(t)
  }, [cooldown])

  if (!phone) return null

  async function press(digit: string) {
    setError(null)
    const next = (code + digit).slice(0, CODE_LENGTH)
    setCode(next)
    if (next.length === CODE_LENGTH) {
      try {
        const result = await api.verifyOtp(slug, phone!, next)
        localStorage.setItem(PATRON_TOKEN_KEY, result.token)
        // Checkout sent us here mid-order and is holding the rest of the
        // patron's details — go back and let it finish rather than dropping
        // them into a profile flow they have already completed.
        if (returnTo) navigate(returnTo, { replace: true })
        else navigate(venuePath(slug, result.profile_complete ? '/order' : '/order/cart'))
      } catch {
        setError("That code didn't match.")
        setTimeout(() => setCode(''), 400)
      }
    }
  }

  async function resend() {
    if (cooldown > 0) return
    const { dev_code } = await api.requestOtp(slug, phone!)
    setDevCode(dev_code)
    setCode('')
    setError(null)
    setCooldown(RESEND_COOLDOWN)
  }

  return (
    <Layout title="Verify">
      <p className="eyebrow">Enter the code we texted to</p>
      <h1 className="auth-phone">{formatPhone(phone)}</h1>

      {devCode && (
        <div className="dev-hint">
          Dev preview — no SMS actually sent. Code: <strong>{devCode}</strong>
        </div>
      )}

      <CodeDots length={CODE_LENGTH} filled={code.length} error={!!error} />
      {error && <p className="field-error">{error}</p>}

      <NumericPad onPress={press} onBackspace={() => setCode(code.slice(0, -1))} />

      <button className="link-button" onClick={resend} disabled={cooldown > 0}>
        {cooldown > 0 ? `Resend code in ${cooldown}s` : 'Resend code'}
      </button>
    </Layout>
  )
}
