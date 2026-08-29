import { removeUnit, setUnitSelection, type CartUnit } from '../lib/cart'
import { describeSelections, isCustomizable, resolveSelections, unitPriceCents } from '../lib/modifiers'
import type { MenuItem } from '../lib/types'

/**
 * The drinks in a cart, with per-unit customization.
 *
 * Shared by the cart and checkout screens deliberately. They used to render
 * the same list twice from two copies of the same JSX, which was harmless
 * while a line was a name and a price and stops being harmless the moment one
 * of them can be edited: a patron who changes a drink on one screen and sees
 * the old build on the next has no way to know which one they're paying for.
 *
 * Two drinks of the same kind built the same way share a summary line and a
 * quantity — nobody wants "1× Lager" three times. A drink that *can* be
 * customized also lists its units underneath, one line each, so the second
 * marg can lose its salt without the first one changing. Drinks with nothing
 * to choose stay a single quiet line, which is most of a menu.
 */
export function OrderLines({
  slug,
  cart,
  byId,
  onChange,
}: {
  slug: string
  cart: CartUnit[]
  byId: Map<string, MenuItem>
  /** Omit to render read-only — the same lines, without the controls. */
  onChange?: (cart: CartUnit[]) => void
}) {
  // Grouped by drink, in the order each first appeared, so the list doesn't
  // reshuffle itself under the patron's thumb when they change an option.
  const groups: { item: MenuItem; units: CartUnit[] }[] = []
  const at = new Map<string, number>()
  for (const unit of cart) {
    const item = byId.get(unit.menuItemId)
    if (!item) continue
    const index = at.get(item.id)
    if (index === undefined) {
      at.set(item.id, groups.length)
      groups.push({ item, units: [unit] })
    } else {
      groups[index].units.push(unit)
    }
  }

  return (
    <ul className="cart-list">
      {groups.map(({ item, units }) => {
        const groupTotal = units.reduce((sum, u) => sum + unitPriceCents(item, u.selections), 0)
        return (
          <li key={item.id} className="cart-group">
            <div className="cart-row">
              <span>
                {units.length}× {item.name}
              </span>
              <span>${(groupTotal / 100).toFixed(2)}</span>
            </div>

            {isCustomizable(item) && (
              <ul className="unit-list">
                {units.map((unit, i) => {
                  const resolved = resolveSelections(item, unit.selections)
                  const unitPrice = unitPriceCents(item, unit.selections)
                  return (
                    <li key={unit.uid} className="unit-row">
                      <div className="unit-head">
                        {/* The ordinal is the whole point of this list: it's
                            what lets a patron tell one marg from the other. */}
                        <span className="unit-ordinal">#{i + 1}</span>
                        <span className="unit-price">${(unitPrice / 100).toFixed(2)}</span>
                        {onChange && (
                          <button
                            className="link-button unit-remove"
                            onClick={() => onChange(removeUnit(slug, unit.uid))}
                            aria-label={`Remove ${item.name} #${i + 1}`}
                          >
                            Remove
                          </button>
                        )}
                      </div>

                      {onChange ? (
                        <div className="unit-options">
                          {(item.modifiers?.groups ?? []).map((group) => {
                            const id = `mod-${unit.uid}-${group.key}`
                            const delta = group.type === 'toggle' ? group.price_delta_cents : 0
                            if (group.type === 'toggle') {
                              return (
                                <label key={group.key} className="mod-toggle" htmlFor={id}>
                                  <input
                                    id={id}
                                    type="checkbox"
                                    checked={resolved[group.key] === true}
                                    onChange={(e) =>
                                      onChange(setUnitSelection(slug, unit.uid, group.key, e.target.checked))
                                    }
                                  />
                                  <span>{group.label}</span>
                                  {delta > 0 && <span className="mod-delta">+${(delta / 100).toFixed(2)}</span>}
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
                                  onChange={(e) =>
                                    onChange(setUnitSelection(slug, unit.uid, group.key, e.target.value))
                                  }
                                >
                                  {group.options.map((option) => (
                                    <option key={option.key} value={option.key}>
                                      {/* The surcharge belongs in the option
                                          text, not next to the control: it
                                          differs per option, so showing it
                                          outside would only ever describe
                                          whichever one is currently picked. */}
                                      {option.label}
                                      {option.price_delta_cents > 0
                                        ? ` +$${(option.price_delta_cents / 100).toFixed(2)}`
                                        : ''}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )
                          })}
                        </div>
                      ) : (
                        <p className="unit-summary">{describeSelections(item, unit.selections).join(' · ')}</p>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </li>
        )
      })}
    </ul>
  )
}
