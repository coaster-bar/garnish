import { useEffect, useState } from 'react'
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
  const [codeInputs, setCodeInputs] = useState<Record<string, string>>({})
  const [bindErrors, setBindErrors] = useState<Record<string, string>>({})
  const [venue, setVenue] = useState<VenuePublic | null>(null)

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

  async function bind(orderId: string) {
    const code = (codeInputs[orderId] ?? '').trim().toUpperCase()
    if (!code) return
    setBindErrors((prev) => ({ ...prev, [orderId]: '' }))
    try {
      await api.bindOrder(slug, orderId, code)
      setCodeInputs((prev) => ({ ...prev, [orderId]: '' }))
      setOrders(await api.listOrders(slug))
    } catch (err) {
      setBindErrors((prev) => ({
        ...prev,
        [orderId]: err instanceof ApiError ? err.message : 'Bind failed',
      }))
    }
  }

  async function release(bindingId: string) {
    await api.releaseBinding(slug, bindingId)
    setOrders(await api.listOrders(slug))
  }

  async function voidOrder(orderId: string) {
    await api.voidOrder(slug, orderId, "86'd")
    setOrders(await api.listOrders(slug))
  }

  if (!ready) return null

  const active = orders.filter(
    (o) => o.status === 'confirmed' || o.status === 'authorized' || o.status === 'ready',
  )
  // `uncollected` sits with the past orders rather than the live queue — the
  // drink is gone from the rail — but it is NOT finished: spec §7 says the
  // auto-release timer returns the card without capturing, so each of these is
  // an unresolved decision (capture or void) waiting on a human. It needs its
  // own disposition UI; grouping it here is a placeholder that at least keeps
  // it from vanishing from the tablet entirely.
  const past = orders.filter(
    (o) => o.status === 'completed' || o.status === 'voided' || o.status === 'uncollected',
  )

  return (
    <Layout title="Order queue">
      <div className="topbar">
        <span>{venue?.name ?? 'Bar tablet'}</span>
        <button className="link-button" onClick={logout}>
          Log out
        </button>
      </div>

      {active.length === 0 && (
        <p className="empty-state">No live orders. Check out from the menu screen in another tab to see one land here.</p>
      )}

      <ul className="order-list">
        {active.map((o) => (
          <li key={o.id} className="order-card">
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
            {o.status === 'confirmed' && (
              <div className="order-actions">
                <input
                  className="bind-input"
                  placeholder="Card code, e.g. 1A"
                  value={codeInputs[o.id] ?? ''}
                  onChange={(e) => setCodeInputs((prev) => ({ ...prev, [o.id]: e.target.value }))}
                />
                <button className="btn btn-primary" onClick={() => bind(o.id)}>
                  Bind
                </button>
                <button className="btn btn-danger" onClick={() => voidOrder(o.id)}>
                  86
                </button>
              </div>
            )}
            {bindErrors[o.id] && <p className="field-error">{bindErrors[o.id]}</p>}
            {o.status === 'ready' && o.token_label && (
              <div className="order-actions">
                <span className="token-chip">{o.token_label}</span>
                <button className="btn btn-primary" onClick={() => o.binding_id && release(o.binding_id)}>
                  Release
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>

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
