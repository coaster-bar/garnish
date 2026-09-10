import { Fragment, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Layout } from '../../components/Layout'
import { StatusBadge } from '../../components/StatusBadge'
import { ApiError, api, STAFF_TOKEN_KEY } from '../../lib/api-client'
import { adminPath, useVenueSlug } from '../../lib/venue'
import { useScanner } from '../../lib/useScanner'
import type { AdminMenuItemOut, AdminOrderOut, EightySixScope, VenuePublic } from '../../lib/types'

const POLL_MS = 3000

// What the reason-and-scope panel is currently acting on.
//
//   'order'      whole-order cancel (void) — reached only via the picker below
//   other kinds  `orderId` set: one drink, or one ingredient of a drink, on
//                one open ticket, reached via the picker. Without `orderId`:
//                a catalog row (this is out venue-wide going forward, not
//                tied to any one ticket) — see the catalog panel further down.
//
// The two entry points read differently to a bartender (cancelling a live
// order vs marking something out for future orders), so the panel picks its
// own heading/button copy off `orderId`/`kind` rather than sharing one label
// — see isTicketCancel below.
type CancelTarget =
  | { kind: 'order'; id: string; label: string }
  | { kind: 'menu-item'; id: string; label: string; orderId?: string }
  | { kind: 'modifier-group'; id: string; label: string; orderId?: string }
  | { kind: 'modifier-option'; id: string; label: string; orderId?: string }

// Step one of the ticket-cancel flow: which order, and every catalog-level
// thing actually on it that could be the problem. A drink is a button
// ("House Marg"); so is any ingredient a build on this ticket actually used
// ("Reposado", "Salted rim") — 86ing operates at catalog granularity (a
// whole menu item, a whole toggle, or one choice option), never at "this one
// order line," so the picker offers exactly those granularities rather than
// a button per line. An option only shows up if some build on this ticket
// actually picked it — the repo being out doesn't mean every margarita on
// this ticket is a problem, only the ones built with it.
type CancelPickerRow =
  | { kind: 'menu-item'; id: string; label: string; quantity: number }
  | { kind: 'modifier-group'; id: string; label: string; sub: string }
  | { kind: 'modifier-option'; id: string; label: string; sub: string }
type CancelPicker = { orderId: string; label: string; items: CancelPickerRow[] }

// Cancelling a catalog item always tells the patron the same thing — there's
// nothing for a bartender to type, and typing it is exactly the extra tap
// this flow is trying to avoid.
const OUT_OF_STOCK_REASON = 'Out of stock'

// A whole-order cancel still needs a reason, but not a keyboard — these
// cover the common cases without typing. The last one is the catch-all: if
// none of the others fit, whoever's asking why can just ask in person
// rather than a bartender composing an explanation on a tablet mid-shift.
// No "No-show": that's a fact the app itself already tracks (the ~20-minute
// auto-release timer — see jobs/auto_release.py), not a staff judgment call.
// A bartender picking one of these ends the ticket outright, on the spot.
const VOID_REASON_PRESETS = ['Patron cancelled', 'Mistake', 'Other — talk to the bartender']

function minutesSince(iso: string): number {
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000))
}

// One row of the catalog table — an actual <tr>, not a simulated one. A
// real table's column widths are computed once, across every row, by the
// browser's own table layout algorithm; nothing here has to re-derive "how
// wide is the name column" by hand, which is exactly the math a CSS Grid
// version of this kept getting subtly wrong across nesting depths. Depth
// only ever changes the name cell's own padding-left, never a wrapping
// element's width.
//
// onEightySix/onUnEightySix are omitted for a choice-type group's own row
// (never for its options): a choice group is out only bottle by bottle — the
// backend's group-level 86 exists for a toggle ("Salted rim" has no option
// rows, so the group is the narrowest thing there is to 86), and doesn't
// even resolve correctly against a choice group's orders, which never record
// a plain on/off. "The whole Tequila lineup is out" is also just not a real
// bar night — you're out of the Reposado, or you're out of the item.
function CatalogRow({
  depth,
  active,
  label,
  reason,
  onEightySix,
  onUnEightySix,
}: {
  depth: 0 | 1 | 2
  active: boolean
  label: string
  reason: string | null
  onEightySix?: () => void
  onUnEightySix?: () => void
}) {
  return (
    <tr className={`catalog-row catalog-row-depth-${depth}`}>
      <td className="catalog-cell-name">
        {active ? (
          label
        ) : (
          <span className="catalog-inactive">
            {label}
            <span className="catalog-reason">{reason}</span>
          </span>
        )}
      </td>
      <td className="catalog-cell-action">
        {active ? (
          onEightySix && (
            <button className="link-button" onClick={onEightySix}>
              86
            </button>
          )
        ) : (
          onUnEightySix && (
            <button className="catalog-un86-btn" onClick={onUnEightySix}>
              Un-86
            </button>
          )
        )}
      </td>
    </tr>
  )
}

// The actions every catalog row needs, bundled once rather than threaded
// through as four separate props at every call site below.
type CatalogActions = {
  pickCancelTarget: (target: CancelTarget) => void
  unEightySixMenuItem: (id: string) => void
  unEightySixModifierGroup: (id: string) => void
  unEightySixModifierOption: (id: string) => void
}

// One item's own block: its own row, then whatever of its modifier groups
// aren't tagged 'spirit' — a spirit-category group is rendered once, in the
// shared Spirits section instead, never here too. A beer with no groups at
// all still renders correctly; the filter/map below just produce nothing.
function CatalogItemRows({ item, actions }: { item: AdminMenuItemOut; actions: CatalogActions }) {
  return (
    <Fragment>
      <CatalogRow
        depth={0}
        active={item.active}
        label={item.name}
        reason={item.eightysixed_reason}
        onEightySix={() => actions.pickCancelTarget({ kind: 'menu-item', id: item.id, label: item.name })}
        onUnEightySix={() => actions.unEightySixMenuItem(item.id)}
      />
      {item.modifier_groups
        .filter((g) => g.category !== 'spirit')
        .map((group) => (
          <Fragment key={group.id}>
            <CatalogRow
              depth={1}
              active={group.active}
              label={group.label}
              reason={group.eightysixed_reason}
              onEightySix={
                group.type === 'toggle'
                  ? () => actions.pickCancelTarget({ kind: 'modifier-group', id: group.id, label: group.label })
                  : undefined
              }
              onUnEightySix={group.type === 'toggle' ? () => actions.unEightySixModifierGroup(group.id) : undefined}
            />
            {group.options.map((option) => (
              <CatalogRow
                key={option.id}
                depth={2}
                active={option.active}
                label={option.label}
                reason={option.eightysixed_reason}
                onEightySix={() =>
                  actions.pickCancelTarget({ kind: 'modifier-option', id: option.id, label: option.label })
                }
                onUnEightySix={() => actions.unEightySixModifierOption(option.id)}
              />
            ))}
          </Fragment>
        ))}
    </Fragment>
  )
}

export function AdminQueue() {
  const navigate = useNavigate()
  const slug = useVenueSlug()
  const [orders, setOrders] = useState<AdminOrderOut[]>([])
  const [ready, setReady] = useState(false)
  const [venue, setVenue] = useState<VenuePublic | null>(null)

  const [bindCode, setBindCode] = useState('')
  const [bindError, setBindError] = useState('')
  const [bindNote, setBindNote] = useState('')
  // The reader is the way in; typing is the fallback for a dead one (spec
  // §11), so the field stays closed until asked for. Opening it is also what
  // makes focusing it legal on iPadOS — the tap is the user gesture WebKit
  // requires, which an effect on mount never has.
  const [manualOpen, setManualOpen] = useState(false)
  const bindInputRef = useRef<HTMLInputElement>(null)

  // One toggle arms every ticket in both lists below as cancellable — the
  // same "arm, then tap the one ticket" pattern as bind/release, rather than
  // a per-card button — and disarms itself the instant a tap lands. That tap
  // opens `cancelPicker` (big buttons: which drink, or the whole order);
  // picking one moves the decision into `cancelTarget` for the reason
  // screen. Three taps plus a reason for a rare, destructive action.
  const [cancelArmed, setCancelArmed] = useState(false)
  const [cancelPicker, setCancelPicker] = useState<CancelPicker | null>(null)
  const [cancelTarget, setCancelTarget] = useState<CancelTarget | null>(null)
  const [cancelTicketOnly, setCancelTicketOnly] = useState(false)
  const [cancelError, setCancelError] = useState('')

  const [catalogOpen, setCatalogOpen] = useState(false)
  const [catalog, setCatalog] = useState<AdminMenuItemOut[]>([])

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

  async function voidOrder(orderId: string, reason: string) {
    await api.voidOrder(slug, orderId, reason)
    setOrders(await api.listOrders(slug))
  }

  async function markOrderCollected(orderId: string) {
    await api.markOrderCollected(slug, orderId)
    setOrders(await api.listOrders(slug))
  }

  // Needs the catalog to turn a build's {key, value} back into a
  // modifier_groups/options row id — fetched fresh each time the picker
  // opens (also updates `catalog` so opening the catalog panel afterward is
  // already warm).
  async function openCancelPicker(order: AdminOrderOut) {
    const cat = await api.getCatalog(slug)
    setCatalog(cat)
    const catalogById = new Map(cat.map((c) => [c.id, c]))

    const menuItems = new Map<string, CancelPickerRow & { kind: 'menu-item' }>()
    const groups = new Map<string, CancelPickerRow>()
    const options = new Map<string, CancelPickerRow>()

    for (const line of order.items) {
      if (line.status === 'eightysixed') continue
      const existingItem = menuItems.get(line.menu_item_id)
      if (existingItem) existingItem.quantity += line.quantity
      else menuItems.set(line.menu_item_id, { kind: 'menu-item', id: line.menu_item_id, label: line.name, quantity: line.quantity })

      const catalogItem = catalogById.get(line.menu_item_id)
      for (const mod of line.modifiers) {
        const group = catalogItem?.modifier_groups.find((g) => g.key === mod.key)
        if (!group) continue
        if (mod.type === 'toggle') {
          // Only "on" — a marg ordered with no salt doesn't care that salt ran out.
          if (mod.value === true) groups.set(group.id, { kind: 'modifier-group', id: group.id, label: group.label, sub: line.name })
        } else {
          const option = group.options.find((o) => o.key === mod.value)
          if (option) {
            options.set(option.id, {
              kind: 'modifier-option',
              id: option.id,
              label: option.label,
              sub: `${line.name} · ${group.label}`,
            })
          }
        }
      }
    }

    setCancelPicker({
      orderId: order.id,
      label: order.order_handle,
      items: [...menuItems.values(), ...groups.values(), ...options.values()],
    })
  }

  // What tapping an armed ticket does, in either list — disarms immediately,
  // same as bind/release's own armed modes, so a stray tap elsewhere never
  // lingers as a loaded gun.
  async function armedTap(order: AdminOrderOut) {
    setCancelArmed(false)
    await openCancelPicker(order)
  }

  function pickCancelTarget(target: CancelTarget) {
    setCancelPicker(null)
    setCancelTicketOnly(false)
    setCancelError('')
    setCancelTarget(target)
  }

  async function loadCatalog() {
    setCatalog(await api.getCatalog(slug))
  }

  // Whether this is "stop this ticket" (cancel copy, reached from a ticket)
  // or "take this off the menu" (86 copy, reached from the catalog panel) —
  // the two entry points below share this one panel but not its wording.
  const isTicketCancel = !!cancelTarget && (cancelTarget.kind === 'order' || !!cancelTarget.orderId)

  // Takes the reason as an argument rather than reading it off state: for a
  // whole-order cancel, picking the reason *is* the confirmation (see the
  // big-button list below) — there's no separate "confirm" tap in between
  // to let a setReason-then-read-state round trip land before this runs.
  async function confirmCancelTarget(reason: string) {
    if (!cancelTarget) return
    setCancelError('')
    try {
      if (cancelTarget.kind === 'order') {
        await voidOrder(cancelTarget.id, reason)
        setCancelTarget(null)
        return
      }
      const scope: EightySixScope = cancelTicketOnly ? 'ticket' : 'venue'
      if (cancelTarget.kind === 'menu-item') {
        setOrders(await api.eightySixMenuItem(slug, cancelTarget.id, reason, scope, cancelTarget.orderId))
      } else if (cancelTarget.kind === 'modifier-group') {
        setOrders(await api.eightySixModifierGroup(slug, cancelTarget.id, reason, scope, cancelTarget.orderId))
      } else {
        setOrders(await api.eightySixModifierOption(slug, cancelTarget.id, reason, scope, cancelTarget.orderId))
      }
      if (catalogOpen) await loadCatalog()
      setCancelTarget(null)
    } catch (err) {
      setCancelError(err instanceof ApiError ? err.message : 'Could not cancel that.')
    }
  }

  async function unEightySixMenuItem(id: string) {
    await api.unEightySixMenuItem(slug, id)
    await loadCatalog()
  }

  async function unEightySixModifierGroup(id: string) {
    await api.unEightySixModifierGroup(slug, id)
    await loadCatalog()
  }

  async function unEightySixModifierOption(id: string) {
    await api.unEightySixModifierOption(slug, id)
    await loadCatalog()
  }

  // Three visually separate stages, not one mixed list — a drink still being
  // made, a drink already sitting on the rail, and a patron who owes a reply
  // need different actions and must not be scanned at a glance as the same
  // kind of thing.
  const toMake = orders.filter(
    (o) => o.status === 'confirmed' || o.status === 'authorized' || o.status === 'making',
  )
  const awaitingReconfirm = orders.filter((o) => o.status === 'awaiting_reconfirm')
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

  // The bind target is always the oldest ticket, full stop — no way to jump
  // ahead to a different one by tapping it. Binding out of order is how a
  // card ends up on the wrong drink, so the only lever left is which ticket
  // gets made next, not which one a scan claims.
  const focusedOrder = toMake[0] ?? null
  const focusedId = focusedOrder?.id ?? null

  // Both routes in — a chip on the reader and a code typed by hand — land
  // here, so there is one place where a bind can go wrong.
  async function bind(code: string) {
    if (!focusedId || !code) return
    setBindError('')
    setBindNote('')
    try {
      await api.bindOrder(slug, focusedId, code)
      setBindCode('')
      setManualOpen(false)
      // The bound ticket leaves `toMake` on the next poll, so the next-oldest
      // one becomes focusedId automatically — no state of our own to clear.
      setOrders(await api.listOrders(slug))
    } catch (err) {
      setBindError(err instanceof ApiError ? err.message : 'Bind failed')
    }
  }

  function submitManual(e: React.FormEvent) {
    e.preventDefault()
    bind(bindCode.trim().toUpperCase())
  }

  // Nothing to focus and nothing to refocus: the reader's keystrokes are
  // caught at the window (see lib/useScanner.ts). Hooks must run on every
  // render regardless of `ready`, so this stays above the early return below.
  //
  // Off while a cancel panel is open — that flow is destructive and mid-way
  // through it a scan is a chip brushing the puck, not an instruction.
  useScanner(bind, {
    enabled: !cancelPicker && !cancelTarget && !!focusedId,
    onDuplicate: () => setBindNote('That chip is still on the reader.'),
  })

  if (!ready) return null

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
          className={cancelArmed ? 'void-toggle void-toggle-armed' : 'void-toggle'}
          onClick={() => setCancelArmed((v) => !v)}
        >
          {cancelArmed ? 'Tap a ticket to cancel it — tap here to stop' : 'Cancel a drink or order'}
        </button>
      </div>

      <div className={cancelArmed ? 'queue-columns void-armed' : 'queue-columns'}>
      <section className="queue-section">
        <h2 className="queue-heading">To be made</h2>

        {toMake.length === 0 && (
          <p className="empty-state">No live orders. Check out from the menu screen in another tab to see one land here.</p>
        )}

        {toMake.length > 0 && (
          <div className="bind-bar">
            <span className="bind-target">
              Card for <strong>{focusedOrder?.order_handle}</strong>
            </span>

            {/* No input in the default path. Nothing here is focusable, so
                nothing can steal focus from the reader and no on-screen
                keyboard can open over the queue. */}
            {!manualOpen && (
              <>
                <span className="bind-ready">
                  <span className="bind-ready-dot" aria-hidden="true" />
                  Tap a chip on the reader
                </span>
                <button
                  className="link-button bind-manual-toggle"
                  onClick={() => {
                    setManualOpen(true)
                    // Same tick as the tap, so this focus() is inside the
                    // gesture WebKit demands and the keyboard opens because
                    // the bartender asked for it.
                    requestAnimationFrame(() => bindInputRef.current?.focus())
                  }}
                >
                  Reader not working?
                </button>
              </>
            )}

            {manualOpen && (
              <form className="bind-manual" onSubmit={submitManual}>
                <input
                  ref={bindInputRef}
                  className="bind-input"
                  placeholder="Card code"
                  value={bindCode}
                  onChange={(e) => setBindCode(e.target.value)}
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                />
                <button className="btn btn-primary" type="submit">
                  Bind
                </button>
                <button
                  type="button"
                  className="link-button"
                  onClick={() => {
                    setManualOpen(false)
                    setBindCode('')
                  }}
                >
                  Cancel
                </button>
              </form>
            )}
          </div>
        )}
        {bindError && <p className="field-error">{bindError}</p>}
        {!bindError && bindNote && <p className="bind-note">{bindNote}</p>}

        <ul className="order-list">
          {toMake.map((o, idx) => (
            <li
              key={o.id}
              // Only the front of the queue is bindable — armed-cancel is the
              // one thing every other ticket can still respond to a tap for.
              className={`order-card${idx === 0 ? ' order-card-focused order-card-selectable' : ''}${cancelArmed ? ' order-card-selectable' : ''}`}
              onClick={cancelArmed ? () => armedTap(o) : undefined}
            >
              <div className="order-card-header">
                <span className="order-handle">{o.order_handle}</span>
                <StatusBadge status={o.status} />
              </div>
              <ul className="order-items">
                {o.items.map((i) => (
                  <li key={i.id}>
                    {i.quantity}× {i.name}
                    {/* The build, under the drink. This is the instruction,
                        not decoration: a ticket that says "House Marg" when
                        the patron paid for a reposado with no salt produces
                        the wrong drink and a remake at the busiest moment. */}
                    {i.modifier_labels.length > 0 && (
                      <span className="order-item-mods">{i.modifier_labels.join(' · ')}</span>
                    )}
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
                disabled={!o.binding_id && !cancelArmed}
                onClick={() => (cancelArmed ? armedTap(o) : o.binding_id && release(o.binding_id))}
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

      {awaitingReconfirm.length > 0 && (
        <section className="queue-section reconfirm-section">
          <h2 className="queue-heading">Needs a reply ({awaitingReconfirm.length})</h2>
          <p className="reconfirm-hint">
            The patron decides — drop the drink or swap it — from their own order page. Void is the only
            thing staff can do here if nobody answers.
          </p>
          <ul className="order-list">
            {awaitingReconfirm.map((o) => (
              <li key={o.id} className="order-card order-card-reconfirm">
                <div className="order-card-header">
                  <span className="order-handle">{o.order_handle}</span>
                  <StatusBadge status={o.status} />
                </div>
                <ul className="order-items">
                  {o.items
                    .filter((i) => i.status === 'eightysixed')
                    .map((i) => (
                      <li key={i.id} className="order-item-eightysixed">
                        {i.quantity}× {i.name}
                        <span className="order-item-mods">{i.eightysixed_reason}</span>
                      </li>
                    ))}
                </ul>
                <div className="order-card-footer">
                  <span>
                    {o.reconfirm_requested_at ? `Waiting ${minutesSince(o.reconfirm_requested_at)} min` : 'Waiting'}
                  </span>
                  <button className="link-button" onClick={() => voidOrder(o.id, 'no-show / mistake')}>
                    Void order
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Step one: which drink, which ingredient, or the whole order — big
          buttons, since this is exactly the moment a bartender's hands are
          full or wet and a small target is how the wrong thing gets
          cancelled. */}
      {cancelPicker && (
        <div className="cancel-picker-backdrop" onClick={() => setCancelPicker(null)}>
          <div className="cancel-picker" onClick={(e) => e.stopPropagation()}>
            <h3>Cancel {cancelPicker.label}</h3>
            <p className="cancel-picker-hint">What are you cancelling?</p>
            <div className="cancel-picker-grid">
              {cancelPicker.items.map((i) => (
                <button
                  key={`${i.kind}-${i.id}`}
                  className="cancel-picker-btn"
                  onClick={() => pickCancelTarget({ kind: i.kind, id: i.id, label: i.label, orderId: cancelPicker.orderId })}
                >
                  {i.kind === 'menu-item' ? `${i.quantity}× ${i.label}` : i.label}
                  {/* Which drink this ingredient belongs to — "Reposado" alone
                      doesn't say whose tequila it is on a ticket with two
                      different cocktails. */}
                  {i.kind !== 'menu-item' && <span className="cancel-picker-btn-sub">{i.sub}</span>}
                </button>
              ))}
              <button
                className="cancel-picker-btn cancel-picker-btn-order"
                onClick={() => pickCancelTarget({ kind: 'order', id: cancelPicker.orderId, label: cancelPicker.label })}
              >
                Whole order
              </button>
            </div>
            <button className="link-button" onClick={() => setCancelPicker(null)}>
              Never mind
            </button>
          </div>
        </div>
      )}

      {/* Step two (or the only step, from the catalog panel). A whole-order
          cancel has no separate confirm tap — picking the reason below is
          the confirmation, so the only other way out of this screen is
          "Never mind". Everything else (86ing an item/ingredient) always
          sends the same fixed "Out of stock" reason, so it keeps the
          explain-then-confirm shape instead. */}
      {cancelTarget && (
        <div className="eightysix-panel-backdrop" onClick={() => setCancelTarget(null)}>
          <div className="eightysix-panel" onClick={(e) => e.stopPropagation()}>
            <h3>
              {cancelTarget.kind === 'order'
                ? `Cancel order ${cancelTarget.label}`
                : isTicketCancel
                  ? `Cancel ${cancelTarget.label}`
                  : `86 ${cancelTarget.label}`}
            </h3>
            {cancelTarget.kind === 'order' ? (
              <>
                <p className="cancel-picker-hint">Why?</p>
                <div className="cancel-picker-grid">
                  {VOID_REASON_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      className="cancel-picker-btn"
                      onClick={() => confirmCancelTarget(preset)}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                {cancelError && <p className="field-error">{cancelError}</p>}
                <button className="link-button" onClick={() => setCancelTarget(null)}>
                  Never mind
                </button>
              </>
            ) : (
              <>
                <p className="eightysix-copy">
                  Anyone with this on an open order will be told it's out of stock.
                </p>
                {cancelTarget.orderId && (
                  <label className="eightysix-checkbox">
                    <input
                      type="checkbox"
                      checked={cancelTicketOnly}
                      onChange={(e) => setCancelTicketOnly(e.target.checked)}
                    />
                    Just this ticket — leave it orderable for everyone else
                  </label>
                )}
                {cancelError && <p className="field-error">{cancelError}</p>}
                <div className="eightysix-panel-actions">
                  <button className="btn btn-danger" onClick={() => confirmCancelTarget(OUT_OF_STOCK_REASON)}>
                    {isTicketCancel ? 'Cancel it' : '86 it'}
                  </button>
                  <button className="btn btn-secondary" onClick={() => setCancelTarget(null)}>
                    Never mind
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {(() => {
        // Spirits are a bar inventory fact, not a per-cocktail one — "the
        // Reposado ran out" shouldn't have to be found separately under
        // every cocktail that happens to pour it. Pulled out here into one
        // shared section, named for the spirit itself ("Tequila", not
        // "Tequila — House Marg") — which cocktail it's in is exactly the
        // fact this section exists to make you stop needing. CatalogItemRows
        // excludes 'spirit' groups from wherever an item would otherwise
        // have listed them, so nothing renders twice.
        const spiritGroups = catalog.flatMap((item) => item.modifier_groups.filter((g) => g.category === 'spirit'))
        const cocktailItems = catalog.filter((item) => item.category === 'cocktail')
        const beerItems = catalog.filter((item) => item.category === 'beer')
        const otherItems = catalog.filter((item) => item.category !== 'cocktail' && item.category !== 'beer')
        const actions: CatalogActions = {
          pickCancelTarget,
          unEightySixMenuItem,
          unEightySixModifierGroup,
          unEightySixModifierOption,
        }

        return (
          <details
            className="past-orders catalog-panel"
            open={catalogOpen}
            onToggle={(e) => {
              const open = (e.target as HTMLDetailsElement).open
              setCatalogOpen(open)
              if (open) loadCatalog()
            }}
          >
            <summary>86 / un-86 menu &amp; addons</summary>
            <table className="catalog-table">
              <tbody>
                {spiritGroups.length > 0 && (
                  <>
                    <tr>
                      <td colSpan={2} className="catalog-section-heading">
                        Spirits
                      </td>
                    </tr>
                    {spiritGroups.map((group) => (
                      <Fragment key={group.id}>
                        {/* No 86 button on the spirit's own row: every group tagged
                            'spirit' is a choice group (a brand's a toggle would make
                            no sense), so this is a heading over its options, not an
                            action of its own — see CatalogRow's comment. */}
                        <CatalogRow depth={0} active={group.active} label={group.label} reason={group.eightysixed_reason} />
                        {group.options.map((option) => (
                          <CatalogRow
                            key={option.id}
                            depth={1}
                            active={option.active}
                            label={option.label}
                            reason={option.eightysixed_reason}
                            onEightySix={() =>
                              pickCancelTarget({ kind: 'modifier-option', id: option.id, label: option.label })
                            }
                            onUnEightySix={() => unEightySixModifierOption(option.id)}
                          />
                        ))}
                      </Fragment>
                    ))}
                  </>
                )}

                {cocktailItems.length > 0 && (
                  <>
                    <tr>
                      <td colSpan={2} className="catalog-section-heading">
                        Cocktails
                      </td>
                    </tr>
                    {cocktailItems.map((item) => (
                      <CatalogItemRows key={item.id} item={item} actions={actions} />
                    ))}
                  </>
                )}

                {beerItems.length > 0 && (
                  <>
                    <tr>
                      <td colSpan={2} className="catalog-section-heading">
                        Beer
                      </td>
                    </tr>
                    {beerItems.map((item) => (
                      <CatalogItemRows key={item.id} item={item} actions={actions} />
                    ))}
                  </>
                )}

                {otherItems.length > 0 && (
                  <>
                    <tr>
                      <td colSpan={2} className="catalog-section-heading">
                        Other
                      </td>
                    </tr>
                    {otherItems.map((item) => (
                      <CatalogItemRows key={item.id} item={item} actions={actions} />
                    ))}
                  </>
                )}
              </tbody>
            </table>
          </details>
        )
      })()}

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
                {/* The disposition uncollected has always needed: the timer
                    returned the card without capturing (see mark-collected's
                    docstring), so it's still a decision owed to someone,
                    not a finished order — these are its only two answers. */}
                {o.status === 'uncollected' && (
                  <div className="order-card-actions">
                    <button className="link-button" onClick={() => markOrderCollected(o.id)}>
                      Mark collected
                    </button>
                    <button
                      className="link-button"
                      onClick={() => pickCancelTarget({ kind: 'order', id: o.id, label: o.order_handle })}
                    >
                      Void
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </Layout>
  )
}
