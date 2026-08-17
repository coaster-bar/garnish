import type { PropsWithChildren } from 'react'
import { Link } from 'react-router-dom'

export function Layout({ children, title }: PropsWithChildren<{ title?: string }>) {
  return (
    <div className="app-shell">
      <header className="app-header">
        {/* The wordmark is the way back to the index from anywhere — the
            convention every site has trained people to expect, and the only
            escape hatch on screens that otherwise have no back link. */}
        <Link to="/" className="wordmark">
          coaster
        </Link>
        {title && <span className="header-title">{title}</span>}
      </header>
      <main className="app-main">{children}</main>
    </div>
  )
}
