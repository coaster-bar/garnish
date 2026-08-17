import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, PATRON_TOKEN_KEY } from '../lib/api-client'
import { useVenueSlug, venuePath } from '../lib/venue'

type Status = 'checking' | 'ready'

export function RequirePatron({ children }: { children: ReactNode }) {
  const navigate = useNavigate()
  const slug = useVenueSlug()
  const [status, setStatus] = useState<Status>('checking')

  useEffect(() => {
    let cancelled = false

    async function check() {
      if (!localStorage.getItem(PATRON_TOKEN_KEY)) {
        navigate(venuePath(slug, '/auth'))
        return
      }
      try {
        // Only a valid session is required. Profile completeness used to be
        // checked here and used to redirect into standalone DOB/payment
        // screens — but those details are now collected at checkout, so an
        // order cannot exist without them. Re-checking would only push a
        // patron with a live order back into a form they already filled in.
        await api.getMe()
        if (cancelled) return
        setStatus('ready')
      } catch {
        // Invalid/expired token, or the server's unreachable — either way,
        // back to the front of the auth flow.
        if (!cancelled) navigate(venuePath(slug, '/auth'))
      }
    }

    check()
    return () => {
      cancelled = true
    }
  }, [navigate, slug])

  if (status !== 'ready') return null
  return <>{children}</>
}
