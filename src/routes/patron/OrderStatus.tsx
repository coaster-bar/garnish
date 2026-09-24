import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Layout } from '../../components/Layout'
import { StatusBadge } from '../../components/StatusBadge'
import { ApiError, api } from '../../lib/api-client'
import { describeSelections, isCustomizable, resolveSelections, unitPriceCents } from '../../lib/modifiers'
import type { Selections } from '../../lib/modifiers'
import { computeTotalsPreview, repriceTipOnAmend, type TipChoice } from '../../lib/tipMath'
import type { AmendDecision, Menu, MenuItem, OrderOut, VenuePublic } from '../../lib/types'

// 30s. Long enough to be kind to a phone in a pocket, and honest about where
// the real notification lives: the drink-is-ready message arrives by SMS
// (spec §8 — Safari can't push to a scanned tab), so this screen is a place
// to check, not the channel someone is waiting on.
const POLL_MS = 30000
// `uncollected` is terminal for polling purposes only — nothing further will
// change without staff action, so there's no point holding the connection open.
const TERMINAL_STATUSES = new Set(['completed', 'uncollected', 'voided'])

// One eightysixed line's pending decision, keyed by order_item_id. `swap`
// carries which replacement and what was picked for it, kept in the same
// {key: value} shape the cart already uses — resolved server-side, same as
// checkout.
type Decision = { action: 'drop' } | { action: 'swap'; menuItemId: string; selections: Selections }

export function OrderStatus() {
  const { slug, orderId } = useParams()
  const [order, setOrder] = useState<OrderOut | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  // A refusal from the server rather than a field error: by the time it
  // arrives, the bartender has already started, and the patron needs telling.
  const [refusal, setRefusal] = useState<string | null>(null)

  // Amend flow (awaiting_reconfirm only). `menu` is fetched lazily — most
  // orders never reach this state, so there's no reason to load a
  // replacement picker's data on every page view.
  const [menu, setMenu] = useState<Menu | null>(null)
  const [decisions, setDecisions] = useState<Record<string, Decision>>({})
  const [swapPickerFor, setSwapPickerFor] = useState<string | null>(null)
  const [amending, setAmending] = useState(false)
  const [amendError, setAmendError] = useState<string | null>(null)
  // The venue's tax rate, house gratuity and tip presets — needed to preview
  // what an amend does to the total before the patron commits to it. Fetched
  // beside the menu, and for the same reason: most orders never reach this
  // state, so neither is worth loading on every page view.
  const [venue, setVenue] = useState<VenuePublic | null>(null)
  // The tip as re-picked here, or null to let it carry over. Null is the
  // common case and the one the backend handles on its own; this exists so
  // that a patron whose tip moved — in particular one who tipped nothing and
  // is being offered the house rate on the new subtotal — can say otherwise
  // without abandoning the order.
  const [amendTip, setAmendTip] = useState<TipChoice | null>(null)
  const [customTip, setCustomTip] = useState('')

  // Polls while the order is still live AND the tab is actually being looked
  // at — no push/websocket channel yet, and SMS is the only real-time
  // notification path anyway (spec §8: Safari can't push to a scanned tab).
  // Short polling is the honest stand-in for "the web view reflects what the
  // bartender just did" until that exists.
  //
  // The visibility half is not a micro-optimization. A backgrounded tab on a
  // `ready` order is not terminal, so this used to poll every 30s until the
  // phone died — two queries a minute, all night, with nobody reading the
  // answer. It was written when the database billed by uptime (Neon; that
  // metering is gone since the move to Supabase, see plumbing/DEPLOY.md), but
  // the reason survives the provider: it is a patron's mobile data and battery
  // being spent on an answer no one is looking at. Hidden means stop; visible
  // means poll at once, which also makes coming back to the tab show fresh
  // state rather than up to 30s of staleness.
  useEffect(() => {
    if (!orderId) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout>

    async function poll() {
      clearTimeout(timer)
      if (cancelled || document.hidden) return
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

    function onVisibilityChange() {
      // Coming back to the tab: catch up immediately. Leaving it: the next
      // poll() is a no-op, and clearing here stops a timer already in flight.
      if (document.hidden) clearTimeout(timer)
      else poll()
    }

    poll()
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      cancelled = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [orderId])

  useEffect(() => {
    if (order?.status === 'awaiting_reconfirm' && slug && !menu) {
      api.getMenu(slug).then(setMenu).catch(() => {})
    }
  }, [order?.status, slug, menu])

  useEffect(() => {
    if (order?.status === 'awaiting_reconfirm' && slug && !venue) {
      api.getVenue(slug).then(setVenue).catch(() => {})
    }
  }, [order?.status, slug, venue])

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

  const tokenEmoji = order.token_label?.split(' ')[0]
  const eightysixedItems = order.items.filter((i) => i.status === 'eightysixed')
  const allByMenuItem: MenuItem[] = menu ? menu.sections.flatMap((s) => s.items) : []
  const menuItemsById = new Map(allByMenuItem.map((m) => [m.id, m]))
  const allDecided = eightysixedItems.length > 0 && eightysixedItems.every((i) => decisions[i.id])

  /**
   * What this amend would do to the bill, previewed before it's sent.
   *
   * The order's stored totals still include the 86'd lines — an 86 marks the
   * items and moves the order to awaiting_reconfirm, it doesn't reprice
   * anything — so the comparison here is against the full original, which is
   * also the number on the patron's confirmation and the amount their card is
   * pledged for.
   *
   * Every line is priced quantity-aware. That's the whole reason this exists:
   * a 3× line swapped for a $14 drink is $42, and the screen used to show
   * $14 next to a card that would be charged the other number.
   *
   * A preview, not the authority — the amend response carries the totals that
   * actually applied, same division of labour as the cart screen and
   * POST /orders. Null until the venue's rates are known and every 86'd line
   * has a decision, because a total assembled from half the answers is worse
   * than no total.
   */
  const amendPreview = (() => {
    if (!venue || !allDecided) return null

    const keptCents = order.items
      .filter((i) => i.status !== 'eightysixed')
      .reduce((sum, i) => sum + i.unit_price_cents * i.quantity, 0)

    let swappedCents = 0
    for (const line of eightysixedItems) {
      const decision = decisions[line.id]
      if (decision.action !== 'swap') continue
      const replacement = menuItemsById.get(decision.menuItemId)
      // An unknown replacement means the menu hasn't landed or the item left
      // it. Bail rather than quote a total that silently omits a line — the
      // server would refuse this submit anyway.
      if (!replacement) return null
      swappedCents += unitPriceCents(replacement, decision.selections) * line.quantity
    }

    const subtotalCents = keptCents + swappedCents
    // Everything dropped: the order voids, and no total is the honest answer.
    if (subtotalCents === 0) return { voided: true as const }

    const taxCents = Math.round(subtotalCents * (venue.tax_rate_percent / 100))
    const tipCents = amendTip
      ? computeTotalsPreview(subtotalCents, venue.tax_rate_percent, venue.default_gratuity_percent, amendTip)
          .tipCents
      : repriceTipOnAmend(order.subtotal_cents, order.tip_cents, subtotalCents, venue.default_gratuity_percent)
    const totalCents = subtotalCents + taxCents + tipCents

    return {
      voided: false as const,
      subtotalCents,
      taxCents,
      tipCents,
      totalCents,
      // True when the tip is only at the house rate because the patron's own
      // was below it — the one case worth naming out loud, since it moves a
      // number they chose without them touching it.
      tipRaisedToDefault:
        !amendTip &&
        order.subtotal_cents > 0 &&
        (order.tip_cents / order.subtotal_cents) * 100 < venue.default_gratuity_percent,
    }
  })()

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

  function setDrop(orderItemId: string) {
    setSwapPickerFor(null)
    setDecisions((d) => ({ ...d, [orderItemId]: { action: 'drop' } }))
  }

  function openSwapPicker(orderItemId: string) {
    setSwapPickerFor(swapPickerFor === orderItemId ? null : orderItemId)
  }

  function pickReplacement(orderItemId: string, menuItem: MenuItem) {
    setDecisions((d) => ({
      ...d,
      [orderItemId]: { action: 'swap', menuItemId: menuItem.id, selections: resolveSelections(menuItem, {}) },
    }))
  }

  function setSwapSelection(orderItemId: string, groupKey: string, value: boolean | string) {
    setDecisions((d) => {
      const current = d[orderItemId]
      if (current?.action !== 'swap') return d
      return { ...d, [orderItemId]: { ...current, selections: { ...current.selections, [groupKey]: value } } }
    })
  }

  async function confirmAmend() {
    setAmendError(null)
    if (!allDecided) return
    setAmending(true)
    try {
      const body: AmendDecision[] = eightysixedItems.map((i) => {
        const decision = decisions[i.id]
        if (decision.action === 'drop') return { order_item_id: i.id, action: 'drop' }
        return { order_item_id: i.id, action: 'swap', menu_item_id: decision.menuItemId, modifiers: decision.selections }
      })
      setOrder(await api.amendOrder(order!.id, body, amendTip ?? undefined))
      setDecisions({})
      setSwapPickerFor(null)
      setAmendTip(null)
      setCustomTip('')
    } catch (err) {
      setAmendError(err instanceof ApiError ? err.message : 'Could not save that.')
    } finally {
      setAmending(false)
    }
  }

  return (
    <Layout title="Order status">
      <div className="order-status">
        <StatusBadge status={order.status} />

        {order.status === 'ready' && order.token_label ? (
          <div className="token-display">
            <div className="token-emoji">{tokenEmoji}</div>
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
        ) : order.status === 'awaiting_reconfirm' ? (
          <div className="amend-panel">
            <p className="waiting-copy">Something in your order isn't available. Take a second to decide:</p>
            {eightysixedItems.map((item) => {
              const decision = decisions[item.id]
              return (
                <div key={item.id} className="amend-item">
                  <p className="amend-item-name">
                    {item.quantity}× {item.name}
                    {/* What this line is currently costing, so the drop and
                        swap options below are both being weighed against a
                        number rather than against nothing. */}
                    <span className="amend-item-price">
                      ${((item.unit_price_cents * item.quantity) / 100).toFixed(2)}
                    </span>
                  </p>
                  <p className="amend-item-reason">{item.eightysixed_reason}</p>
                  <div className="amend-item-actions">
                    <button
                      className={decision?.action === 'drop' ? 'btn btn-primary' : 'btn'}
                      onClick={() => setDrop(item.id)}
                    >
                      Remove this drink
                    </button>
                    <button
                      className={decision?.action === 'swap' ? 'btn btn-primary' : 'btn'}
                      onClick={() => openSwapPicker(item.id)}
                    >
                      Choose something else
                    </button>
                  </div>

                  {swapPickerFor === item.id && (
                    <div className="amend-swap-picker">
                      {!menu ? (
                        <p className="empty-state">Loading menu…</p>
                      ) : (
                        <select
                          className="mod-select"
                          value={decision?.action === 'swap' ? decision.menuItemId : ''}
                          onChange={(e) => {
                            const chosen = menuItemsById.get(e.target.value)
                            if (chosen) pickReplacement(item.id, chosen)
                          }}
                        >
                          <option value="" disabled>
                            Pick a drink
                          </option>
                          {allByMenuItem.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name} — ${(m.price_cents / 100).toFixed(2)}
                            </option>
                          ))}
                        </select>
                      )}

                      {decision?.action === 'swap' &&
                        (() => {
                          const chosen = menuItemsById.get(decision.menuItemId)
                          if (!chosen) return null
                          const unitCents = unitPriceCents(chosen, decision.selections)
                          const lineCents = unitCents * item.quantity
                          const built = describeSelections(chosen, decision.selections).join(' · ')
                          return (
                            <>
                              {isCustomizable(chosen) && (
                                <div className="unit-options">
                                  {(chosen.modifiers?.groups ?? []).map((group) => {
                                    const id = `amend-${item.id}-${group.key}`
                                    const resolved = decision.selections
                                    if (group.type === 'toggle') {
                                      return (
                                        <label key={group.key} className="mod-toggle" htmlFor={id}>
                                          <input
                                            id={id}
                                            type="checkbox"
                                            checked={resolved[group.key] === true}
                                            onChange={(e) => setSwapSelection(item.id, group.key, e.target.checked)}
                                          />
                                          <span>{group.label}</span>
                                        </label>
                                      )
                                    }
                                    return (
                                      <div key={group.key} className="mod-choice">
                                        <label className="mod-label" htmlFor={id}>
                                          {group.label}
                                        </label>
                                        <select
                                          id={id}
                                          className="mod-select"
                                          value={String(resolved[group.key] ?? '')}
                                          onChange={(e) => setSwapSelection(item.id, group.key, e.target.value)}
                                        >
                                          {group.options.map((option) => (
                                            <option key={option.key} value={option.key}>
                                              {option.label}
                                            </option>
                                          ))}
                                        </select>
                                      </div>
                                    )
                                  })}
                                </div>
                              )}
                              {/* Priced for the whole line, because the line
                                  is what gets charged: a 3× swap is three
                                  drinks at the new price, and showing one
                                  drink's price here is how a patron ended up
                                  agreeing to a number three times smaller
                                  than the one on their card. The per-unit
                                  price stays visible beside it, so the
                                  arithmetic is checkable rather than just
                                  asserted. */}
                              <p className="unit-summary">
                                {built && <span>{built} — </span>}
                                {item.quantity > 1 ? (
                                  <strong>
                                    {item.quantity} × ${(unitCents / 100).toFixed(2)} = $
                                    {(lineCents / 100).toFixed(2)}
                                  </strong>
                                ) : (
                                  <strong>${(lineCents / 100).toFixed(2)}</strong>
                                )}
                              </p>
                            </>
                          )
                        })()}
                    </div>
                  )}
                </div>
              )
            })}

            {/* The amended order as it now stands — totals recomputed from
                the decisions above, with the tip open to change — shown
                before the button that commits to it. An amend can move the
                total in either direction (a swap into something dearer is
                allowed, since refusing it would send the patron to the back
                of the queue for a drink the bar can actually make), so the
                total it lands on has to be on screen first. */}
            {amendPreview && !amendPreview.voided && venue && (
              <div className="amend-summary">
                <div className="tip-section">
                  <h2>Tip</h2>
                  {amendPreview.tipRaisedToDefault && (
                    <p className="amend-tip-note">
                      Set to the house {venue.default_gratuity_percent}% on the new subtotal. Change it here if
                      you'd rather not.
                    </p>
                  )}
                  <div className="tip-presets">
                    {venue.tip_presets.map((preset) => {
                      const active =
                        amendTip?.mode === 'percent'
                          ? amendTip.value === preset
                          : amendTip?.mode === 'default' && preset === venue.default_gratuity_percent
                      return (
                        <button
                          key={preset}
                          className={`chip ${active ? 'chip-active' : ''}`}
                          onClick={() => {
                            setCustomTip('')
                            setAmendTip(
                              preset === venue.default_gratuity_percent
                                ? { mode: 'default' }
                                : { mode: 'percent', value: preset },
                            )
                          }}
                        >
                          {preset}%
                        </button>
                      )
                    })}
                    <button
                      className={`chip ${amendTip?.mode === 'round' ? 'chip-active' : ''}`}
                      onClick={() => {
                        setCustomTip('')
                        setAmendTip({ mode: 'round' })
                      }}
                    >
                      Round up
                    </button>
                  </div>
                  {/* Outside the chip row, same as the cart screen — a patron
                      who set their tip at checkout shouldn't have to find a
                      differently-shaped control to change it here. */}
                  <label className="custom-tip">
                    Custom $
                    <input
                      inputMode="decimal"
                      placeholder="0.00"
                      value={amendTip?.mode === 'flat' ? customTip : ''}
                      onFocus={() => setAmendTip({ mode: 'flat', value: Number(customTip) || 0 })}
                      onChange={(e) => {
                        setCustomTip(e.target.value)
                        setAmendTip({ mode: 'flat', value: Number(e.target.value) || 0 })
                      }}
                    />
                  </label>
                </div>

                {/* aria-live because these numbers move as the decisions
                    and the tip above them change, and the total is the point
                    of the screen — a sighted patron sees it repaint, a screen
                    reader user needs telling. */}
                <div className="totals" aria-live="polite">
                  <div>
                    <span>Subtotal</span>
                    <span>${(amendPreview.subtotalCents / 100).toFixed(2)}</span>
                  </div>
                  <div>
                    <span>Tax</span>
                    <span>${(amendPreview.taxCents / 100).toFixed(2)}</span>
                  </div>
                  <div>
                    <span>Tip</span>
                    <span>${(amendPreview.tipCents / 100).toFixed(2)}</span>
                  </div>
                  <div className="totals-final">
                    <span>New total</span>
                    <span>${(amendPreview.totalCents / 100).toFixed(2)}</span>
                  </div>
                </div>
              </div>
            )}

            {/* Nothing left to make, so there's no total to show — say what
                happens instead of quoting $0.00 as though it were a bill. */}
            {amendPreview?.voided && (
              <p className="amend-note">
                Removing everything cancels the order. Nothing will be charged.
              </p>
            )}

            {amendError && <p className="field-error">{amendError}</p>}
            <button
              className="btn btn-primary"
              disabled={amending || !allDecided}
              onClick={confirmAmend}
            >
              {amending
                ? 'Saving…'
                : amendPreview && !amendPreview.voided
                  ? `Confirm · $${(amendPreview.totalCents / 100).toFixed(2)}`
                  : 'Confirm'}
            </button>
          </div>
        ) : (
          <p className="waiting-copy">Sit tight — we'll text you when it's ready.</p>
        )}

        {refusal && <p className="cancel-refusal">{refusal}</p>}

        {order.can_cancel &&
          (confirming ? (
            <div className="cancel-confirm">
              <p>Cancel this order? Your card won't be charged.</p>
              {/* Keep it gets the primary button, cancel gets a plain text
                  link — the choice we want someone to make should look like
                  the easier one to make. */}
              <div className="cancel-confirm-actions">
                <button className="btn btn-primary" onClick={() => setConfirming(false)}>
                  Keep it
                </button>
                <button className="cancel-confirm-cancel" disabled={cancelling} onClick={cancel}>
                  {cancelling ? 'Cancelling…' : 'Yes, cancel'}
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
            the drink is already happening. Skipped once the drink is ready:
            the token display above already says so, full-screen. */}
        {!order.can_cancel &&
          !refusal &&
          order.cancel_blocked_reason &&
          order.status !== 'voided' &&
          order.status !== 'ready' && <p className="cancel-blocked">{order.cancel_blocked_reason}</p>}

        <div className="receipt">
          <h2>Receipt</h2>
          <ul>
            {order.items.map((i) => (
              <li key={i.id} className={i.status === 'eightysixed' ? 'receipt-line-eightysixed' : undefined}>
                <span>
                  {i.quantity}× {i.name}
                  {/* How it was actually built. On the receipt because the
                      line price already reflects it — a patron charged $14
                      for a $12 marg is owed the word "Reposado". */}
                  {i.modifier_labels.length > 0 && (
                    <span className="receipt-mods">{i.modifier_labels.join(' · ')}</span>
                  )}
                  {i.status === 'eightysixed' && <span className="receipt-mods">{i.eightysixed_reason}</span>}
                </span>
                <span>{i.status === 'eightysixed' ? '—' : `$${((i.unit_price_cents * i.quantity) / 100).toFixed(2)}`}</span>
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
