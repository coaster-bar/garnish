import type { MenuItem } from './types'
import { resolveSelections, selectionKey, type Selections } from './modifiers'

/**
 * The cart holds *units*, not quantities.
 *
 * It used to be `{ menuItemId, quantity }`, which is the right shape right up
 * until two of the same drink can differ. Two margs where one skips the salt
 * are not "2× House Marg" — they're two drinks with different instructions,
 * and a quantity can't hold that. So each tap of + is its own unit with its
 * own selections, and quantities are recovered by counting.
 *
 * Selections are stored sparse: only what the patron actually changed. A unit
 * with `{}` is the house build, which is also what every unit added from the
 * menu screen starts as, and what an order placed before this existed meant.
 * Defaults are filled in from the menu when it's time to price or submit
 * (see lib/modifiers.ts).
 *
 * Local-only, per-browser, and keyed by venue — the lines are menu item ids
 * belonging to the venue they were chosen at, so a shared cart would either
 * silently drop them at render time or send another bar's drinks to this
 * bar's rail. Gone the moment checkout succeeds.
 */
export type CartUnit = {
  /** Identity for React keys and for editing one unit of several identical ones. */
  uid: string
  menuItemId: string
  selections: Selections
}

const cartKey = (slug: string) => `coaster-cart:${slug}`

let uidCounter = 0
function newUid(): string {
  uidCounter += 1
  return `${Date.now().toString(36)}-${uidCounter}`
}

/**
 * Read the cart, upgrading the old quantity-based shape if that's what's
 * there. A patron with a cart open across a deploy must not lose their
 * drinks, and must not get a blank screen from a JSON shape we stopped
 * writing — one stale localStorage key is not worth a broken checkout.
 */
export function getCart(slug: string): CartUnit[] {
  let raw: unknown
  try {
    raw = JSON.parse(localStorage.getItem(cartKey(slug)) ?? '[]')
  } catch {
    return []
  }
  if (!Array.isArray(raw)) return []

  const units: CartUnit[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const line = entry as Partial<CartUnit> & { quantity?: number }
    if (typeof line.menuItemId !== 'string') continue
    if (typeof line.quantity === 'number') {
      // The old shape. Every unit becomes a house build, which is exactly what
      // it was when it was added.
      for (let i = 0; i < line.quantity; i++) {
        units.push({ uid: newUid(), menuItemId: line.menuItemId, selections: {} })
      }
      continue
    }
    units.push({
      uid: typeof line.uid === 'string' ? line.uid : newUid(),
      menuItemId: line.menuItemId,
      selections: typeof line.selections === 'object' && line.selections ? line.selections : {},
    })
  }
  return units
}

function setCart(slug: string, cart: CartUnit[]): CartUnit[] {
  localStorage.setItem(cartKey(slug), JSON.stringify(cart))
  return cart
}

/** How many of one drink are in the cart, however they're each built. */
export function quantityOf(cart: CartUnit[], menuItemId: string): number {
  return cart.filter((u) => u.menuItemId === menuItemId).length
}

/** Add one, built the house way. Customizing happens in the cart. */
export function addToCart(slug: string, menuItemId: string): CartUnit[] {
  return setCart(slug, [...getCart(slug), { uid: newUid(), menuItemId, selections: {} }])
}

/**
 * Remove one of this drink — the last one added, since the menu screen's
 * stepper has no way to say which. Anything customized was customized in the
 * cart, where units can be removed individually.
 */
export function removeFromCart(slug: string, menuItemId: string): CartUnit[] {
  const cart = getCart(slug)
  const last = cart.map((u) => u.menuItemId).lastIndexOf(menuItemId)
  if (last === -1) return cart
  return setCart(slug, [...cart.slice(0, last), ...cart.slice(last + 1)])
}

export function removeUnit(slug: string, uid: string): CartUnit[] {
  return setCart(slug, getCart(slug).filter((u) => u.uid !== uid))
}

/** Change one option on one unit, leaving its siblings alone. */
export function setUnitSelection(slug: string, uid: string, groupKey: string, value: boolean | string): CartUnit[] {
  return setCart(
    slug,
    getCart(slug).map((u) =>
      u.uid === uid ? { ...u, selections: { ...u.selections, [groupKey]: value } } : u,
    ),
  )
}

/** Duplicate a unit with its selections intact — "another one of those". */
export function duplicateUnit(slug: string, uid: string): CartUnit[] {
  const cart = getCart(slug)
  const at = cart.findIndex((u) => u.uid === uid)
  if (at === -1) return cart
  const copy = { ...cart[at], uid: newUid(), selections: { ...cart[at].selections } }
  return setCart(slug, [...cart.slice(0, at + 1), copy, ...cart.slice(at + 1)])
}

export function clearCart(slug: string): CartUnit[] {
  return setCart(slug, [])
}

/**
 * The cart as order lines, ready to send.
 *
 * Units that are the same drink built the same way collapse into one line
 * with a quantity — three plain lagers are one line, not three — while any
 * difference in selections splits them. Selections go out resolved rather
 * than sparse, so the server is told what was ordered rather than left to
 * infer it from what's missing.
 *
 * A unit whose menu item isn't in `byId` is still sent, with whatever the
 * patron explicitly chose and nothing filled in. That case is not exotic: the
 * order can be placed the moment a returning patron's session resolves, which
 * can be before the menu request comes back. Dropping those units would turn
 * "the menu was slow" into an empty cart and a rejected order, and the server
 * applies the same house defaults this would have.
 */
export function toOrderLines(
  cart: CartUnit[],
  byId: Map<string, MenuItem>,
): { menu_item_id: string; quantity: number; modifiers?: Selections }[] {
  const lines: { menu_item_id: string; quantity: number; modifiers?: Selections }[] = []
  const seen = new Map<string, number>()

  for (const unit of cart) {
    const item = byId.get(unit.menuItemId)
    const resolved = item ? resolveSelections(item, unit.selections) : { ...unit.selections }
    // Without the menu there are no groups to order the signature by, so fall
    // back to sorted entries — same job, just without the item's own ordering.
    const signature = item
      ? `${item.id}::${selectionKey(item, unit.selections)}`
      : `${unit.menuItemId}::${JSON.stringify(Object.entries(resolved).sort())}`
    const at = seen.get(signature)
    if (at !== undefined) {
      lines[at].quantity += 1
      continue
    }
    seen.set(signature, lines.length)
    lines.push({
      menu_item_id: unit.menuItemId,
      quantity: 1,
      // Omitted entirely for a drink with nothing to choose, rather than sent
      // as {} — the server treats a customization on an uncustomizable item
      // as an error, and an empty object shouldn't have to be a special case
      // on that path.
      ...(Object.keys(resolved).length ? { modifiers: resolved } : {}),
    })
  }
  return lines
}
