import { Routes, Route, Navigate } from 'react-router-dom'
import { VenueIndex } from './routes/Index'
import { Phone } from './routes/patron/auth/Phone'
import { Verify } from './routes/patron/auth/Verify'
import { Menu } from './routes/patron/Menu'
import { Cart } from './routes/patron/Cart'
import { Checkout } from './routes/patron/Checkout'
import { OrderStatus } from './routes/patron/OrderStatus'
import { AccountOrders } from './routes/patron/account/Orders'
import { AccountPayment } from './routes/patron/account/Payment'
import { AdminVenuePicker } from './routes/admin/VenuePicker'
import { AdminLogin } from './routes/admin/Login'
import { AdminQueue } from './routes/admin/Queue'
import { PlatformLogin } from './routes/platform/Login'
import { PlatformVenuePicker } from './routes/platform/VenuePicker'
import { PlatformCards } from './routes/platform/Cards'
import { RequirePatron } from './components/RequirePatron'
import { useVenueSlug, venuePath } from './lib/venue'
import { PrivacyPage, SmsTermsPage, TermsPage } from './routes/legal/LegalPage'

function VenueRedirect() {
  return <Navigate to={venuePath(useVenueSlug(), '/order')} replace />
}

// Two roots, and the venue lives in the path under both.
//
//   /            find a bar
//   /v/{slug}/…  everything a patron does, at one venue
//   /admin       pick a venue
//   /admin/{slug}/…  that venue's tablet
//   /platform    the operator console — card decks
//
// The slug in the URL is what makes a QR code work: a coaster prints
// /v/the-alley and the patron lands inside that venue with no index in
// between. It also means a screen can never be ambiguous about which bar it
// is showing, which the old single hardcoded venue quietly was.
export function App() {
  return (
    <Routes>
      <Route path="/" element={<VenueIndex />} />
      <Route path="/terms" element={<TermsPage />} />
      <Route path="/privacy" element={<PrivacyPage />} />
      <Route path="/sms" element={<SmsTermsPage />} />

      {/* No landing page. Scanning a coaster or tapping a bar in the index
          means one thing — show me the drinks — and a screen whose only
          content is a "View menu" button is a tap charged for nothing. */}
      <Route path="/v/:slug" element={<VenueRedirect />} />
      <Route path="/v/:slug/auth" element={<Phone />} />
      <Route path="/v/:slug/auth/verify" element={<Verify />} />
      {/* Menu and cart are deliberately open. A patron commits to a drink
          before being asked for anything — spec §12.9's adoption floor is lost
          at the moment a stranger in a loud room is asked for a phone number
          and a card before they have chosen anything. */}
      <Route path="/v/:slug/order" element={<Menu />} />
      <Route path="/v/:slug/order/cart" element={<Cart />} />
      <Route path="/v/:slug/order/checkout" element={<Checkout />} />
      {/* Account settings need a real session — unlike the menu, there is
          nothing here to show a stranger. */}
      <Route
        path="/v/:slug/account/orders"
        element={
          <RequirePatron>
            <AccountOrders />
          </RequirePatron>
        }
      />
      <Route
        path="/v/:slug/account/payment"
        element={
          <RequirePatron>
            <AccountPayment />
          </RequirePatron>
        }
      />
      <Route
        path="/v/:slug/order/status/:orderId"
        element={
          <RequirePatron>
            <OrderStatus />
          </RequirePatron>
        }
      />

      <Route path="/admin" element={<AdminVenuePicker />} />
      <Route path="/admin/:slug" element={<AdminLogin />} />
      <Route path="/admin/:slug/queue" element={<AdminQueue />} />

      {/* The platform console (docs/VENUE-OPS.md's platform tier).
          
          Nothing in the app links here and nothing should: no header entry,
          no link from the index, none from /admin. It is reached by typing
          the URL. That is a convenience, not a control — the gate is
          PLATFORM_ADMIN_PIN, and with that unset every route below 404s at
          the API and the screens bounce straight back to the login.
          
          It also sits deliberately outside /admin: that prefix is a venue's
          own staff, scoped to one bar by a StaffUser row, whereas this tier
          reaches every venue's deck and answers to no venue at all. */}
      <Route path="/platform" element={<PlatformLogin />} />
      <Route path="/platform/venues" element={<PlatformVenuePicker />} />
      <Route path="/platform/:slug/cards" element={<PlatformCards />} />

      {/* Anything else — including the pre-index /order and /auth links that
          may be sitting in someone's history — goes to the index, which is
          the one screen that can always orient a patron. */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
