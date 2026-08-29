import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Layout } from '../../components/Layout'
import { api, ApiError } from '../../lib/api-client'
import type { PlatformVenue } from '../../lib/types'

/**
 * Which bar's deck are we holding?
 *
 * Cards are venue-scoped (cards.venue_id is NOT NULL), so nothing on the card
 * screen is answerable until this is settled. Unlike the patron index this
 * lists every venue whatever its status — provisioning a deck for a bar that
 * has not opened yet is the normal case, not an edge one.
 */
export function PlatformVenuePicker() {
  const navigate = useNavigate()
  const [venues, setVenues] = useState<PlatformVenue[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api
      .listPlatformVenues()
      .then(setVenues)
      .catch((err) => {
        if (err instanceof ApiError && (err.status === 401 || err.status === 404)) {
          navigate('/platform', { replace: true })
          return
        }
        setError("Couldn't load venues.")
      })
  }, [navigate])

  return (
    <Layout title="Platform">
      <div className="index-head">
        <h1>Venues</h1>
        <p className="auth-copy">Pick a bar to manage its card deck.</p>
      </div>

      {error && <p className="empty-state">{error}</p>}
      {!venues && !error && <p className="empty-state">Loading…</p>}

      {venues && (
        <ul className="venue-list">
          {venues.map((venue) => (
            <li key={venue.slug} className="venue-row">
              <Link className="venue-link" to={`/platform/${venue.slug}/cards`}>
                <span className="venue-text">
                  <span className="venue-name">{venue.name}</span>
                  {venue.address && <span className="venue-address">{venue.address}</span>}
                  <span className="venue-flag">
                    {venue.card_count} {venue.card_count === 1 ? 'card' : 'cards'} · {venue.status}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Layout>
  )
}
