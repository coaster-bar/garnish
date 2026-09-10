import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Layout } from '../../components/Layout'
import { OrderLines } from '../../components/OrderLines'
import { api } from '../../lib/api-client'
import { getCart, type CartUnit } from '../../lib/cart'
import { mergePendingCheckout } from '../../lib/checkout'
import { computeTotalsPreview, type TipMode } from '../../lib/tipMath'
import { useVenueSlug, venuePath } from '../../lib/venue'
import { menuItemsById } from '../../lib/menu'
import { unitPriceCents } from '../../lib/modifiers'
import type { Menu as MenuData, VenuePublic } from '../../lib/types'

export function Cart() {
  const navigate = useNavigate()
  const slug = useVenueSlug()
  const [venue, setVenue] = useState<VenuePublic | null>(null)
  const [menu, setMenu] = useState<MenuData | null>(null)
  // Stateful now rather than read once: the drinks on this screen can be
  // edited here, and a subtotal computed from a snapshot taken at mount would
  // stop matching the list above it the first time someone drops the salt.
  const [cart, setCart] = useState<CartUnit[]>(getCart(slug))
  const [tipMode, setTipMode] = useState<TipMode>('default')
  const [customTip, setCustomTip] = useState('')

  useEffect(() => {
    api.getVenue(slug).then(setVenue).catch(() => setVenue(null))
    api.getMenu(slug).then(setMenu).catch(() => setMenu(null))
  }, [slug])

  const byId = menuItemsById(menu)
  // Per unit, because two of the same drink can now be built — and priced —
  // differently. Units whose item has left the menu are skipped here and
  // dropped at submit for the same reason (see toOrderLines).
  const subtotalCents = cart.reduce((sum, unit) => {
    const item = byId.get(unit.menuItemId)
    return sum + (item ? unitPriceCents(item, unit.selections) : 0)
  }, 0)

  const tip = useMemo<{ mode: TipMode; value?: number }>(() => {
    if (tipMode === 'flat' || tipMode === 'percent') return { mode: tipMode, value: Number(customTip) || 0 }
    return { mode: tipMode }
  }, [tipMode, customTip])

  const totals = venue
    ? computeTotalsPreview(subtotalCents, venue.tax_rate_percent, venue.default_gratuity_percent, tip)
    : { subtotalCents, taxCents: 0, tipCents: 0, totalCents: subtotalCents }

  /**
   * Over the venue's cap, checked here as well as on the menu screen.
   *
   * Not belt-and-braces: a cart lives in localStorage across sessions, so it
   * can predate the cap, predate the venue lowering it, or have been built on
   * a screen that hadn't loaded the venue yet. The menu stepper stops a
   * patron reaching this — this is for the carts that were already past it,
   * and it has to say so here rather than let them find out from a rejected
   * card at the end of checkout.
   */
  const overLimit = venue !== null && cart.length > venue.max_drinks_per_order

  // The tip is chosen here, with the drinks, and carried to checkout — it is
  // part of composing the order, not part of paying for it.
  function toCheckout() {
    mergePendingCheckout(slug, { tipMode: tip.mode, tipValue: tip.value })
    navigate(venuePath(slug, '/order/checkout'))
  }

  if (cart.length === 0) {
    return (
      <Layout title="Cart">
        <p className="empty-state">Your cart is empty.</p>
      </Layout>
    )
  }

  return (
    <Layout title="Cart">
      <OrderLines slug={slug} cart={cart} byId={byId} onChange={setCart} />

      {venue && (
        <div className="tip-section">
          <h2>Tip</h2>
          <div className="tip-presets">
            {venue.tip_presets.map((p) => {
              const active =
                p === venue.default_gratuity_percent
                  ? tipMode === 'default'
                  : tipMode === 'percent' && Number(customTip) === p
              return (
                <button
                  key={p}
                  className={`chip ${active ? 'chip-active' : ''}`}
                  onClick={() => {
                    if (p === venue.default_gratuity_percent) {
                      setTipMode('default')
                      setCustomTip('')
                    } else {
                      setTipMode('percent')
                      setCustomTip(String(p))
                    }
                  }}
                >
                  {p}%
                </button>
              )
            })}
            <button className={`chip ${tipMode === 'round' ? 'chip-active' : ''}`} onClick={() => setTipMode('round')}>
              Round up
            </button>
          </div>
          <label className="custom-tip">
            Custom $
            <input
              inputMode="decimal"
              placeholder="0.00"
              value={tipMode === 'flat' ? customTip : ''}
              onFocus={() => setTipMode('flat')}
              onChange={(e) => {
                setTipMode('flat')
                setCustomTip(e.target.value)
              }}
            />
          </label>
        </div>
      )}

      <div className="totals">
        <div>
          <span>Subtotal</span>
          <span>${(totals.subtotalCents / 100).toFixed(2)}</span>
        </div>
        <div>
          <span>Tax</span>
          <span>${(totals.taxCents / 100).toFixed(2)}</span>
        </div>
        <div>
          <span>Tip</span>
          <span>${(totals.tipCents / 100).toFixed(2)}</span>
        </div>
        <div className="totals-final">
          <span>Total</span>
          <span>${(totals.totalCents / 100).toFixed(2)}</span>
        </div>
      </div>

      {overLimit && (
        <p className="field-error" role="alert">
          {venue!.max_drinks_per_order} drinks max per order — remove {cart.length - venue!.max_drinks_per_order} to
          check out, or place the rest as a second order.
        </p>
      )}

      <button className="btn btn-primary btn-lg btn-block" onClick={toCheckout} disabled={overLimit}>
        {`Checkout · $${(totals.totalCents / 100).toFixed(2)}`}
      </button>
    </Layout>
  )
}
