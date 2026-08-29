import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Layout } from '../../components/Layout'
import { api, ApiError, PLATFORM_TOKEN_KEY } from '../../lib/api-client'

/**
 * The only door into /platform.
 *
 * Not the tablet's PIN pad, deliberately. That one is four digits on a
 * numeric keypad because a bartender taps it a dozen times a shift with wet
 * hands; this is one long shared secret typed by one person occasionally, so
 * it gets a password field and no on-screen keypad to shoulder-surf.
 *
 * Nothing in the app links here — reachable only by typing the URL. That is
 * convenience, not security: the PIN is the gate, and the backend rate-limits
 * it to ten attempts an hour across the whole route.
 */
export function PlatformLogin() {
  const navigate = useNavigate()
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!pin || busy) return
    setBusy(true)
    setError(null)
    try {
      const { token } = await api.platformLogin(pin)
      localStorage.setItem(PLATFORM_TOKEN_KEY, token)
      navigate('/platform/venues', { replace: true })
    } catch (err) {
      // 404 means the console is switched off (no PLATFORM_ADMIN_PIN set),
      // and it is worth saying so plainly rather than showing "wrong PIN" to
      // someone whose PIN is fine and whose deploy is not configured.
      if (err instanceof ApiError && err.status === 404) {
        setError('The platform console is not enabled on this deployment.')
      } else if (err instanceof ApiError && err.status === 429) {
        setError('Too many attempts. Try again later.')
      } else {
        setError('Wrong PIN.')
      }
      setPin('')
      setBusy(false)
    }
  }

  return (
    <Layout title="Platform">
      <form className="platform-login" onSubmit={submit}>
        <h1>Coaster platform</h1>
        <label className="field-label">
          <span>PIN</span>
          <input
            className="auth-input"
            type="password"
            value={pin}
            autoFocus
            autoComplete="current-password"
            onChange={(e) => setPin(e.target.value)}
          />
        </label>
        {error && <p className="field-error">{error}</p>}
        <button className="btn btn-primary btn-block" type="submit" disabled={!pin || busy}>
          {busy ? 'Checking…' : 'Enter'}
        </button>
      </form>
    </Layout>
  )
}
