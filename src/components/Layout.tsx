import type { PropsWithChildren, ReactNode } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { UserMenu } from './UserMenu'
import { adminPath, venuePath } from '../lib/venue'

/**
 * Where the wordmark leads.
 *
 * Inside a bar it goes to that bar's menu, not the index — someone three
 * screens deep in an order wants back to the drinks, and sending them to a
 * list of every venue is a dead end that costs them the cart they were
 * building. The index is only home when you aren't anywhere yet.
 *
 * On the tablet it goes to the staff side, for the same reason inverted: a
 * bartender tapping the wordmark must never land in the patron ordering flow.
 */
function homeFor(pathname: string, slug: string | undefined): string {
  // The console's own home is its venue list, never the patron index — an
  // operator tapping the wordmark mid-provisioning wants the other bar, not
  // to be dropped into the ordering flow.
  if (pathname.startsWith('/platform')) return '/platform/venues'
  if (pathname.startsWith('/admin')) return slug ? adminPath(slug, '/queue') : '/admin'
  if (slug) return venuePath(slug, '/order')
  return '/'
}

export function Layout({
  children,
  title,
  headerActions,
}: PropsWithChildren<{ title?: string; headerActions?: ReactNode }>) {
  const { pathname } = useLocation()
  const { slug } = useParams<{ slug: string }>()
  // Patron screens only. A bartender's tablet is a shared device with a staff
  // PIN session — a patron account menu there would be someone else's account.
  const isPlatform = pathname.startsWith('/platform')
  const showAccount = !!slug && !pathname.startsWith('/admin') && !isPlatform
  // Only on the index. Staff arrive at the root like anyone else, so the way
  // through to the tablet belongs in the header where it's visible without
  // scrolling past every bar in the list — and nowhere else, since inside a
  // venue that corner is the patron's own account.
  const showStaffLink = pathname === '/'
  // The tablet is the one screen not meant to read as a phone: it's mounted
  // or held at arm's length behind a bar, so it gets the wide shell and the
  // queue can use real screen width instead of a 480px patron column.
  // The console gets the wide shell for the same reason the tablet does: a
  // deck listing and a 37-tile emoji grid are not a 480px phone column.
  const isAdmin = pathname.startsWith('/admin') || isPlatform

  return (
    <div className={isAdmin ? 'app-shell app-shell-wide' : 'app-shell'}>
      <header className="app-header">
        <Link to={homeFor(pathname, slug)} className="wordmark">
          coaster
        </Link>
        {title && <span className="header-title">{title}</span>}
        {showAccount && <UserMenu slug={slug} />}
        {showStaffLink && (
          <Link to="/admin" className="header-link">
            Staff
          </Link>
        )}
        {headerActions && <div className="header-actions">{headerActions}</div>}
      </header>
      <main className="app-main">{children}</main>
    </div>
  )
}
