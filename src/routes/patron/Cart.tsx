import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Layout } from '../../components/Layout'
import { ApiError, api } from '../../lib/api-client'
import { clearCart, getCart } from '../../lib/cart'
import { computeTotalsPreview, type TipMode } from '../../lib/tipMath'
import type { MenuItem, VenuePublic } from '../../lib/types'

export function Cart() {
  const navigate = useNavigate()
  const [venue, setVenue] = useState<VenuePublic | null>(null)
  const [menu, setMenu] = useState<MenuItem[]>([])
  const [cart] = useState(getCart())
  const [tipMode, setTipMode] = useState<TipMode>('default')
  const [customTip, setCustomTip] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api.getVenue().then(setVenue).catch(() => setVenue(null))
    api.getMenu().then(setMenu).catch(() => setMenu([]))
  }, [])

  const lines = cart
    .map((line) => ({ line, item: menu.find((m) => m.id === line.menuItemId) }))
    .filter((x): x is { line: (typeof cart)[number]; item: MenuItem } => !!x.item)

  const subtotalCents = lines.reduce((sum, { line, item }) => sum + item.price_cents * line.quantity, 0)

  const tip = useMemo<{ mode: TipMode; value?: number }>(() => {
    if (tipMode === 'flat' || tipMode === 'percent') return { mode: tipMode, value: Number(customTip) || 0 }
    return { mode: tipMode }
  }, [tipMode, customTip])

  const totals = venue
    ? computeTotalsPreview(subtotalCents, venue.tax_rate_percent, venue.default_gratuity_percent, tip)
    : { subtotalCents, taxCents: 0, tipCents: 0, totalCents: subtotalCents }

  async function confirm() {
    if (submitting) return
    setSubmitting(true)
    setError(null)
    try {
      const order = await api.createOrder(
        lines.map(({ line }) => ({ menu_item_id: line.menuItemId, quantity: line.quantity })),
        tip.mode,
        tip.value,
      )
      clearCart()
      navigate(`/order/status/${order.id}`)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong')
      setSubmitting(false)
    }
  }

  if (lines.length === 0) {
    return (
      <Layout title="Cart">
        <p className="empty-state">Your cart is empty.</p>
      </Layout>
    )
  }

  return (
    <Layout title="Cart">
      <ul className="cart-list">
        {lines.map(({ line, item }) => (
          <li key={item.id} className="cart-row">
            <span>
              {line.quantity}× {item.name}
            </span>
            <span>${((item.price_cents * line.quantity) / 100).toFixed(2)}</span>
          </li>
        ))}
      </ul>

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

      {error && <p className="field-error">{error}</p>}

      <button className="btn btn-primary btn-lg btn-block" disabled={submitting} onClick={confirm}>
        {submitting ? 'Placing order…' : `Confirm & pay $${(totals.totalCents / 100).toFixed(2)}`}
      </button>
    </Layout>
  )
}
