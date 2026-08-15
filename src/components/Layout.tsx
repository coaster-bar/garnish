import type { PropsWithChildren } from 'react'

export function Layout({ children, title }: PropsWithChildren<{ title?: string }>) {
  return (
    <div className="app-shell">
      <header className="app-header">
        <span className="wordmark">coaster</span>
        {title && <span className="header-title">{title}</span>}
      </header>
      <main className="app-main">{children}</main>
    </div>
  )
}
