import { VENUE_SLUG } from './venue'
import type {
  AdminOrderOut,
  MenuItem,
  OrderOut,
  PatronMe,
  StaffOut,
  VenuePublic,
} from './types'

const BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000'

export const PATRON_TOKEN_KEY = 'coaster-patron-token'
export const STAFF_TOKEN_KEY = 'coaster-staff-token'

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

// One surface for every backend call the frontend makes — see docs/API.md
// for the full route list this is a (partial, wired-so-far) client for.
export const api = {
  getVenue: () => publicRequest<VenuePublic>(`/public/venues/${VENUE_SLUG}`),
  getMenu: () => publicRequest<MenuItem[]>(`/public/venues/${VENUE_SLUG}/menu`),

  requestOtp: (phone: string) =>
    publicRequest<{ dev_code: string | null }>(`/public/venues/${VENUE_SLUG}/auth/request-otp`, {
      method: 'POST',
      body: JSON.stringify({ phone }),
    }),
  verifyOtp: (phone: string, code: string) =>
    publicRequest<{ token: string; profile_complete: boolean }>(
      `/public/venues/${VENUE_SLUG}/auth/verify-otp`,
      { method: 'POST', body: JSON.stringify({ phone, code }) },
    ),

  getMe: () => patronRequest<PatronMe>('/patron/me'),
  submitDob: (dob: string) =>
    patronRequest<PatronMe>('/patron/me/dob', {
      method: 'POST',
      body: JSON.stringify({ dob, venue_slug: VENUE_SLUG }),
    }),
  savePaymentMethod: (paymentMethodToken: string) =>
    patronRequest<PatronMe>('/patron/me/payment-method', {
      method: 'POST',
      body: JSON.stringify({ payment_method_token: paymentMethodToken }),
    }),
  createOrder: (items: { menu_item_id: string; quantity: number }[], tipMode: string, tipValue?: number) =>
    patronRequest<OrderOut>(`/patron/venues/${VENUE_SLUG}/orders`, {
      method: 'POST',
      body: JSON.stringify({ items, tip_mode: tipMode, tip_value: tipValue }),
    }),
  getOrder: (orderId: string) => patronRequest<OrderOut>(`/patron/orders/${orderId}`),

  listStaff: () => publicRequest<StaffOut[]>(`/admin/venues/${VENUE_SLUG}/staff`),
  tabletLogin: (staffId: string, pin: string) =>
    publicRequest<{ token: string; staff_name: string }>(`/admin/venues/${VENUE_SLUG}/tablet/login`, {
      method: 'POST',
      body: JSON.stringify({ staff_id: staffId, pin }),
    }),
  listOrders: () => staffRequest<AdminOrderOut[]>(`/admin/venues/${VENUE_SLUG}/orders`),
  bindOrder: (orderId: string, presentedToken: string) =>
    staffRequest<{ binding_id: string; token_label: string }>(`/admin/venues/${VENUE_SLUG}/bind`, {
      method: 'POST',
      body: JSON.stringify({ order_id: orderId, presented_token: presentedToken }),
    }),
  releaseBinding: (bindingId: string) =>
    staffRequest<{ status: string }>(`/admin/venues/${VENUE_SLUG}/bindings/${bindingId}/release`, {
      method: 'POST',
    }),
  voidOrder: (orderId: string, reason: string) =>
    staffRequest<{ status: string }>(`/admin/venues/${VENUE_SLUG}/orders/${orderId}/void`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
}
