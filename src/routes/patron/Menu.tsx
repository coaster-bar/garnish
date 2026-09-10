import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Layout } from '../../components/Layout'
import { api } from '../../lib/api-client'
import { addToCart, getCart, quantityOf, removeFromCart, type CartUnit } from '../../lib/cart'
import { renderMarkdown } from '../../lib/markdown'
import { unitPriceCents } from '../../lib/modifiers'
import { menuItemsById } from '../../lib/menu'
import { useVenueSlug, venuePath } from '../../lib/venue'
import type { Menu as MenuData, VenuePublic } from '../../lib/types'

// Sections come from the server already ordered and labelled — the breakdown,
// including "Most ordered", is entirely the venue's own configuration, set on
// the bar's menu screen rather than computed. This screen only draws them.

// Matches .app-header's real rendered height (padding + line box) — the
// space the section list actually has to fit in below the sticky header.
const HEADER_HEIGHT = 58
// .app-main's padding is static in the CSS regardless of cart state, so it
// always costs this much vertical space whether or not the sticky bar shows.
const MAIN_VERTICAL_PADDING = 120

export function Menu() {
  const slug = useVenueSlug()
  const [menu, setMenu] = useState<MenuData | null>(null)
  const [cart, setCart] = useState<CartUnit[]>(getCart(slug))
  const [venue, setVenue] = useState<VenuePublic | null>(null)
  // Whether the whole menu already fits below the header without scrolling —
  // if it does, jump links to sections the patron can already see are just
  // noise, so the nav is worth showing only once there's something to jump to.
  const [needsNav, setNeedsNav] = useState(false)
  const sectionsRef = useRef<HTMLDivElement>(null)
  const navRef = useRef<HTMLElement>(null)

  useEffect(() => {
    api.getVenue(slug).then(setVenue).catch(() => setVenue(null))
    api.getMenu(slug).then(setMenu).catch(() => setMenu(null))
  }, [slug])

  const sections = menu?.sections ?? []
  const byId = menuItemsById(menu)

  // Measured against the section list alone (not the nav, which is what
  // we're deciding whether to show) so the decision can't flip itself on by
  // adding its own height to the page.
  useEffect(() => {
    function checkFit() {
      const el = sectionsRef.current
      if (!el) return
      const available = window.innerHeight - HEADER_HEIGHT - MAIN_VERTICAL_PADDING
      setNeedsNav(el.scrollHeight > available)
    }
    checkFit()
    window.addEventListener('resize', checkFit)
    return () => window.removeEventListener('resize', checkFit)
  }, [sections])

  // Chips are deliberately scrollbar-less, but a plain mouse's wheel only
  // fires vertical deltas — without this, there's no way to reach a chip
  // past the fold on a desktop trackpad-less mouse. Wired up as a native
  // listener rather than React's onWheel prop: React always registers
  // onWheel as passive, so preventDefault below would be a silent no-op and
  // the page would scroll out from under the chip row at the same time.
  useEffect(() => {
    const el = navRef.current
    if (!el || !needsNav) return
    function onWheel(e: globalThis.WheelEvent) {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return
      e.preventDefault()
      el!.scrollLeft += e.deltaY
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [needsNav])

  // One entry per drink now, not per line with a quantity — see lib/cart.ts.
  const cartCount = cart.length
  /**
   * The venue's cap on drinks in one order, once it's known.
   *
   * Undefined until /public/venues/{slug} lands, and undefined means no
   * client-side cap rather than a guessed 5 — a venue that raised its cap
   * shouldn't have its patrons blocked at the platform default for the
   * hundred milliseconds the fetch takes, and the checkout enforces the real
   * number either way. This only exists to say no earlier, and more kindly,
   * than a rejected order can.
   */
  const drinkLimit = venue?.max_drinks_per_order
  const atLimit = drinkLimit !== undefined && cartCount >= drinkLimit
  // Priced off the deduped map, not by walking sections — an item appears in
  // both "Most ordered" and its own section, and summing the sections would
  // charge for it twice. Per unit, since two of the same drink can be built
  // differently and cost differently once they reach the cart.
  const subtotalCents = cart.reduce((sum, unit) => {
    const item = byId.get(unit.menuItemId)
    return sum + (item ? unitPriceCents(item, unit.selections) : 0)
  }, 0)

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
      {/* One row of chips, scrolled horizontally rather than wrapped: a menu
          with six sections must not push the first drink off the screen. Only
          worth showing once the list itself needs scrolling to see in full —
          otherwise these are jump links to sections already on screen. */}
      {sections.length > 1 && needsNav && (
        <nav className="section-nav" aria-label="Menu sections" ref={navRef}>
          {sections.map((section) => (
            <button key={section.key} className="section-chip" onClick={() => jumpTo(section.key)}>
              {section.label}
            </button>
          ))}
        </nav>
      )}

      {menu && sections.length === 0 && <p className="empty-state">No drinks on the menu yet.</p>}

      <div ref={sectionsRef}>
        {sections.map((section) => (
          <section key={section.key} className="menu-section">
            <h2 className="section-heading" id={`section-${section.key}`}>
              {section.label}
            </h2>
            <ul className="menu-list">
              {section.items.map((item) => {
                const qty = quantityOf(cart, item.id)
                return (
                  <li key={item.id} className="menu-row">
                    {/* The name/price/stepper line keeps its own row, and the
                        description sits under all of it rather than beside the
                        name — a description squeezed into the column left of a
                        fixed-width stepper is two words per line on a phone. */}
                    <div className="menu-row-main">
                      <div className="menu-row-info">
                        {/* Decorative: alt is empty because the name sits right
                            beside it, and a screen reader announcing the drink
                            twice is worse than not announcing the picture. An
                            item without art keeps the same box, so one missing
                            photo doesn't step the whole column sideways. */}
                        {item.image_url ? (
                          <img className="menu-thumb" src={item.image_url} alt="" loading="lazy" />
                        ) : (
                          <div className="menu-thumb menu-thumb-empty" aria-hidden="true" />
                        )}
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
                            disabled={atLimit}
                            aria-label={`Add ${item.name}`}
                          >
                            +
                          </button>
                        </div>
                      </div>
                    </div>
                    {/* Optional, and optional all the way down: no venue has
                        to write one, and a drink without one renders exactly
                        as it did before descriptions existed. Markdown is a
                        deliberately small subset rendered to elements, never
                        to HTML — see lib/markdown.tsx for why. */}
                    {item.description && (
                      <p className="menu-desc">{renderMarkdown(item.description)}</p>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </div>

      {cartCount > 0 && (
        <div className="sticky-bar">
          {/* The cap is explained here rather than beside every disabled `+`:
              on a phone the sticky bar is the one thing always in a thumb's
              reach, and a row-level message would repeat itself down the
              whole menu. aria-live so the reason is announced at the moment
              the buttons go dead, not just painted for sighted patrons. */}
          <span>
            {atLimit ? (
              <span className="sticky-bar-limit" aria-live="polite">
                {drinkLimit} drinks max per order · ${(subtotalCents / 100).toFixed(2)}
              </span>
            ) : (
              <>
                {cartCount} item{cartCount > 1 ? 's' : ''} · ${(subtotalCents / 100).toFixed(2)}
              </>
            )}
          </span>
          <Link to={venuePath(slug, '/order/cart')} className="btn btn-primary">
            View cart
          </Link>
        </div>
      )}
    </Layout>
  )
}
