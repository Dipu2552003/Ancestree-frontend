const BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000'

// ── token helpers ─────────────────────────────────────────────────
export function setToken(t: string) {
  if (typeof window !== 'undefined') localStorage.setItem('at', t)
}

export function getToken(): string | null {
  if (typeof window === 'undefined') return null
  return localStorage.getItem('at')
}

export function clearToken() {
  if (typeof window !== 'undefined') localStorage.removeItem('at')
}

/** Where someone without a valid session belongs. A link to a public tree never
 *  asks for a login: /graph?family=<id> opens its read-only page instead, and the
 *  public pages stay put (null). */
export function signedOutUrl(): string | null {
  const { pathname, search } = window.location
  if (/^\/[tp]\//.test(pathname)) return null
  const params = new URLSearchParams(search)
  const family = params.get('family')
  if (pathname !== '/graph' || !family) return '/login'
  // Suggesting and reviewing changes do need an account; come back here after.
  if (params.get('suggest') || params.get('review')) return `/login?next=${encodeURIComponent(pathname + search)}`
  return `/t/${encodeURIComponent(family)}`
}

// ── Acting family (cross-cluster admin writes) ────────────────────
// The family whose tree is currently in view. Sent as X-Act-Family on every
// request; the backend ignores it unless the requester is a community owner/admin
// of that family's community, in which case person/relationship writes scope to
// it — letting an admin edit / add relations on another cluster's nodes. Set to
// the graph's meta.familyId after each load; harmless when it equals own family.
let actFamily: string | null = null
export function setActFamily(id: string | null) { actFamily = id }

// ── Cold-start handling ───────────────────────────────────────────
// The backend (Render) spins down after inactivity, so the FIRST request after
// idle triggers a cold start that can take ~30-60s to respond. We give
// cold-start-prone GET requests a generous timeout: long enough that a slow
// wake-up still completes, but bounded so a genuinely dead server surfaces a
// retry prompt instead of hanging the UI forever.
export const COLD_START_TIMEOUT_MS = 75_000

/** Thrown when a request is aborted by its timeout (see `req`'s `timeoutMs`). */
export class RequestTimeoutError extends Error {
  constructor(message = 'The server took too long to respond.') {
    super(message)
    this.name = 'RequestTimeoutError'
  }
}

/** True for errors that mean the backend was unreachable / still waking up
 *  (timeout or network failure) rather than a real server response such as a
 *  404. Lets callers offer a "Try again" instead of a terminal error. */
export function isColdStartError(err: unknown): boolean {
  // fetch() rejects with a TypeError on network failure (server down/refused).
  return err instanceof RequestTimeoutError || err instanceof TypeError
}

// ── core fetch wrapper ────────────────────────────────────────────
export async function req<T>(
  path: string,
  init: RequestInit = {},
  opts: { timeoutMs?: number } = {},
): Promise<T> {
  const t = getToken()
  const controller = new AbortController()
  const timer = opts.timeoutMs
    ? setTimeout(() => controller.abort(), opts.timeoutMs)
    : null

  let res: Response
  try {
    res = await fetch(`${BASE}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(t ? { Authorization: `Bearer ${t}` } : {}),
        ...(actFamily ? { 'X-Act-Family': actFamily } : {}),
        ...(init.headers as Record<string, string> ?? {}),
      },
    })
  } catch (err) {
    // An abort from our timeout reads as "server didn't wake in time".
    if (controller.signal.aborted) throw new RequestTimeoutError()
    throw err
  } finally {
    if (timer) clearTimeout(timer)
  }

  // A 401 on a request we authenticated (token was sent) means the token is
  // stale/expired — drop it and leave (see signedOutUrl) instead of looping failed
  // fetches. A 401 with no token is a normal auth failure (e.g. bad login),
  // so let it fall through to the thrown error below.
  if (res.status === 401 && t) {
    clearToken()
    if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
      const url = signedOutUrl()
      if (url) window.location.assign(url)
    }
    throw new Error('Session expired')
  }

  const body = await res.json().catch(() => ({ error: res.statusText }))
  if (!res.ok) throw new Error(body.error ?? res.statusText)
  return body as T
}

// ── Graph depth defaults ──────────────────────────────────────────
// Initial generations loaded above/below the perspective person. The "Load
// more" chip on the canvas bumps the relevant depth by DEPTH_LOAD_STEP and
// re-fetches. The backend clamps to what actually exists and reports back
// `hasMoreAncestors` / `hasMoreDescendants` so the chip hides at the root.
export const ANCESTOR_DEPTH_DEFAULT   = 10
export const DESCENDANT_DEPTH_DEFAULT = 10
export const DEPTH_LOAD_STEP          = 5
