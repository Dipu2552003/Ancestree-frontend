// Links into the 3D family-graph view (the `3d/` Vite app, on its own origin).
// Default matches the 3D app's dev port and the backend's local CORS allowlist.
const BASE = (process.env.NEXT_PUBLIC_FAMILYGRAPH_URL ?? 'http://localhost:5173').replace(/\/+$/, '')

/** Your own tree. localStorage can't be shared across origins, so the session
 *  is handed over in the URL hash — the 3D app persists it and strips it. */
export function familyGraphUrl(token?: string | null): string {
  return token ? `${BASE}/#token=${encodeURIComponent(token)}` : BASE
}

/** A PUBLIC tree seen from one of its people — read-only, no sign-in needed. */
export function publicFamilyGraphUrl(personId: string): string {
  return `${BASE}/?public=${encodeURIComponent(personId)}`
}

/** A whole PUBLIC tree by family (opens at its root) — read-only, no sign-in. */
export function publicTreeGraphUrl(familyId: string): string {
  return `${BASE}/?family=${encodeURIComponent(familyId)}`
}
