export type TipMode = 'default' | 'percent' | 'flat' | 'round'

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
