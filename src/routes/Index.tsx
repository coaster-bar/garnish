import { Link } from 'react-router-dom'
import { Layout } from '../components/Layout'
import { VenueSearch } from '../components/VenueSearch'
import { venuePath } from '../lib/venue'

// The root of the app: find your bar.
//
// This is the path for someone who opened coaster.bar without a coaster in
// front of them. The scanned path — a QR straight to /v/{slug} — is still the
// primary one and skips this screen entirely; spec §5's whole premise is that
// a patron arrives already standing in a venue.
export function VenueIndex() {
  return (
    <Layout>
      <div className="index-head">
        <h1>Find your bar</h1>
        <p className="auth-copy">
          Order from your phone and get a text when your drink is up. Scanned a coaster? It takes you
          straight there.
        </p>
      </div>

      <VenueSearch to={(venue) => venuePath(venue.slug)} requireOrdering />

      <Link to="/admin" className="staff-link">
        Staff login
      </Link>
    </Layout>
  )
}
