import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Layout } from '../../components/Layout'
import { api, PATRON_TOKEN_KEY } from '../../lib/api-client'
import { formatPhone } from '../../lib/format'
import type { PatronMe, VenuePublic } from '../../lib/types'

export function Landing() {
  const [venue, setVenue] = useState<VenuePublic | null>(null)
  const [patron, setPatron] = useState<PatronMe | null>(null)

  useEffect(() => {
    api.getVenue().then(setVenue).catch(() => setVenue(null))
    if (localStorage.getItem(PATRON_TOKEN_KEY)) {
      api.getMe().then(setPatron).catch(() => setPatron(null))
    }
  }, [])

  const ready = !!(patron?.dob && patron?.has_payment_method)

  return (
    <Layout>
      <div className="landing">
        <p className="eyebrow">You scanned the coaster at</p>
        <h1>{venue?.name ?? '…'}</h1>

        {/* No auth gate. Browsing is free; details are asked for at checkout. */}
        <Link to="/order" className="btn btn-primary btn-lg">
          View menu
        </Link>
        {ready && <p className="signed-in-as">Signed in as {formatPhone(patron!.phone)}</p>}

        <Link to="/admin" className="staff-link">
          Staff login
        </Link>
      </div>
    </Layout>
  )
}
