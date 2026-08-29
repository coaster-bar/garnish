import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../lib/api-client'
import type { VenueSummary } from '../lib/types'

// Search runs on the server (name + address substring), debounced so a fast
// typist doesn't fire a request per keystroke. Client-side filtering would be
// snappier today with two seeded venues and wrong the moment the list is
// longer than one page.
const DEBOUNCE_MS = 200

type Props = {
  /** Where a venue row leads. Differs for patrons and staff. */
  to: (venue: VenueSummary) => string
  /**
   * Patron-side, a venue with web ordering off is shown but not linked — the
   * point of listing it is so someone searching for it learns it isn't taking
   * orders, rather than concluding the app has lost the bar. Staff still need
   * to reach their own venue's tablet either way.
   */
  requireOrdering?: boolean
}

export function VenueSearch({ to, requireOrdering = false }: Props) {
  const [query, setQuery] = useState('')
  const [venues, setVenues] = useState<VenueSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)

  // Responses can land out of order — a slow request for "the" arriving after
  // a fast one for "the annex" would overwrite the newer results with older
  // ones. Only the latest request is allowed to set state.
  const latest = useRef(0)

  useEffect(() => {
    const seq = ++latest.current
    setLoading(true)
    const timer = setTimeout(() => {
      api
        .listVenues(query)
        .then((result) => {
          if (seq !== latest.current) return
          setVenues(result)
          setFailed(false)
          setLoading(false)
        })
        .catch(() => {
          if (seq !== latest.current) return
          setFailed(true)
          setLoading(false)
        })
    }, DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [query])

  return (
    <>
      <input
        className="venue-search"
        type="search"
        inputMode="search"
        placeholder="Search bars by name or street"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        autoFocus
        aria-label="Search bars"
      />

      {failed ? (
        <p className="empty-state">Couldn't reach Coaster. Check your connection.</p>
      ) : venues.length === 0 ? (
        <p className="empty-state">
          {loading ? 'Loading…' : query ? `No bars match "${query}".` : 'No bars yet.'}
        </p>
      ) : (
        <ul className="venue-list">
          {venues.map((venue) => {
            const closed = requireOrdering && !venue.web_ordering_enabled
            const inner = (
              <>
                {venue.image_url ? (
                  <img className="venue-thumb" src={venue.image_url} alt="" loading="lazy" />
                ) : (
                  <div className="venue-thumb venue-thumb-empty" aria-hidden="true" />
                )}
                <span className="venue-text">
                  <span className="venue-name">{venue.name}</span>
                  {venue.address && <span className="venue-address">{venue.address}</span>}
                  {closed && <span className="venue-flag">Not taking orders right now</span>}
                </span>
              </>
            )
            return (
              <li key={venue.slug} className={`venue-row ${closed ? 'venue-row-closed' : ''}`}>
                {closed ? (
                  <div className="venue-link" aria-disabled="true">
                    {inner}
                  </div>
                ) : (
                  <Link className="venue-link" to={to(venue)}>
                    {inner}
                  </Link>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
