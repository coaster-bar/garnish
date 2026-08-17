import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Layout } from '../../components/Layout'
import { api, PATRON_TOKEN_KEY } from '../../lib/api-client'
import { formatPhone } from '../../lib/format'
import { useVenueSlug, venuePath } from '../../lib/venue'
import type { PatronMe, VenuePublic } from '../../lib/types'

export function Landing() {
  const slug = useVenueSlug()
  const [venue, setVenue] = useState<VenuePublic | null>(null)
  const [patron, setPatron] = useState<PatronMe | null>(null)
  const [missing, setMissing] = useState(false)

  useEffect(() => {
    api.getVenue(slug).then(setVenue).catch(() => setMissing(true))
    if (localStorage.getItem(PATRON_TOKEN_KEY)) {
      api.getMe().then(setPatron).catch(() => setPatron(null))
    }
  }, [slug])

  const ready = !!(patron?.dob && patron?.has_payment_method)

  // A mistyped or retired slug is a real case now that these URLs get printed
  // on coasters — say so, and offer the index rather than sitting on "…".
  if (missing) {
    return (
      <Layout>
        <p className="empty-state">We couldn't find that bar.</p>
        <Link to="/" className="btn btn-primary btn-lg">
          Find your bar
        </Link>
      </Layout>
    )
  }

  return (
    <Layout>
      <div className="landing">
        <p className="eyebrow">You scanned the coaster at</p>
        <h1>{venue?.name ?? '…'}</h1>

        {/* No auth gate. Browsing is free; details are asked for at checkout. */}
        <Link to={venuePath(slug, '/order')} className="btn btn-primary btn-lg">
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
