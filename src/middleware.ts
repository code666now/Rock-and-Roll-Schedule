import { NextRequest, NextResponse } from 'next/server'

const VENUE_COOKIE = 'rrs_session'
const VENUE_REFRESH_COOKIE = 'rrs_refresh'
const STAFF_COOKIE = 'rrs_staff_session'
const STAFF_REFRESH_COOKIE = 'rrs_staff_refresh'
const PUBLIC_EXACT = ['/', '/login', '/signup', '/api/demo-leads']
const PUBLIC_PREFIXES = ['/book-demo', '/api/signup', '/api/stripe/webhook', '/api/auth', '/api/staff-auth', '/api/staff-invite', '/api/claim-shift', '/api/shift-requests', '/api/coverage-requests', '/api/shift-offers/respond', '/api/health', '/api/reminders', '/staff/accept', '/staff/magic', '/manager/magic', '/coverage/volunteer', '/coverage/decline', '/calendar/add', '/brief', '/venue-brief']
const STAFF_ONLY = ['/my-shifts', '/api/my-shifts']
const PUBLIC_FILE = /\.(?:avif|css|gif|ico|jpg|jpeg|js|json|map|png|svg|txt|webp|woff|woff2)$/i

function isPublicPath(path: string) {
  return (
    PUBLIC_EXACT.includes(path) ||
    PUBLIC_PREFIXES.some(p => path === p || path.startsWith(p + '/')) ||
    PUBLIC_FILE.test(path) ||
    path.endsWith('/login') ||
    path.startsWith('/_next') ||
    path.startsWith('/favicon')
  )
}

function hasCookie(req: NextRequest, name: string) {
  return Boolean(req.cookies.get(name)?.value)
}

function hasAnyCookie(req: NextRequest, names: string[]) {
  return names.some(name => hasCookie(req, name))
}

export function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname

  if (isPublicPath(path)) return NextResponse.next()

  if (STAFF_ONLY.some(p => path === p || path.startsWith(p + '/'))) {
    if (!hasAnyCookie(req, [STAFF_COOKIE, STAFF_REFRESH_COOKIE])) return NextResponse.redirect(new URL('/login', req.url))
    return NextResponse.next()
  }

  if (!hasAnyCookie(req, [VENUE_COOKIE, VENUE_REFRESH_COOKIE])) {
    const loginUrl = new URL('/login', req.url)
    if (path === '/admin' || path.startsWith('/admin/')) loginUrl.searchParams.set('admin', '1')
    return NextResponse.redirect(loginUrl)
  }
  return NextResponse.next()
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
}
