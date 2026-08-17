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
  // An item was 86'd and the patron has been asked whether to go ahead with
  // the rest. Nothing moves until they answer, so the label says who is being
  // waited on rather than describing the drink.
  awaiting_reconfirm: 'Needs your reply',
  voided: 'Voided',
}

export function StatusBadge({ status }: { status: OrderStatusValue }) {
  return <span className={`status-badge status-${status}`}>{LABELS[status]}</span>
}
