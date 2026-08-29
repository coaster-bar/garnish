import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Layout } from '../../components/Layout'
import { PinEntry } from '../../components/PinEntry'
import { api, STAFF_TOKEN_KEY } from '../../lib/api-client'
import { adminPath, useVenueSlug } from '../../lib/venue'
import type { StaffOut } from '../../lib/types'

export function AdminLogin() {
  const navigate = useNavigate()
  const slug = useVenueSlug()
  const [staff, setStaff] = useState<StaffOut[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api.listStaff(slug).then(setStaff).catch(() => setStaff([]))
  }, [slug])

  async function press(digit: string) {
    setError(null)
    const next = (pin + digit).slice(0, 4)
    setPin(next)
    if (next.length === 4 && selected) {
      try {
        const result = await api.tabletLogin(slug, selected, next)
        localStorage.setItem(STAFF_TOKEN_KEY, result.token)
        navigate(adminPath(slug, '/queue'))
      } catch {
        // Said out loud rather than left to the dots alone. A bartender who
        // mistyped and one whose PIN was changed on them see the same empty
        // row otherwise, and only one of those is worth retrying.
        setError("That PIN didn't match.")
        setTimeout(() => setPin(''), 400)
      }
    }
  }

  if (!selected) {
    return (
      <Layout title="Staff login">
        <p className="eyebrow">Who's on?</p>
        <div className="staff-grid">
          {staff.map((s) => (
            <button key={s.id} className="staff-tile" onClick={() => setSelected(s.id)}>
              <span className="staff-avatar">{s.name[0]}</span>
              {s.name}
            </button>
          ))}
        </div>
      </Layout>
    )
  }

  return (
    <Layout title="Enter PIN">
      <PinEntry
        length={4}
        filled={pin.length}
        error={error}
        onDigit={press}
        onBackspace={() => setPin(pin.slice(0, -1))}
        label="Staff PIN"
        lead={<p className="eyebrow">{staff.find((s) => s.id === selected)?.name}, enter your PIN</p>}
        footer={
          <button
            className="link-button"
            onClick={() => {
              setSelected(null)
              setPin('')
              setError(null)
            }}
          >
            Not you?
          </button>
        }
      />
    </Layout>
  )
}
