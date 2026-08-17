import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Layout } from '../../components/Layout'
import { api, PATRON_TOKEN_KEY } from '../../lib/api-client'
import { addToCart, getCart, removeFromCart, type CartLine } from '../../lib/cart'
import { formatPhone } from '../../lib/format'
import { menuItemsById } from '../../lib/menu'
import { useVenueSlug, venuePath } from '../../lib/venue'
import type { Menu as MenuData, PatronMe, VenuePublic } from '../../lib/types'

// Sections come from the server already ordered and labelled — the breakdown
// is the venue's configuration, and "Most ordered" needs order history the
// browser has no business querying. This screen only draws them.

export function Menu() {
  const navigate = useNavigate()
  const slug = useVenueSlug()
  const [menu, setMenu] = useState<MenuData | null>(null)
  const [cart, setCart] = useState<CartLine[]>(getCart(slug))
  const [patron, setPatron] = useState<PatronMe | null>(null)
  const [venue, setVenue] = useState<VenuePublic | null>(null)

  useEffect(() => {
    api.getVenue(slug).then(setVenue).catch(() => setVenue(null))
    api.getMenu(slug).then(setMenu).catch(() => setMenu(null))
    api.getMe().then(setPatron).catch(() => setPatron(null))
  }, [slug])

  const sections = menu?.sections ?? []
  const byId = menuItemsById(menu)

  const cartCount = cart.reduce((n, l) => n + l.quantity, 0)
  // Priced off the deduped map, not by walking sections — an item appears in
  // both "Most ordered" and its own section, and summing the sections would
  // charge for it twice.
  const subtotalCents = cart.reduce((sum, l) => {
    const item = byId.get(l.menuItemId)
    return sum + (item ? item.price_cents * l.quantity : 0)
  }, 0)

  function logout() {
    localStorage.removeItem(PATRON_TOKEN_KEY)
    // Stay on the menu — they're still standing in the bar, they just aren't
    // signed in any more, and checkout will ask again when it needs to.
    navigate(venuePath(slug, '/order'), { replace: true })
  }

  /**
   * Jump to a section.
   *
   * Deliberately not an <a href="#…">: the header is sticky, so the browser's
   * own anchor scroll parks the heading underneath it. scrollIntoView with a
   * scroll-margin-top on the heading (see global.css) lands it below instead.
   * It also leaves no #hash behind, so the back gesture still means "leave the
   * menu" rather than replaying every jump the patron made on the way down.
   */
  function jumpTo(key: string) {
    document.getElementById(`section-${key}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <Layout title={venue?.name ?? 'Menu'}>
      <div className="topbar">
        <span>{patron ? formatPhone(patron.phone) : ''}</span>
        {patron && (
          <button className="link-button" onClick={logout}>
            Log out
          </button>
        )}
      </div>

      {/* One row of chips, scrolled horizontally rather than wrapped: a menu
          with six sections must not push the first drink off the screen. */}
      {sections.length > 1 && (
        <nav className="section-nav" aria-label="Menu sections">
          {sections.map((section) => (
            <button key={section.key} className="section-chip" onClick={() => jumpTo(section.key)}>
              {section.label}
            </button>
          ))}
        </nav>
      )}

      {menu && sections.length === 0 && <p className="empty-state">No drinks on the menu yet.</p>}

      {sections.map((section) => (
        <section key={section.key} className="menu-section">
          <h2 className="section-heading" id={`section-${section.key}`}>
            {section.label}
          </h2>
          <ul className="menu-list">
            {section.items.map((item) => {
              const qty = cart.find((l) => l.menuItemId === item.id)?.quantity ?? 0
              return (
                <li key={item.id} className="menu-row">
                  <div className="menu-row-info">
                    <span className="menu-number">{item.number}</span>
                    <span className="menu-name">{item.name}</span>
                  </div>
                  <div className="menu-row-controls">
                    <span className="menu-price">${(item.price_cents / 100).toFixed(2)}</span>
                    <div className="stepper">
                      <button
                        onClick={() => setCart(removeFromCart(slug, item.id))}
                        disabled={qty === 0}
                        aria-label={`Remove ${item.name}`}
                      >
                        −
                      </button>
                      <span>{qty}</span>
                      <button
                        onClick={() => setCart(addToCart(slug, item.id))}
                        aria-label={`Add ${item.name}`}
                      >
                        +
                      </button>
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      ))}

      {cartCount > 0 && (
        <div className="sticky-bar">
          <span>
            {cartCount} item{cartCount > 1 ? 's' : ''} · ${(subtotalCents / 100).toFixed(2)}
          </span>
          <Link to={venuePath(slug, '/order/cart')} className="btn btn-primary">
            View cart
          </Link>
        </div>
      )}
    </Layout>
  )
}
