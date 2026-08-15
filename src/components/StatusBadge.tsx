import type { OrderStatusValue } from '../lib/types'

const LABELS: Record<OrderStatusValue, string> = {
  pending_confirm: 'Pending',
  confirmed: 'In queue',
  // "Held", not "Paid" — under spec §7 the card is authorized at confirm and
  // only charged when the bartender releases. Telling a patron they've paid
  // for a drink they haven't collected is both wrong and the thing that
  // generates the chargeback.
  authorized: 'Held',
  making: 'Making',
  ready: 'Ready',
  completed: 'Picked up',
  uncollected: 'Not collected',
  voided: 'Voided',
  refunded: 'Refunded',
}

export function StatusBadge({ status }: { status: OrderStatusValue }) {
  return <span className={`status-badge status-${status}`}>{LABELS[status]}</span>
}
