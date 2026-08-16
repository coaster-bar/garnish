import { Routes, Route, Navigate } from 'react-router-dom'
import { Landing } from './routes/patron/Landing'
import { Phone } from './routes/patron/auth/Phone'
import { Verify } from './routes/patron/auth/Verify'
import { Menu } from './routes/patron/Menu'
import { Cart } from './routes/patron/Cart'
import { Checkout } from './routes/patron/Checkout'
import { OrderStatus } from './routes/patron/OrderStatus'
import { AdminLogin } from './routes/admin/Login'
import { AdminQueue } from './routes/admin/Queue'
import { RequirePatron } from './components/RequirePatron'

export function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/auth" element={<Phone />} />
      <Route path="/auth/verify" element={<Verify />} />
      {/* Menu and cart are deliberately open. A patron commits to a drink
          before being asked for anything — spec §12.9's adoption floor is lost
          at the moment a stranger in a loud room is asked for a phone number
          and a card before they have chosen anything. */}
      <Route path="/order" element={<Menu />} />
      <Route path="/order/cart" element={<Cart />} />
      <Route path="/order/checkout" element={<Checkout />} />
      <Route
        path="/order/status/:orderId"
        element={
          <RequirePatron>
            <OrderStatus />
          </RequirePatron>
        }
      />
      <Route path="/admin" element={<AdminLogin />} />
      <Route path="/admin/queue" element={<AdminQueue />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
