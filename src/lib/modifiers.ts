import type { MenuItem, ModifierGroup } from './types'

/**
 * Drink customization, patron side.
 *
 * Everything here is for *showing* a patron what they're choosing and what it
 * will cost. None of it is authoritative: the browser sends chosen keys and
 * the server prices them from the venue's own config (see
 * backend/app/services/modifiers.py). Keeping the arithmetic in step matters
 * anyway — a preview that disagrees with the charge is worse than no preview —
 * but the disagreement can only ever be cosmetic here, never financial.
 */

/** What a patron picked, by group key. Missing keys mean the house default. */
export type Selections = Record<string, boolean | string>

/** The house build: what the drink is when nobody touches anything. */
export function defaultValue(group: ModifierGroup): boolean | string {
  if (group.type === 'toggle') return group.default === true
  if (typeof group.default === 'string') return group.default
  // A choice with no default configured falls back to its first option rather
  // than to nothing — a select with no selection would submit as undefined and
  // the server would reject the line at checkout, which is a dead end the
  // patron can't fix from here.
  return group.options[0]?.key ?? ''
}

/** Fill in every group the item offers, so nothing rides on an absent key. */
export function resolveSelections(item: MenuItem, selections: Selections): Selections {
  const groups = item.modifiers?.groups ?? []
  const out: Selections = {}
  for (const group of groups) {
    const chosen = selections[group.key]
    out[group.key] = chosen === undefined ? defaultValue(group) : chosen
  }
  return out
}

/** What the chosen options add to this drink's base price. */
export function priceDeltaCents(item: MenuItem, selections: Selections): number {
  const resolved = resolveSelections(item, selections)
  let delta = 0
  for (const group of item.modifiers?.groups ?? []) {
    const value = resolved[group.key]
    if (group.type === 'toggle') {
      if (value === true) delta += group.price_delta_cents
    } else {
      delta += group.options.find((o) => o.key === value)?.price_delta_cents ?? 0
    }
  }
  return delta
}

export function unitPriceCents(item: MenuItem, selections: Selections): number {
  return item.price_cents + priceDeltaCents(item, selections)
}

/**
 * The selections as short lines, in the same words the bartender's ticket
 * uses — so what a patron reads in the cart is what the rail is told to make.
 */
export function describeSelections(item: MenuItem, selections: Selections): string[] {
  const resolved = resolveSelections(item, selections)
  const out: string[] = []
  for (const group of item.modifiers?.groups ?? []) {
    const value = resolved[group.key]
    if (group.type === 'toggle') {
      out.push(value === true ? group.label_on || group.label : group.label_off || `No ${group.label.toLowerCase()}`)
    } else {
      const option = group.options.find((o) => o.key === value)
      if (option) out.push(option.label)
    }
  }
  return out
}

/**
 * A stable string for one set of selections, used to decide which units are
 * the same drink. Built from the item's own group order rather than from
 * Object.keys, because key order in a stored object is whatever the patron
 * happened to tap first — and two identical margs must not become two lines
 * on the bartender's ticket over that.
 */
export function selectionKey(item: MenuItem, selections: Selections): string {
  const resolved = resolveSelections(item, selections)
  return (item.modifiers?.groups ?? []).map((g) => `${g.key}=${String(resolved[g.key])}`).join('|')
}

export function isCustomizable(item: MenuItem): boolean {
  return (item.modifiers?.groups.length ?? 0) > 0
}
