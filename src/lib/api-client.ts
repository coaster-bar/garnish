import type {
  AdminMenuItemOut,
  AdminModifierGroupOut,
  AdminModifierOptionOut,
  AdminOrderOut,
  AmendDecision,
  CheckoutLookup,
  EightySixScope,
  Menu,
  OrderOut,
  OrderSummary,
  PatronMe,
  PlatformCard,
  PlatformCardPatch,
  PlatformStation,
  PlatformVenue,
  StaffOut,
  TokenLabelOption,
  VenuePublic,
  VenueSummary,
} from './types'
import type { TipChoice } from './tipMath'

// Falls back to whatever host the page itself was loaded from (with the
// backend's port) rather than a hardcoded 'localhost' — so the same build
// works when opened via 127.0.0.1, a LAN IP from a phone, etc. without
// per-network configuration.
const BASE_URL =
  import.meta.env.VITE_API_BASE_URL || `http://${window.location.hostname}:8000`

export const PATRON_TOKEN_KEY = 'coaster-patron-token'
export const STAFF_TOKEN_KEY = 'coaster-staff-token'
export const PLATFORM_TOKEN_KEY = 'coaster-platform-token'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...options.headers },
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new ApiError(res.status, body.detail ?? res.statusText)
  }
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

function withAuth(tokenKey: string, options: RequestInit): RequestInit {
  const token = localStorage.getItem(tokenKey)
  return {
    ...options,
    headers: { ...options.headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  }
}

function publicRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  return request<T>(path, options)
}

function patronRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  return request<T>(path, withAuth(PATRON_TOKEN_KEY, options))
}

function staffRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  return request<T>(path, withAuth(STAFF_TOKEN_KEY, options))
}

// Its own storage key, not a reuse of STAFF_TOKEN_KEY. The two tokens carry
// different `kind` claims and the backend rejects one where the other is
// expected, so sharing a slot would mean a tablet session silently evicting
// an operator session and vice versa — on the same laptop, that is a logout
// nobody asked for and cannot explain.
function platformRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  return request<T>(path, withAuth(PLATFORM_TOKEN_KEY, options))
}

// One surface for every backend call the frontend makes — see docs/API.md
// for the full route list this is a (partial, wired-so-far) client for.
//
// Every venue-scoped call takes `slug` as its first argument rather than
// closing over a module constant. That constant was the reason the whole app
// could only ever address one bar, and making the parameter explicit means a
// screen cannot call the API without having established which venue it is on.
//
// Not venue-scoped, and deliberately so: getMe, savePaymentMethod, getOrder.
// A patron is platform-global (DATA-MODEL.md §2) — one identity and one card
// across every venue — and an order is addressed by its own id.
export const api = {
  /** The index. `q` is a substring match on name and address; omit for all. */
  listVenues: (q?: string) =>
    publicRequest<VenueSummary[]>(
      `/public/venues${q?.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`,
    ),

  /**
   * Does checkout have more to ask this number than a code?
   *
   * POST rather than GET so the number stays out of URLs, access logs and
   * browser history. Rate limited server-side — it is unauthenticated and
   * answers a question about someone else's phone number.
   */
  checkoutLookup: (slug: string, phone: string) =>
    publicRequest<CheckoutLookup>(`/public/venues/${slug}/checkout/lookup`, {
      method: 'POST',
      body: JSON.stringify({ phone }),
    }),

  getVenue: (slug: string) => publicRequest<VenuePublic>(`/public/venues/${slug}`),
  getMenu: (slug: string) => publicRequest<Menu>(`/public/venues/${slug}/menu`),

  // dev_code is still returned by the backend (its tests read it, and the
  // console SMS provider logs the real message) but no screen shows it: under
  // DEV_AUTH_BYPASS any six digits verify, so printing one particular code
  // implied a precision that wasn't there.
  requestOtp: (slug: string, phone: string) =>
    publicRequest<{ dev_code: string | null }>(`/public/venues/${slug}/auth/request-otp`, {
      method: 'POST',
      body: JSON.stringify({ phone }),
    }),
  verifyOtp: (slug: string, phone: string, code: string) =>
    publicRequest<{ token: string; profile_complete: boolean }>(
      `/public/venues/${slug}/auth/verify-otp`,
      { method: 'POST', body: JSON.stringify({ phone, code }) },
    ),

  getMe: () => patronRequest<PatronMe>('/patron/me'),
  submitDob: (slug: string, dob: string) =>
    patronRequest<PatronMe>('/patron/me/dob', {
      method: 'POST',
      // The venue is sent even though the patron is global: the age gate is
      // checked against the minimum of the venue they're standing in.
      body: JSON.stringify({ dob, venue_slug: slug }),
    }),
  savePaymentMethod: (paymentMethodToken: string) =>
    patronRequest<PatronMe>('/patron/me/payment-method', {
      method: 'POST',
      body: JSON.stringify({ payment_method_token: paymentMethodToken }),
    }),
  /**
   * `card` names a different card for this order only, unless `setDefault` is
   * also true. Omit it to use whatever is on file — the common case.
   */
  createOrder: (
    slug: string,
    // Selections travel as chosen keys only — never prices. The server
    // re-prices every one of them from the venue's own menu config.
    items: { menu_item_id: string; quantity: number; modifiers?: Record<string, boolean | string> }[],
    tipMode: string,
    tipValue?: number,
    card?: { token: string; setDefault: boolean },
  ) =>
    patronRequest<OrderOut>(`/patron/venues/${slug}/orders`, {
      method: 'POST',
      body: JSON.stringify({
        items,
        tip_mode: tipMode,
        tip_value: tipValue,
        payment_method_token: card?.token,
        set_default_payment_method: card?.setDefault ?? false,
      }),
    }),
  getOrder: (orderId: string) => patronRequest<OrderOut>(`/patron/orders/${orderId}`),
  /** Refuses with 409 and a patron-facing reason if it's too late. */
  cancelOrder: (orderId: string) =>
    patronRequest<OrderOut>(`/patron/orders/${orderId}/cancel`, { method: 'POST' }),
  /**
   * The patron's reply to an 86: drop the affected line(s), or swap them.
   *
   * `tip` is the tip as re-picked on the amend screen. Left out, the backend
   * carries the old one over as a rate; sent, it replaces it — an amend
   * changes the subtotal, so the tip has to be either recomputed or the
   * patron's own explicit call, never a stale number nobody chose.
   */
  amendOrder: (orderId: string, decisions: AmendDecision[], tip?: TipChoice) =>
    patronRequest<OrderOut>(`/patron/orders/${orderId}/amend`, {
      method: 'POST',
      body: JSON.stringify({ decisions, tip_mode: tip?.mode, tip_value: tip?.value }),
    }),
  /** This patron's orders across every venue, newest first. */
  listMyOrders: (scope: 'live' | 'past' | 'all') =>
    patronRequest<OrderSummary[]>(`/patron/orders?scope=${scope}`),

  listStaff: (slug: string) => publicRequest<StaffOut[]>(`/admin/venues/${slug}/staff`),
  tabletLogin: (slug: string, staffId: string, pin: string) =>
    publicRequest<{ token: string; staff_name: string }>(`/admin/venues/${slug}/tablet/login`, {
      method: 'POST',
      body: JSON.stringify({ staff_id: staffId, pin }),
    }),
  listOrders: (slug: string) => staffRequest<AdminOrderOut[]>(`/admin/venues/${slug}/orders`),
  bindOrder: (slug: string, orderId: string, presentedToken: string) =>
    staffRequest<{ binding_id: string; token_label: string }>(`/admin/venues/${slug}/bind`, {
      method: 'POST',
      body: JSON.stringify({ order_id: orderId, presented_token: presentedToken }),
    }),
  releaseBinding: (slug: string, bindingId: string) =>
    staffRequest<{ status: string }>(`/admin/venues/${slug}/bindings/${bindingId}/release`, {
      method: 'POST',
    }),
  voidOrder: (slug: string, orderId: string, reason: string) =>
    staffRequest<{ status: string }>(`/admin/venues/${slug}/orders/${orderId}/void`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  markOrderCollected: (slug: string, orderId: string) =>
    staffRequest<{ status: string }>(`/admin/venues/${slug}/orders/${orderId}/mark-collected`, {
      method: 'POST',
    }),

  /** The 86/un-86 picker's read surface — every item and its modifiers, active or not. */
  getCatalog: (slug: string) => staffRequest<AdminMenuItemOut[]>(`/admin/venues/${slug}/catalog`),
  eightySixMenuItem: (slug: string, menuItemId: string, reason: string, scope: EightySixScope, orderId?: string) =>
    staffRequest<AdminOrderOut[]>(`/admin/venues/${slug}/menu-items/${menuItemId}/eighty-six`, {
      method: 'POST',
      body: JSON.stringify({ reason, scope, order_id: orderId }),
    }),
  unEightySixMenuItem: (slug: string, menuItemId: string) =>
    staffRequest<AdminMenuItemOut>(`/admin/venues/${slug}/menu-items/${menuItemId}/un-eighty-six`, {
      method: 'POST',
    }),
  eightySixModifierGroup: (slug: string, groupId: string, reason: string, scope: EightySixScope, orderId?: string) =>
    staffRequest<AdminOrderOut[]>(`/admin/venues/${slug}/modifier-groups/${groupId}/eighty-six`, {
      method: 'POST',
      body: JSON.stringify({ reason, scope, order_id: orderId }),
    }),
  unEightySixModifierGroup: (slug: string, groupId: string) =>
    staffRequest<AdminModifierGroupOut>(`/admin/venues/${slug}/modifier-groups/${groupId}/un-eighty-six`, {
      method: 'POST',
    }),
  eightySixModifierOption: (slug: string, optionId: string, reason: string, scope: EightySixScope, orderId?: string) =>
    staffRequest<AdminOrderOut[]>(`/admin/venues/${slug}/modifier-options/${optionId}/eighty-six`, {
      method: 'POST',
      body: JSON.stringify({ reason, scope, order_id: orderId }),
    }),
  unEightySixModifierOption: (slug: string, optionId: string) =>
    staffRequest<AdminModifierOptionOut>(`/admin/venues/${slug}/modifier-options/${optionId}/un-eighty-six`, {
      method: 'POST',
    }),

  // ---- platform console (/platform) ------------------------------------
  //
  // Reachable only by typing the URL: nothing in the app links here, by
  // request. That is convenience, not the gate — the PIN is the gate, and
  // the backend rate-limits it.
  platformLogin: (pin: string) =>
    publicRequest<{ token: string }>('/platform/login', {
      method: 'POST',
      body: JSON.stringify({ pin }),
    }),
  listPlatformVenues: () => platformRequest<PlatformVenue[]>('/platform/venues'),
  listPlatformCards: (slug: string) =>
    platformRequest<PlatformCard[]>(`/platform/venues/${slug}/cards`),
  listPlatformStations: (slug: string) =>
    platformRequest<PlatformStation[]>(`/platform/venues/${slug}/stations`),
  /** The curated pool, annotated with what this venue has already spent. */
  listTokenLabels: (slug: string) =>
    platformRequest<TokenLabelOption[]>(`/platform/venues/${slug}/token-labels`),
  createCard: (
    slug: string,
    body: { tag_id: string; token_label: string; short_code?: string; station_id?: string | null },
  ) =>
    platformRequest<PlatformCard>(`/platform/venues/${slug}/cards`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateCard: (slug: string, cardId: string, patch: PlatformCardPatch) =>
    platformRequest<PlatformCard>(`/platform/venues/${slug}/cards/${cardId}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
}
