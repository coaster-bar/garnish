import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, PATRON_TOKEN_KEY } from '../lib/api-client'

type Status = 'checking' | 'ready'

export function RequirePatron({ children }: { children: ReactNode }) {
  const navigate = useNavigate()
  const [status, setStatus] = useState<Status>('checking')

  useEffect(() => {
    let cancelled = false

    async function check() {
      if (!localStorage.getItem(PATRON_TOKEN_KEY)) {
        navigate('/auth')
        return
      }
      try {
        const me = await api.getMe()
        if (cancelled) return
        if (!me.dob) navigate('/auth/dob')
        else if (!me.has_payment_method) navigate('/auth/payment')
        else setStatus('ready')
      } catch {
        // Invalid/expired token, or the server's unreachable — either way,
        // back to the front of the auth flow.
        if (!cancelled) navigate('/auth')
      }
    }

    check()
    return () => {
      cancelled = true
    }
  }, [navigate])

  if (status !== 'ready') return null
  return <>{children}</>
}
