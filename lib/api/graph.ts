import { req, ANCESTOR_DEPTH_DEFAULT, DESCENDANT_DEPTH_DEFAULT, COLD_START_TIMEOUT_MS } from './client'

export const graph = {
  fetch: (
    perspectiveId?: string,
    ancestorDepth:   number = ANCESTOR_DEPTH_DEFAULT,
    descendantDepth: number = DESCENDANT_DEPTH_DEFAULT,
    /** Open a whole tree (a public project, or one you're a member of) at its root. */
    familyId?: string,
  ) => {
    const qs = new URLSearchParams()
    if (perspectiveId) qs.set('perspective', perspectiveId)
    if (familyId) qs.set('family', familyId)
    qs.set('ancestorDepth',   String(ancestorDepth))
    qs.set('descendantDepth', String(descendantDepth))
    return req<{
      nodes: import('@xyflow/react').Node[]
      edges: import('@xyflow/react').Edge[]
      meta: {
        totalNodes:               number
        /** The family this graph belongs to — echoed back as X-Act-Family on writes. */
        familyId:                 string
        /** 'project' = a public contributed tree (no "you"). */
        familyKind?:              import('./projects').FamilyKind
        /** You're the owner/maintainer/contributor of this project tree. */
        canContribute?:           boolean
        perspectivePersonId?:     string
        effectiveAncestorDepth:   number
        effectiveDescendantDepth: number
        hasMoreAncestors:         boolean
        hasMoreDescendants:       boolean
        /** Persisted lineage head for the current perspective (null pre-backfill). */
        familyHeadId?:            string | null
        familyHeadName?:          string | null
        /** Distinct patrilines in this cluster. */
        lineageCount?:            number
      }
      // Tree load is the most common cold-start entry point — bound the wait so
      // a dead server surfaces a retry prompt instead of spinning forever.
    }>(`/api/graph?${qs.toString()}`, {}, { timeoutMs: COLD_START_TIMEOUT_MS })
  },

  // Public, unauthenticated — a whole PUBLIC tree by family, opened at its root.
  fetchPublicByFamily: (familyId: string) =>
    fetchPublicGraph(`family=${encodeURIComponent(familyId)}`),

  // Public, unauthenticated — read-only graph for the landing-page viewer.
  // Only works for persons in a PUBLIC, non-community family (else 404).
  fetchPublic: (perspectiveId: string) =>
    fetchPublicGraph(`perspective=${encodeURIComponent(perspectiveId)}`),
}

function fetchPublicGraph(query: string) {
  return req<{
    nodes: import('@xyflow/react').Node[]
    edges: import('@xyflow/react').Edge[]
    meta: {
      totalNodes:               number
      familyId?:                string
      familyKind?:              import('./projects').FamilyKind
      perspectivePersonId?:     string
      effectiveAncestorDepth:   number
      effectiveDescendantDepth: number
      hasMoreAncestors:         boolean
      hasMoreDescendants:       boolean
      /** Persisted lineage head for the current perspective (null pre-backfill). */
      familyHeadId?:            string | null
      familyHeadName?:          string | null
      /** Distinct patrilines in this cluster. */
      lineageCount?:            number
    }
  }>(`/api/graph/public?${query}`, {}, { timeoutMs: COLD_START_TIMEOUT_MS })
}
