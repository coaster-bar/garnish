import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Layout } from '../../components/Layout'
import { StatusBadge } from '../../components/StatusBadge'
import { api } from '../../lib/api-client'
import type { OrderOut } from '../../lib/types'

const POLL_MS = 3000
// `uncollected` is terminal for polling purposes only — nothing further will
// change without staff action, so there's no point holding the connection open.
const TERMINAL_STATUSES = new Set(['completed', 'uncollected', 'voided', 'refunded'])

export function OrderStatus() {
  const { orderId } = useParams()
  const [order, setOrder] = useState<OrderOut | null>(null)
  const [notFound, setNotFound] = useState(false)

  // Polls while the order is still live — no push/websocket channel yet, and
  // SMS is the only real-time notification path anyway (spec §8: Safari
  // can't push to a scanned tab). Short polling is the honest stand-in for
  // "the web view reflects what the bartender just did" until that exists.
  useEffect(() => {
    if (!orderId) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout>

    async function poll() {
      try {
        const result = await api.getOrder(orderId!)
        if (cancelled) return
        setOrder(result)
        if (!TERMINAL_STATUSES.has(result.status)) {
          timer = setTimeout(poll, POLL_MS)
        }
      } catch {
        if (!cancelled) setNotFound(true)
      }
    }

    poll()
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [orderId])

  if (notFound) {
    return (
      <Layout title="Order">
        <p className="empty-state">Order not found.</p>
      </Layout>
    )
  }

  if (!order) {
    return (
      <Layout title="Order">
        <p className="empty-state">Loading…</p>
      </Layout>
    )
  }

  const [tokenEmoji, ...tokenWordParts] = order.token_label?.split(' ') ?? []

  return (
    <Layout title="Order status">
      <div className="order-status">
        <StatusBadge status={order.status} />

        {order.status === 'ready' && order.token_label ? (
          <div className="token-display">
            <div className="token-emoji">{tokenEmoji}</div>
            <div className="token-word">{tokenWordParts.join(' ')}</div>
            <p>Look for your token on the rail.</p>
          </div>
        ) : order.status === 'voided' ? (
          <p className="empty-state">This order was voided.</p>
        ) : order.status === 'uncollected' ? (
          // Deliberately doesn't say whether they were charged: under spec §7
          // that's still undecided until a bartender dispositions it. Claiming
          // either way here would be a guess shown to someone holding a card
          // statement.
          <p className="empty-state">
            This order wasn't collected. Check with the bar.
          </p>
        ) : (
          <p className="waiting-copy">Sit tight — we'll text you when it's ready.</p>
        )}

        <div className="receipt">
          <h2>Receipt</h2>
          <ul>
            {order.items.map((i, idx) => (
              <li key={idx}>
                <span>
                  {i.quantity}× {i.name}
                </span>
                <span>${((i.unit_price_cents * i.quantity) / 100).toFixed(2)}</span>
              </li>
            ))}
          </ul>
          <div>
            <span>Subtotal</span>
            <span>${(order.subtotal_cents / 100).toFixed(2)}</span>
          </div>
          <div>
            <span>Tax</span>
            <span>${(order.tax_cents / 100).toFixed(2)}</span>
          </div>
          <div>
            <span>Tip</span>
            <span>${(order.tip_cents / 100).toFixed(2)}</span>
          </div>
          <div className="totals-final">
            <span>Total charged</span>
            <span>${(order.total_cents / 100).toFixed(2)}</span>
          </div>
          {/* Which card this order went on — not necessarily the one on file
              now, since a patron can pay for one round on another card. */}
          {order.card_last4 && (
            <div>
              <span>Card</span>
              <span>•••• {order.card_last4}</span>
            </div>
          )}
        </div>
      </div>
    </Layout>
  )
}
