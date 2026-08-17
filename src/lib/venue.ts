import { useParams } from 'react-router-dom'

// The venue is now a route parameter, not a constant.
//
// It used to be a hardcoded slug, which was fine while the only way in was a
// QR code on one bar's coaster. The index changes that: a person can open
// coaster.bar, search, and walk into any venue — so every screen has to know
// which one it is on, and every stored artifact (cart, pending checkout) has
// to be scoped to it or it follows them to the next bar.

/** The slug of the venue whose route we're inside. */
export function useVenueSlug(): string {
  const { slug } = useParams<{ slug: string }>()
  // Every caller sits under /v/:slug or /admin/:slug, so a missing slug is a
  // routing bug. Failing loudly beats quietly requesting /venues/undefined.
  if (!slug) throw new Error('useVenueSlug() called outside a venue-scoped route')
  return slug
}

/** Path builders — the single place the URL shape is written down. */
export const venuePath = (slug: string, sub = '') => `/v/${slug}${sub}`
export const adminPath = (slug: string, sub = '') => `/admin/${slug}${sub}`
