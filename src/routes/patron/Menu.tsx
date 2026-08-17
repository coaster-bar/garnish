import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Layout } from '../../components/Layout'
import { api, PATRON_TOKEN_KEY } from '../../lib/api-client'
import { addToCart, getCart, removeFromCart, type CartLine } from '../../lib/cart'
import { formatPhone } from '../../lib/format'
import { useVenueSlug, venuePath } from '../../lib/venue'
import type { MenuItem, PatronMe, VenuePublic } from '../../lib/types'

export function Menu() {
  const navigate = useNavigate()
  const slug = useVenueSlug()
  const [menu, setMenu] = useState<MenuItem[]>([])
  const [cart, setCart] = useState<CartLine[]>(getCart(slug))
  const [patron, setPatron] = useState<PatronMe | null>(null)
  const [venue, setVenue] = useState<VenuePublic | null>(null)

  useEffect(() => {
    api.getVenue(slug).then(setVenue).catch(() => setVenue(null))
    api.getMenu(slug).then(setMenu).catch(() => setMenu([]))
    api.getMe().then(setPatron).catch(() => setPatron(null))
  }, [slug])

  const cartCount = cart.reduce((n, l) => n + l.quantity, 0)
  const subtotalCents = cart.reduce((sum, l) => {
    const item = menu.find((m) => m.id === l.menuItemId)
    return sum + (item ? item.price_cents * l.quantity : 0)
  }, 0)

  function logout() {
    localStorage.removeItem(PATRON_TOKEN_KEY)
    // Stay on the menu — they're still standing in the bar, they just aren't
    // signed in any more, and checkout will ask again when it needs to.
    navigate(venuePath(slug, '/order'), { replace: true })
  }

  return (
    <Layout title={venue?.name ?? 'Menu'}>
      <div className="topbar">
        <span>{patron ? formatPhone(patron.phone) : ''}</span>
        <button className="link-button" onClick={logout}>
          Log out
        </button>
      </div>

      <ul className="menu-list">
        {menu.map((item) => {
          const line = cart.find((l) => l.menuItemId === item.id)
          const qty = line?.quantity ?? 0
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
                  <button onClick={() => setCart(addToCart(slug, item.id))} aria-label={`Add ${item.name}`}>
                    +
                  </button>
                </div>
              </div>
            </li>
          )
        })}
      </ul>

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
