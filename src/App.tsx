import { Routes, Route, Navigate } from 'react-router-dom'
import { Landing } from './routes/patron/Landing'
import { Phone } from './routes/patron/auth/Phone'
import { Verify } from './routes/patron/auth/Verify'
import { Dob } from './routes/patron/auth/Dob'
import { Payment } from './routes/patron/auth/Payment'
import { Menu } from './routes/patron/Menu'
import { Cart } from './routes/patron/Cart'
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
      <Route path="/auth/dob" element={<Dob />} />
      <Route path="/auth/payment" element={<Payment />} />
      <Route
        path="/order"
        element={
          <RequirePatron>
            <Menu />
          </RequirePatron>
        }
      />
      <Route
        path="/order/cart"
        element={
          <RequirePatron>
            <Cart />
          </RequirePatron>
        }
      />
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
