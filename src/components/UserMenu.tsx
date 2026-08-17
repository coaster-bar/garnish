import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, PATRON_TOKEN_KEY } from '../lib/api-client'
import { formatPhone } from '../lib/format'
import { venuePath } from '../lib/venue'
import type { PatronMe } from '../lib/types'

// The patron's account, in the one place every screen already has: the header.
//
// Signing out used to live in a row above the menu, which meant it only
// existed on the menu screen and took space from the drinks on the one screen
// that needs it least. An icon in the corner is where people look for their
// account, and it gives payment settings — and whatever comes after — somewhere
// to live that isn't the checkout form.

export function UserMenu({ slug }: { slug: string }) {
  const navigate = useNavigate()
  const [patron, setPatron] = useState<PatronMe | null>(null)
  const [open, setOpen] = useState(false)
  // How many orders are still going. Shown as a badge, because an order
  // waiting at the rail is the one thing worth interrupting someone for.
  const [liveCount, setLiveCount] = useState(0)
  const wrapper = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!localStorage.getItem(PATRON_TOKEN_KEY)) {
      setPatron(null)
      return
    }
    let cancelled = false
    api
      .getMe()
      .then((me) => !cancelled && setPatron(me))
      .catch(() => !cancelled && setPatron(null))
    api
      .listMyOrders('live')
      .then((rows) => !cancelled && setLiveCount(rows.length))
      .catch(() => !cancelled && setLiveCount(0))
    return () => {
      cancelled = true
    }
  }, [slug])

  // Dismiss the way every menu dismisses: click away, or press Escape. Without
  // both, a menu opened by accident on a phone is a trap.
  useEffect(() => {
    if (!open) return
    function onPointerDown(event: MouseEvent | TouchEvent) {
      if (!wrapper.current?.contains(event.target as Node)) setOpen(false)
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('touchstart', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('touchstart', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  function signOut() {
    localStorage.removeItem(PATRON_TOKEN_KEY)
    setPatron(null)
    setOpen(false)
    // Stay in the bar. They're still standing in it; checkout will ask for a
    // phone number again when it needs one.
    navigate(venuePath(slug, '/order'), { replace: true })
  }

  return (
    <div className="user-menu" ref={wrapper}>
      <button
        className={`user-button ${patron ? 'user-button-known' : ''}`}
        onClick={() => setOpen((v) => !v)}
        aria-label={patron ? 'Account' : 'Sign in'}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <circle cx="12" cy="8" r="3.6" fill="none" stroke="currentColor" strokeWidth="1.7" />
          <path
            d="M4.8 20c0-3.6 3.2-5.6 7.2-5.6s7.2 2 7.2 5.6"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
        </svg>
      </button>

      {open && (
        <div className="user-dropdown" role="menu">
          {patron ? (
            <>
              <div className="user-dropdown-head">
                <span className="user-dropdown-label">Signed in as</span>
                <span className="user-dropdown-phone">{formatPhone(patron.phone)}</span>
              </div>
              <Link
                to={venuePath(slug, '/account/orders')}
                role="menuitem"
                className="user-dropdown-item"
                onClick={() => setOpen(false)}
              >
                Your orders
                {liveCount > 0 && <span className="user-dropdown-badge">{liveCount}</span>}
              </Link>
              <Link
                to={venuePath(slug, '/account/payment')}
                role="menuitem"
                className="user-dropdown-item"
                onClick={() => setOpen(false)}
              >
                Payment method
                {/* Whether a card is on file is the one thing worth surfacing
                    without a tap — it's what stands between them and a drink. */}
                <span className="user-dropdown-note">
                  {patron.card_last4
                    ? `•••• ${patron.card_last4}`
                    : patron.has_payment_method
                      ? 'On file'
                      : 'None yet'}
                </span>
              </Link>
              <button role="menuitem" className="user-dropdown-item" onClick={signOut}>
                Sign out
              </button>
            </>
          ) : (
            <>
              <div className="user-dropdown-head">
                <span className="user-dropdown-label">Not signed in</span>
              </div>
              {/* No pressure to sign in first — browsing is open, and checkout
                  collects everything. This is only here for someone who wants
                  to get it out of the way. */}
              <Link
                to={venuePath(slug, '/auth')}
                role="menuitem"
                className="user-dropdown-item"
                onClick={() => setOpen(false)}
              >
                Sign in
              </Link>
            </>
          )}
        </div>
      )}
    </div>
  )
}
