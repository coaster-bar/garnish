export type TipMode = 'default' | 'percent' | 'flat' | 'round'

/** A tip as picked on a screen: a mode, plus the number the two numeric modes
 * need. The shape both the cart and the amend panel hold in state and send. */
export type TipChoice = { mode: TipMode; value?: number }

export type TotalsPreview = {
  subtotalCents: number
  taxCents: number
  tipCents: number
  totalCents: number
}

// Client-side preview only, shown before checkout — mirrors
// backend/app/services/tip_service.py's math so the cart screen's number is
// close to what checkout will return. The backend's response from
// POST .../orders is always the authoritative total, never this.
export function computeTotalsPreview(
  subtotalCents: number,
  taxRatePercent: number,
  defaultGratuityPercent: number,
  tip: { mode: TipMode; value?: number },
): TotalsPreview {
  const taxCents = Math.round(subtotalCents * (taxRatePercent / 100))

  let tipCents = 0
  if (tip.mode === 'default') {
    tipCents = Math.round(subtotalCents * (defaultGratuityPercent / 100))
  } else if (tip.mode === 'percent') {
    tipCents = Math.round(subtotalCents * ((tip.value ?? 0) / 100))
  } else if (tip.mode === 'flat') {
    tipCents = Math.round((tip.value ?? 0) * 100)
  } else if (tip.mode === 'round') {
    const defaultTip = Math.round(subtotalCents * (defaultGratuityPercent / 100))
    const naiveTotal = subtotalCents + taxCents + defaultTip
    const roundedTotal = Math.ceil(naiveTotal / 500) * 500
    tipCents = defaultTip + (roundedTotal - naiveTotal)
  }

  const totalCents = subtotalCents + taxCents + tipCents
  return { subtotalCents, taxCents, tipCents, totalCents }
}

/**
 * The tip an amend carries over, when the patron doesn't re-pick one.
 *
 * Mirrors tip_service.reprice_tip_on_amend — the tip follows the drinks as a
 * rate, keeping whatever rate was chosen if it was at or above the house
 * default and falling back to the default if it was below (including zero,
 * which has no rate to carry). Preview only: this is what the amend panel
 * shows before the patron confirms, and the backend's own answer is the one
 * that gets charged.
 *
 * The rate is recovered from cents rather than read off a stored mode,
 * because `orders` has never persisted tip_mode/tip_value — same reasoning,
 * and the same limitation, as the Python.
 */
export function repriceTipOnAmend(
  oldSubtotalCents: number,
  oldTipCents: number,
  newSubtotalCents: number,
  defaultGratuityPercent: number,
): number {
  if (newSubtotalCents <= 0) return 0
  const effectivePercent = oldSubtotalCents > 0 ? (oldTipCents / oldSubtotalCents) * 100 : 0
  const rate = Math.max(effectivePercent, defaultGratuityPercent)
  return Math.round(newSubtotalCents * (rate / 100))
}
