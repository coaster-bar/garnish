import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Layout } from '../../../components/Layout'
import { PinEntry } from '../../../components/PinEntry'
import { ApiError, api, PATRON_TOKEN_KEY } from '../../../lib/api-client'
import { formatPhone } from '../../../lib/format'
import { normalizeUsPhone } from '../../../lib/phone'
import { useVenueSlug, venuePath } from '../../../lib/venue'

const CODE_LENGTH = 6
const RESEND_COOLDOWN = 15

type LocationState = { phone: string; returnTo?: string } | undefined

export function Verify() {
  const navigate = useNavigate()
  const slug = useVenueSlug()
  const location = useLocation()
  const state = location.state as LocationState

  const [phone, setPhone] = useState(state?.phone ?? null)
  const [returnTo] = useState(state?.returnTo ?? null)
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [cooldown, setCooldown] = useState(RESEND_COOLDOWN)

  // Correcting the number happens here rather than by sending the patron
  // back a screen. Going back would mean re-entering everything the previous
  // screen collected — at checkout that is a card as well as a number — and a
  // mistyped digit is not worth that. The typo is also the moment they're most
  // likely to give up: they are waiting for a text that can never arrive.
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [draftError, setDraftError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)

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
    await api.requestOtp(slug, phone!)
    setCode('')
    setError(null)
    setCooldown(RESEND_COOLDOWN)
  }

  function startEditing() {
    // Seeded with the number they're stuck on, so fixing one wrong digit is
    // an edit rather than a re-type.
    setDraft(formatPhone(phone!))
    setDraftError(null)
    setEditing(true)
  }

  async function sendToNewNumber() {
    if (sending) return
    const e164 = normalizeUsPhone(draft)
    if (!e164) {
      setDraftError('Enter a 10-digit US mobile number.')
      return
    }

    setSending(true)
    setDraftError(null)
    try {
      await api.requestOtp(slug, e164)
      setPhone(e164)
      setEditing(false)
      // A code for the old number must not be accepted against the new one.
      setCode('')
      setError(null)
      // The cooldown restarts because a fresh message just went out.
      setCooldown(RESEND_COOLDOWN)
    } catch (err) {
      setDraftError(err instanceof ApiError ? err.message : 'Something went wrong')
    } finally {
      setSending(false)
    }
  }

  if (editing) {
    return (
      <Layout title="Verify">
        <p className="eyebrow">Send the code to</p>
        <input
          className={`auth-input ${draftError ? 'auth-input-invalid' : ''}`}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="(555) 555-5555"
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value)
            setDraftError(null)
          }}
          autoFocus
        />
        {draftError && <p className="field-error">{draftError}</p>}

        <button
          className="btn btn-primary btn-lg btn-block"
          disabled={sending}
          onClick={sendToNewNumber}
        >
          {sending ? 'Sending…' : 'Send code'}
        </button>
        <button className="link-button" onClick={() => setEditing(false)}>
          Cancel
        </button>
      </Layout>
    )
  }

  return (
    <Layout title="Verify">
      <PinEntry
        length={CODE_LENGTH}
        filled={code.length}
        error={error}
        onDigit={press}
        onBackspace={() => setCode(code.slice(0, -1))}
        label="Verification code"
        lead={
          <>
            <p className="eyebrow">Enter the code we texted to</p>
            <h1 className="auth-phone">{formatPhone(phone)}</h1>
          </>
        }
        footer={
          <div className="verify-actions">
            <button className="link-button" onClick={resend} disabled={cooldown > 0}>
              {cooldown > 0 ? `Resend code in ${cooldown}s` : 'Resend code'}
            </button>
            {/* Not behind the resend cooldown. That timer exists to stop repeat
                texts to the same number; someone who typed the wrong one is
                waiting on a message that is never coming, and making them sit
                through it is the worst possible moment to add a wait. */}
            <button className="link-button" onClick={startEditing}>
              Wrong number?
            </button>
          </div>
        }
      />
    </Layout>
  )
}
