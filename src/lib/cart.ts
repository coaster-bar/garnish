export type CartLine = { menuItemId: string; quantity: number }

// Local-only, per-browser cart — no reason for it to sync across tabs or
// devices the way the old mock's whole app state did. It's gone the moment
// checkout succeeds (see clearCart usage in routes/patron/Checkout.tsx).
//
// Keyed by venue. The cart used to live under one global key, which was
// harmless while the app knew a single hardcoded venue and actively wrong now
// that a patron can leave one bar's menu and open another's: the lines are
// menu item ids belonging to the venue they were chosen at, so a shared cart
// would either silently drop them at render time or send another bar's drinks
// to this bar's rail.
const cartKey = (slug: string) => `coaster-cart:${slug}`

export function getCart(slug: string): CartLine[] {
  try {
    return JSON.parse(localStorage.getItem(cartKey(slug)) ?? '[]')
  } catch {
    return []
  }
}

function setCart(slug: string, cart: CartLine[]): CartLine[] {
  localStorage.setItem(cartKey(slug), JSON.stringify(cart))
  return cart
}

export function addToCart(slug: string, menuItemId: string): CartLine[] {
  const cart = getCart(slug)
  const existing = cart.find((l) => l.menuItemId === menuItemId)
  const next = existing
    ? cart.map((l) => (l.menuItemId === menuItemId ? { ...l, quantity: l.quantity + 1 } : l))
    : [...cart, { menuItemId, quantity: 1 }]
  return setCart(slug, next)
}

export function removeFromCart(slug: string, menuItemId: string): CartLine[] {
  const next = getCart(slug)
    .map((l) => (l.menuItemId === menuItemId ? { ...l, quantity: l.quantity - 1 } : l))
    .filter((l) => l.quantity > 0)
  return setCart(slug, next)
}

export function clearCart(slug: string): CartLine[] {
  return setCart(slug, [])
}
