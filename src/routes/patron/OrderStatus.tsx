import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Layout } from '../../components/Layout'
import { StatusBadge } from '../../components/StatusBadge'
import { ApiError, api } from '../../lib/api-client'
import type { OrderOut } from '../../lib/types'

// 30s. Long enough to be kind to a phone in a pocket, and honest about where
// the real notification lives: the drink-is-ready message arrives by SMS
// (spec §8 — Safari can't push to a scanned tab), so this screen is a place
// to check, not the channel someone is waiting on.
const POLL_MS = 30000
// `uncollected` is terminal for polling purposes only — nothing further will
// change without staff action, so there's no point holding the connection open.
const TERMINAL_STATUSES = new Set(['completed', 'uncollected', 'voided'])

export function OrderStatus() {
  const { orderId } = useParams()
  const [order, setOrder] = useState<OrderOut | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  // A refusal from the server rather than a field error: by the time it
  // arrives, the bartender has already started, and the patron needs telling.
  const [refusal, setRefusal] = useState<string | null>(null)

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

  async function cancel() {
    if (cancelling) return
    setCancelling(true)
    setRefusal(null)
    try {
      // The response is the fresh order either way, so a successful cancel
      // repaints from the server rather than from an assumption about what it
      // did.
      setOrder(await api.cancelOrder(order!.id))
      setConfirming(false)
    } catch (err) {
      // 409 means the bar got there first. Show what the server said — it
      // knows whether the drink is being made or merely next up.
      setRefusal(err instanceof ApiError ? err.message : 'Could not cancel that order.')
      setConfirming(false)
      // Repaint anyway: whatever changed under us is worth showing.
      api.getOrder(order!.id).then(setOrder).catch(() => {})
    } finally {
      setCancelling(false)
    }
  }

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
          <>
            <p className="waiting-copy">Sit tight — we'll text you when it's ready.</p>
            {/* The position is the thing worth checking back for, and the
                reason this screen polls at all. "2 ahead of you" answers the
                question someone actually opened it to ask. */}
            {order.queue_position !== null && (
              <p className="queue-position">
                {order.queue_position === 1
                  ? "You're next up"
                  : `${order.queue_position - 1} ahead of you`}
              </p>
            )}
          </>
        )}

        {refusal && <p className="cancel-refusal">{refusal}</p>}

        {order.can_cancel &&
          (confirming ? (
            <div className="cancel-confirm">
              <p>Cancel this order? Your card won't be charged.</p>
              <div className="cancel-confirm-actions">
                <button className="btn btn-danger" disabled={cancelling} onClick={cancel}>
                  {cancelling ? 'Cancelling…' : 'Yes, cancel'}
                </button>
                <button className="link-button" onClick={() => setConfirming(false)}>
                  Keep it
                </button>
              </div>
            </div>
          ) : (
            <button className="link-button cancel-link" onClick={() => setConfirming(true)}>
              Cancel this order
            </button>
          ))}

        {/* No button, but there is a reason. Saying why beats a control that
            silently isn't there — especially when the reason is good news:
            the drink is already happening. */}
        {!order.can_cancel && !refusal && order.cancel_blocked_reason && order.status !== 'voided' && (
          <p className="cancel-blocked">{order.cancel_blocked_reason}</p>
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
