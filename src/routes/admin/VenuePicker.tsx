import { Layout } from '../../components/Layout'
import { VenueSearch } from '../../components/VenueSearch'
import { adminPath } from '../../lib/venue'

// Staff pick a venue before a PIN pad can be shown at all: the staff list and
// the tablet login are both venue-scoped (/admin/venues/{slug}/staff), so
// "who's on?" is unanswerable until we know which bar is asking.
//
// In practice a tablet lands here once and then lives on /admin/{slug}/queue.
export function AdminVenuePicker() {
  return (
    <Layout title="Staff">
      <div className="index-head">
        <h1>Which bar?</h1>
        <p className="auth-copy">Pick this tablet's venue, then sign in with your PIN.</p>
      </div>

      {/* Unlike the patron index, a venue with web ordering switched off is
          still reachable here — that switch is one of the things staff come
          to the tablet to deal with. */}
      <VenueSearch to={(venue) => adminPath(venue.slug)} />
    </Layout>
  )
}
