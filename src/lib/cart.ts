export type CartLine = { menuItemId: string; quantity: number }

// Local-only, per-browser cart — no reason for it to sync across tabs or
// devices the way the old mock's whole app state did. It's gone the moment
// checkout succeeds (see clearCart usage in routes/patron/Cart.tsx).
const CART_KEY = 'coaster-cart'

export function getCart(): CartLine[] {
  try {
    return JSON.parse(localStorage.getItem(CART_KEY) ?? '[]')
  } catch {
    return []
  }
}

function setCart(cart: CartLine[]): CartLine[] {
  localStorage.setItem(CART_KEY, JSON.stringify(cart))
  return cart
}

export function addToCart(menuItemId: string): CartLine[] {
  const cart = getCart()
  const existing = cart.find((l) => l.menuItemId === menuItemId)
  const next = existing
    ? cart.map((l) => (l.menuItemId === menuItemId ? { ...l, quantity: l.quantity + 1 } : l))
    : [...cart, { menuItemId, quantity: 1 }]
  return setCart(next)
}

export function removeFromCart(menuItemId: string): CartLine[] {
  const next = getCart()
    .map((l) => (l.menuItemId === menuItemId ? { ...l, quantity: l.quantity - 1 } : l))
    .filter((l) => l.quantity > 0)
  return setCart(next)
}

export function clearCart(): CartLine[] {
  return setCart([])
}
