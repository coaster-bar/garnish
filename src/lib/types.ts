// Mirrors backend/app/schemas/*.py response shapes.

/** A row in the venue index. Smaller than VenuePublic on purpose. */
export type VenueSummary = {
  name: string
  slug: string
  address: string | null
  web_ordering_enabled: boolean
}

export type VenuePublic = {
  name: string
  slug: string
  timezone: string
  sms_ordering_enabled: boolean
  web_ordering_enabled: boolean
  tax_rate_percent: number
  default_gratuity_percent: number
  tip_presets: number[]
  age_gate_minimum: number
}

export type MenuItem = {
  id: string
  number: number
  name: string
  description: string | null
  price_cents: number
  category: string | null
}

/** One heading on the menu. `key` is the anchor id; `label` is the venue's. */
export type MenuSection = {
  key: string
  label: string
  items: MenuItem[]
}

export type Menu = {
  sections: MenuSection[]
}

/** What checkout still has to ask a given number for. */
export type CheckoutLookup = {
  needs_details: boolean
}

export type PatronMe = {
  phone: string
  dob: string | null
  has_payment_method: boolean
  /** Last four of the card on file, so a patron can tell which one it is. */
  card_last4: string | null
}

// Mirrors ORDER_STATUSES in backend/app/models/orders.py. Kept in step with
// it in both directions: `awaiting_reconfirm` was missing here, which the
// order list would have rendered as an empty badge, and `refunded` was here
// but is deliberately absent there — refund state lives on payments.status,
// because a refunds row always implies money that actually moved.
export type OrderStatusValue =
  | 'pending_confirm'
  | 'confirmed'
  | 'authorized'
  | 'making'
  | 'ready'
  | 'completed'
  | 'uncollected'
  | 'awaiting_reconfirm'
  | 'voided'

export type OrderItemOut = { name: string; quantity: number; unit_price_cents: number }

export type OrderOut = {
  id: string
  status: OrderStatusValue
  order_handle: string
  subtotal_cents: number
  tax_cents: number
  tip_cents: number
  total_cents: number
  items: OrderItemOut[]
  card_last4: string | null
  /** Place in the venue's queue, 1 = next up. Null once it has left the queue. */
  queue_position: number | null
  can_cancel: boolean
  /** Why not, in words meant for the patron. */
  cancel_blocked_reason: string | null
  token_label: string | null
}

/** A row in the patron's own order list. Lighter than OrderOut. */
export type OrderSummary = {
  id: string
  order_handle: string
  status: OrderStatusValue
  total_cents: number
  created_at: string
  venue_name: string
  venue_slug: string
  items: { name: string; quantity: number }[]
}

export type StaffOut = { id: string; name: string }

export type AdminOrderOut = {
  id: string
  order_handle: string
  status: OrderStatusValue
  tip_cents: number
  total_cents: number
  items: { name: string; quantity: number }[]
  token_label: string | null
  binding_id: string | null
}
