import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Layout } from '../../../components/Layout'
import { StatusBadge } from '../../../components/StatusBadge'
import { api } from '../../../lib/api-client'
import { useVenueSlug, venuePath } from '../../../lib/venue'
import type { OrderSummary } from '../../../lib/types'

// The patron's own orders, across every venue — a patron is platform-global,
// and an order they're still waiting on at the bar next door is exactly the
// thing this screen exists to surface.
//
// It opens on what someone standing in a bar actually came here for: the
// order they're waiting on. The filters are for the other times.

type Scope = 'live' | 'past' | 'all'

const SCOPES: { value: Scope; label: string }[] = [
  { value: 'live', label: 'In progress' },
  { value: 'past', label: 'Completed' },
  { value: 'all', label: 'All' },
]

// Still polling, for the same reason OrderStatus does: no push channel, and
// SMS is the real-time path (spec §8). Slower here — this is a list someone
// scrolls, not a screen they stand and watch.
const POLL_MS = 10000

export function AccountOrders() {
  const slug = useVenueSlug()
  const [scope, setScope] = useState<Scope>('live')
  const [orders, setOrders] = useState<OrderSummary[] | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout>

    async function poll() {
      try {
        const rows = await api.listMyOrders(scope)
        if (cancelled) return
        setOrders(rows)
        setFailed(false)
      } catch {
        if (cancelled) return
        setFailed(true)
      }
      // Only the live view moves on its own. A completed order is not going
      // to change while someone reads it.
      if (!cancelled && scope !== 'past') timer = setTimeout(poll, POLL_MS)
    }

    setOrders(null)
    poll()
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [scope])

  // The most recent live order gets pulled out and shown whole. It's what
  // someone standing at a bar opened this screen for, and making them pick it
  // out of a list is making them work for the one thing they wanted.
  const featured = scope === 'live' ? orders?.[0] : undefined
  const rest = featured ? orders!.slice(1) : (orders ?? [])

  return (
    <Layout title="Your orders">
      <nav className="section-nav" aria-label="Filter orders">
        {SCOPES.map((option) => (
          <button
            key={option.value}
            className={`section-chip ${scope === option.value ? 'section-chip-active' : ''}`}
            aria-pressed={scope === option.value}
            onClick={() => setScope(option.value)}
          >
            {option.label}
          </button>
        ))}
      </nav>

      {failed && <p className="empty-state">Couldn't reach Coaster. Check your connection.</p>}

      {!failed && orders === null && <p className="empty-state">Loading…</p>}

      {!failed && orders?.length === 0 && (
        <p className="empty-state">
          {scope === 'live'
            ? "Nothing in progress. Your finished orders are under Completed."
            : scope === 'past'
              ? 'No completed orders yet.'
              : "You haven't ordered yet."}
        </p>
      )}

      {featured && (
        <Link
          to={venuePath(featured.venue_slug, `/order/status/${featured.id}`)}
          className="order-featured"
        >
          <div className="order-featured-head">
            <span className="order-handle">{featured.order_handle}</span>
            <StatusBadge status={featured.status} />
          </div>
          <p className="order-featured-venue">{featured.venue_name}</p>
          <ul className="order-items">
            {featured.items.map((item, i) => (
              <li key={i}>
                {item.quantity}× {item.name}
              </li>
            ))}
          </ul>
          <div className="order-featured-foot">
            <span>${(featured.total_cents / 100).toFixed(2)}</span>
            <span className="lookup-note">Tap for your token and receipt</span>
          </div>
        </Link>
      )}

      {rest.length > 0 && (
        <ul className="order-history">
          {rest.map((order) => (
            <li key={order.id}>
              <Link
                to={venuePath(order.venue_slug, `/order/status/${order.id}`)}
                className="order-history-row"
              >
                <div className="order-history-main">
                  <span className="order-history-venue">{order.venue_name}</span>
                  <span className="order-history-items">
                    {order.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                  </span>
                  <span className="lookup-note">{formatWhen(order.created_at)}</span>
                </div>
                <div className="order-history-side">
                  <StatusBadge status={order.status} />
                  <span className="order-history-total">
                    ${(order.total_cents / 100).toFixed(2)}
                  </span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <Link className="link-button" to={venuePath(slug, '/order')}>
        Back to the menu
      </Link>
    </Layout>
  )
}

/**
 * "9:42 PM" for tonight, a date for anything older.
 *
 * A bar list is read at the bar: for an order placed twenty minutes ago the
 * useful fact is the time, and a date on every row is noise. Anything not
 * from today gets the date, because then the day is the useful fact.
 */
function formatWhen(iso: string): string {
  const at = new Date(iso)
  const today = new Date()
  const sameDay =
    at.getFullYear() === today.getFullYear() &&
    at.getMonth() === today.getMonth() &&
    at.getDate() === today.getDate()

  return sameDay
    ? at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : at.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
