import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Layout } from '../../components/Layout'
import { NumericPad } from '../../components/NumericPad'
import { CodeDots } from '../../components/CodeDots'
import { api, STAFF_TOKEN_KEY } from '../../lib/api-client'
import { adminPath, useVenueSlug } from '../../lib/venue'
import type { StaffOut } from '../../lib/types'

export function AdminLogin() {
  const navigate = useNavigate()
  const slug = useVenueSlug()
  const [staff, setStaff] = useState<StaffOut[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [pin, setPin] = useState('')
  const [error, setError] = useState(false)

  useEffect(() => {
    api.listStaff(slug).then(setStaff).catch(() => setStaff([]))
  }, [slug])

  async function press(digit: string) {
    setError(false)
    const next = (pin + digit).slice(0, 4)
    setPin(next)
    if (next.length === 4 && selected) {
      try {
        const result = await api.tabletLogin(slug, selected, next)
        localStorage.setItem(STAFF_TOKEN_KEY, result.token)
        navigate(adminPath(slug, '/queue'))
      } catch {
        setError(true)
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
      <p className="eyebrow">{staff.find((s) => s.id === selected)?.name}, enter your PIN</p>
      <CodeDots length={4} filled={pin.length} error={error} />
      <NumericPad onPress={press} onBackspace={() => setPin(pin.slice(0, -1))} />
      <button
        className="link-button"
        onClick={() => {
          setSelected(null)
          setPin('')
        }}
      >
        Not you?
      </button>
    </Layout>
  )
}
