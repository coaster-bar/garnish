import type { Menu, MenuItem } from './types'

// The menu arrives divided into sections, which is what the menu screen wants
// and exactly what the cart and checkout screens don't: those only need to
// turn a stored item id into a name and a price.
//
// Deduping matters. An item appears under "Most ordered" *and* under its own
// section, so a naive flatten yields it twice — and a cart that reduced over
// that list would charge for the drink twice.

/** Every distinct item on the menu, keyed by id. */
export function menuItemsById(menu: Menu | null): Map<string, MenuItem> {
  const byId = new Map<string, MenuItem>()
  for (const section of menu?.sections ?? []) {
    for (const item of section.items) byId.set(item.id, item)
  }
  return byId
}
