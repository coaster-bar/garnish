import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Layout } from '../../components/Layout'
import { StatusBadge } from '../../components/StatusBadge'
import { ApiError, api, STAFF_TOKEN_KEY } from '../../lib/api-client'
import { adminPath, useVenueSlug } from '../../lib/venue'
import type { AdminOrderOut, VenuePublic } from '../../lib/types'

const POLL_MS = 3000

export function AdminQueue() {
  const navigate = useNavigate()
  const slug = useVenueSlug()
  const [orders, setOrders] = useState<AdminOrderOut[]>([])
  const [ready, setReady] = useState(false)
  const [venue, setVenue] = useState<VenuePublic | null>(null)

  // Which "to be made" ticket a scan/typed code binds to. Null falls back to
  // the oldest one — the queue's own order is the default, and clicking any
  // other card is the only way to override it.
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [bindCode, setBindCode] = useState('')
  const [bindError, setBindError] = useState('')
  const bindInputRef = useRef<HTMLInputElement>(null)

  // A per-card 86 button sitting next to release/bind was too easy to
  // misclick — armed mode trades that for two deliberate taps (arm, then the
  // one ticket) and disarms itself the instant either happens, so a stray tap
  // elsewhere never lingers as a loaded gun.
  const [voidArmed, setVoidArmed] = useState(false)

  useEffect(() => {
    api.getVenue(slug).then(setVenue).catch(() => setVenue(null))
  }, [slug])

  useEffect(() => {
    if (!localStorage.getItem(STAFF_TOKEN_KEY)) {
      navigate(adminPath(slug))
      return
    }

    let cancelled = false
    let timer: ReturnType<typeof setTimeout>

    async function poll() {
      try {
        const result = await api.listOrders(slug)
        if (cancelled) return
        setOrders(result)
        setReady(true)
        timer = setTimeout(poll, POLL_MS)
      } catch {
        if (!cancelled) navigate(adminPath(slug))
      }
    }

    poll()
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [navigate, slug])

  function logout() {
    localStorage.removeItem(STAFF_TOKEN_KEY)
    // To the picker, not this venue's PIN pad — logging out of a tablet is
    // also how you move it to another bar.
    navigate('/admin')
  }

  async function release(bindingId: string) {
    await api.releaseBinding(slug, bindingId)
    setOrders(await api.listOrders(slug))
  }

  async function voidOrder(orderId: string) {
    setVoidArmed(false)
    await api.voidOrder(slug, orderId, "86'd")
    setOrders(await api.listOrders(slug))
  }

  // Two visually separate stages, not one mixed list — a drink still being
  // made and a drink already sitting on the rail need different actions and
  // must not be scanned at a glance as the same kind of thing.
  const toMake = orders.filter(
    (o) => o.status === 'confirmed' || o.status === 'authorized' || o.status === 'making',
  )
  const onRail = orders.filter((o) => o.status === 'ready')
  // `uncollected` sits with the past orders rather than the live queue — the
  // drink is gone from the rail — but it is NOT finished: spec §7 says the
  // auto-release timer returns the card without capturing, so each of these is
  // an unresolved decision (capture or void) waiting on a human. It needs its
  // own disposition UI; grouping it here is a placeholder that at least keeps
  // it from vanishing from the tablet entirely.
  const past = orders.filter(
    (o) => o.status === 'completed' || o.status === 'voided' || o.status === 'uncollected',
  )

  const focusedId = selectedId && toMake.some((o) => o.id === selectedId) ? selectedId : (toMake[0]?.id ?? null)
  const focusedOrder = toMake.find((o) => o.id === focusedId) ?? null

  // Hooks must run on every render regardless of `ready`, so this stays
  // above the early return below.
  useEffect(() => {
    bindInputRef.current?.focus()
  }, [focusedId])

  if (!ready) return null

  async function submitBind(e: React.FormEvent) {
    e.preventDefault()
    const code = bindCode.trim().toUpperCase()
    if (!focusedId || !code) return
    setBindError('')
    try {
      await api.bindOrder(slug, focusedId, code)
      setBindCode('')
      // Falls back to the next-oldest ticket on the next render — this is
      // the "make it, tap the card, continue" handoff between tickets.
      setSelectedId(null)
      setOrders(await api.listOrders(slug))
    } catch (err) {
      setBindError(err instanceof ApiError ? err.message : 'Bind failed')
    }
    bindInputRef.current?.focus()
  }

  return (
    <Layout
      title="Order queue"
      headerActions={
        <button className="link-button" onClick={logout}>
          Log out
        </button>
      }
    >
      <div className="topbar">
        <span>{venue?.name ?? 'Bar tablet'}</span>
        <button
          className={voidArmed ? 'void-toggle void-toggle-armed' : 'void-toggle'}
          onClick={() => setVoidArmed((v) => !v)}
        >
          {voidArmed ? 'Tap an order to 86 it — tap here to cancel' : '86 an order'}
        </button>
      </div>

      <div className={voidArmed ? 'queue-columns void-armed' : 'queue-columns'}>
      <section className="queue-section">
        <h2 className="queue-heading">To be made</h2>

        {toMake.length === 0 && (
          <p className="empty-state">No live orders. Check out from the menu screen in another tab to see one land here.</p>
        )}

        {toMake.length > 0 && (
          <form className="bind-bar" onSubmit={submitBind}>
            <span className="bind-target">
              Card for <strong>{focusedOrder?.order_handle}</strong>
            </span>
            {/* Plain, visible text input — not hidden — so scans and typed
                codes are both readable while there's no physical NFC reader
                to confirm the real input shape against. */}
            <input
              ref={bindInputRef}
              className="bind-input"
              placeholder="Card code or scan"
              value={bindCode}
              onChange={(e) => setBindCode(e.target.value)}
              autoFocus
            />
            <button className="btn btn-primary" type="submit">
              Bind
            </button>
          </form>
        )}
        {bindError && <p className="field-error">{bindError}</p>}

        <ul className="order-list">
          {toMake.map((o) => (
            <li
              key={o.id}
              className={`order-card order-card-selectable${o.id === focusedId ? ' order-card-focused' : ''}`}
              onClick={() => (voidArmed ? voidOrder(o.id) : setSelectedId(o.id))}
            >
              <div className="order-card-header">
                <span className="order-handle">{o.order_handle}</span>
                <StatusBadge status={o.status} />
              </div>
              <ul className="order-items">
                {o.items.map((i, idx) => (
                  <li key={idx}>
                    {i.quantity}× {i.name}
                  </li>
                ))}
              </ul>
              <div className="order-card-footer">
                <span>
                  Tip ${(o.tip_cents / 100).toFixed(2)} · Total ${(o.total_cents / 100).toFixed(2)}
                </span>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="queue-section">
        <h2 className="queue-heading">Made — on the rail</h2>

        {onRail.length === 0 && <p className="empty-state">Nothing waiting on the rail.</p>}

        <ul className="rail-list">
          {onRail.map((o) => (
            <li key={o.id} className="rail-card">
              <button
                className="rail-release-btn"
                disabled={!o.binding_id && !voidArmed}
                onClick={() => (voidArmed ? voidOrder(o.id) : o.binding_id && release(o.binding_id))}
              >
                {/* token_label is "emoji WORD" (spec §4) — the word is for the
                    SMS shout-out to a patron; on the tablet the bartender is
                    looking right at it, so just the emoji. */}
                <span className="rail-release-token">{(o.token_label ?? o.order_handle ?? '').split(' ')[0]}</span>
                {o.token_label && <span className="rail-release-handle">{o.order_handle}</span>}
              </button>
            </li>
          ))}
        </ul>
      </section>
      </div>

      {past.length > 0 && (
        <details className="past-orders">
          <summary>Completed / voided ({past.length})</summary>
          <ul className="order-list">
            {past.map((o) => (
              <li key={o.id} className="order-card order-card-muted">
                <div className="order-card-header">
                  <span className="order-handle">{o.order_handle}</span>
                  <StatusBadge status={o.status} />
                </div>
              </li>
            ))}
          </ul>
        </details>
      )}
    </Layout>
  )
}
