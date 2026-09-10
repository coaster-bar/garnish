// Mirrors backend/app/schemas/*.py response shapes.

/** A row in the venue index. Smaller than VenuePublic on purpose. */
export type VenueSummary = {
  name: string
  slug: string
  address: string | null
  /** Storefront photo, or null — a venue lists and orders fine without one. */
  image_url: string | null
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
  /**
   * The most drinks one order can hold here. Used to stop the menu stepper
   * at the cap and say why — the backend refuses the checkout regardless,
   * but a disabled `+` is a better place to learn a house rule than a
   * rejected order.
   */
  max_drinks_per_order: number
}

/** One choice inside a `choice` group — a specific tequila, say. */
export type ModifierOption = {
  key: string
  label: string
  /** Added to the drink's base price when this option is the one picked. */
  price_delta_cents: number
}

/**
 * One customization control on one drink. Mirrors ModifierGroupOut.
 *
 * `default` is the house build — what the drink is when nobody touches
 * anything — and is a boolean for a toggle, an option key for a choice.
 *
 * `label_on`/`label_off` are the bartender's words for a toggle, not the
 * patron's: the control is labelled `label`, but the ticket says "No salt".
 */
export type ModifierGroup = {
  key: string
  label: string
  type: 'toggle' | 'choice'
  default: boolean | string | null
  label_on: string | null
  label_off: string | null
  /** Toggles only: what turning it on costs. */
  price_delta_cents: number
  /** Choices only. */
  options: ModifierOption[]
}

export type ModifierConfig = { groups: ModifierGroup[] }

export type MenuItem = {
  id: string
  number: number
  name: string
  /**
   * Optional blurb, in the inline Markdown subset lib/markdown.tsx renders —
   * never HTML, and never rendered as HTML. Null on most items: a drink is
   * fully orderable without one.
   */
  description: string | null
  price_cents: number
  category: string | null
  /** Item art, or null. Never required for an item to be orderable. */
  image_url: string | null
  /**
   * How this drink can be customized, or null for one that can't be — which
   * is most of them, and is also what a venue's malformed config degrades to.
   * The prices in here are for previewing a total; the server re-prices every
   * selection from its own copy when the order is placed.
   */
  modifiers: ModifierConfig | null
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

export type OrderItemOut = {
  /** Names a line in an amend decision — which eightysixed row a drop/swap applies to. */
  id: string
  name: string
  quantity: number
  /** Base price plus whatever the chosen modifiers added, as one number. */
  unit_price_cents: number
  /** How it was built, in the bartender's words: ["Vela Reposado", "No salt"]. */
  modifier_labels: string[]
  status: 'ordered' | 'served' | 'eightysixed'
  /** Set only once status === 'eightysixed' — why this line was dropped. */
  eightysixed_reason: string | null
}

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
  items: { name: string; quantity: number; modifier_labels: string[] }[]
}

export type StaffOut = { id: string; name: string }

/** One entry of an order item's frozen modifiers snapshot. `key`/`value`
 * resolve against the catalog's modifier_groups/options — see how the
 * ticket-cancel picker in admin/Queue.tsx uses this to offer "just the
 * Reposado", not just the whole drink. */
export type AdminOrderItemModifierOut = {
  key: string
  label: string
  type: 'toggle' | 'choice'
  value: boolean | string
  value_label: string
  price_delta_cents: number
}

export type AdminOrderItemOut = {
  id: string
  menu_item_id: string
  name: string
  quantity: number
  modifier_labels: string[]
  modifiers: AdminOrderItemModifierOut[]
  status: 'ordered' | 'served' | 'eightysixed'
  eightysixed_reason: string | null
}

export type AdminOrderOut = {
  id: string
  order_handle: string
  status: OrderStatusValue
  tip_cents: number
  total_cents: number
  items: AdminOrderItemOut[]
  token_label: string | null
  binding_id: string | null
  /** When this order was pulled into awaiting_reconfirm, or null. */
  reconfirm_requested_at: string | null
}

/** Scope for an 86 action — see backend/app/schemas/admin.py EightySixIn. */
export type EightySixScope = 'venue' | 'ticket'

export type AdminModifierOptionOut = {
  id: string
  key: string
  label: string
  price_delta_cents: number
  active: boolean
  eightysixed_reason: string | null
}

export type AdminModifierGroupOut = {
  id: string
  key: string
  type: 'toggle' | 'choice'
  label: string
  /** Admin-catalog grouping only, e.g. 'spirit' — pulls this group into a
   * shared section on the 86 screen instead of listing it under its item. */
  category: string | null
  active: boolean
  eightysixed_reason: string | null
  options: AdminModifierOptionOut[]
}

/** The 86/un-86 picker's read surface. Not a general menu editor. */
export type AdminMenuItemOut = {
  id: string
  number: number
  name: string
  /** Mirrors MenuItem.category ('beer', 'cocktail', ...) — same field the
   * patron menu sections off, reused here to group the 86 screen. */
  category: string | null
  active: boolean
  eightysixed_reason: string | null
  modifier_groups: AdminModifierGroupOut[]
}

export type AmendDecision = {
  order_item_id: string
  action: 'drop' | 'swap'
  menu_item_id?: string
  modifiers?: Record<string, boolean | string>
}


// ---- platform console (/platform) --------------------------------------
//
// The operator tier, not the venue tier: these mirror backend/app/schemas/
// platform.py. Kept at the bottom and clearly fenced because nothing on the
// patron or tablet surface should ever import them.

export type PlatformVenue = {
  id: string
  slug: string
  name: string
  address: string | null
  /** trial | active | paused | closed — shown, never filtered on. Provisioning
   *  a deck for a bar that has not opened yet is the normal case. */
  status: string
  card_count: number
}

/** One entry of the curated pool, plus whether this venue has spent it. */
export type TokenLabelOption = {
  emoji: string
  word: string
  label: string
  taken_by_card_id: string | null
  taken_by_short_code: string | null
}

export type PlatformCard = {
  id: string
  tag_id: string
  short_code: string
  token_label: string
  status: 'available' | 'bound' | 'disabled'
  station_id: string | null
  station_label: string | null
  /** A patron is holding a message naming this card right now. Derived from
   *  bindings, not from `status` — see _live_card_ids in the backend. Every
   *  edit is refused while this is true. */
  in_use: boolean
}

export type PlatformStation = {
  id: string
  label: string
}

/** PATCH body — only the keys present are applied (backend reads
 *  model_fields_set), so an omitted key means "leave alone". */
export type PlatformCardPatch = {
  tag_id?: string
  token_label?: string
  short_code?: string
  station_id?: string | null
  status?: 'available' | 'disabled'
}
