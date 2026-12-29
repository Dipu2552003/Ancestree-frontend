'use client'

import { useState, useCallback, useEffect, useMemo, useRef } from 'react'
import { useRouter } from '@/hooks/useAppRouter'
import {
  useNodesState, useEdgesState,
  type Node, type Edge, type NodeChange, type EdgeChange,
} from '@xyflow/react'
import type { Dispatch, SetStateAction } from 'react'
import type { PersonData } from '@/types'
import { api, getToken, setToken, setActFamily } from '@/lib/api'
import { signedOutUrl } from '@/lib/api/client'
import { layoutEngine } from '@/lib/layouts/layoutEngine'
import { filterGraphBySide, type WomanView } from '@/lib/layouts/familySideFilter'
import { computeNodeRoles, computeDefaultCollapsedUnits } from '@/lib/layouts/computeNodeRoles'
import { bfsDelays, buildDisplayEdges, buildCollapseMap, remapEdgesForCollapse } from '@/lib/graph/edgeUtils'
import { buildProjectDisplayEdges } from '@/lib/graph/projectEdges'
import { computeFamilyName } from '@/lib/graph/computeFamilyName'
import { injectGhostsForIntraFamilyMarriages } from '@/lib/graph/ghostNodes'
import { injectUnknownParents } from '@/lib/graph/unknownParents'
import { useGraphStore } from '@/store/graphStore'
import { LOAD_MORE_NODE_WIDTH, LOAD_MORE_NODE_HEIGHT } from '@/components/graph/LoadMoreNode'

interface GraphDataReturn {
  nodes: Node[]
  edges: Edge[]
  rawNodes: Node[]
  rawEdges: Edge[]
  setNodes: Dispatch<SetStateAction<Node[]>>
  setEdges: Dispatch<SetStateAction<Edge[]>>
  onNodesChange: (changes: NodeChange[]) => void
  onEdgesChange: (changes: EdgeChange[]) => void
  visibleNodes: Node[]
  displayEdges: Edge[]
  graphLoading: boolean
  graphError: boolean
  graphFailCount: number
  fetchGraph: () => Promise<void>
  resetAndFetch: () => Promise<void>
  isMarriedWoman: boolean
  womanView: WomanView
  onWomanViewChange: (v: WomanView) => void
  familyName: string
  sideMemberCount: number
  updateRawNode: (id: string, data: Partial<PersonData>) => void
  /** Which tree is in view and whether the viewer may contribute (project trees). */
  graphMeta: GraphMeta | null
}

export interface GraphMeta {
  familyId: string
  familyKind: 'personal' | 'project'
  canContribute: boolean
}

// familyId opens a whole tree at its root — a public project tree from the
// "My trees" switcher. Otherwise the viewer's own tree (or a ?perspective=).
export function useGraphData(perspectivePersonId?: string, familyId?: string): GraphDataReturn {
  const router = useRouter()
  const collapseInitialised = useRef(false)
  // Monotonic id for the in-flight fetch. Switching perspective (e.g. tapping
  // "My Tree" while a searched person's tree is still loading) starts a newer
  // fetch; the older one must NOT paint its now-stale nodes when it resolves,
  // or you'd land back on the wrong tree. Each fetch checks it's still the latest
  // before committing its result.
  const fetchIdRef = useRef(0)

  // Raw backend data — no layout applied
  const [rawNodes, setRawNodes] = useState<Node[]>([])
  const [rawEdges, setRawEdges] = useState<Edge[]>([])

  // React Flow internal state (selection, etc.) — synced to visibleNodes
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([])
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([])

  // Persisted lineage-head name for the current perspective (from graph meta).
  // Null until the backfill runs → falls back to computeFamilyName below.
  const [serverFamilyName, setServerFamilyName] = useState<string | null>(null)
  const [graphMeta, setGraphMeta] = useState<GraphMeta | null>(null)

  const [graphLoading, setGraphLoading] = useState(true)
  // Cold-start failure surfacing: `graphError` flips the canvas to a retry
  // screen; `graphFailCount` counts consecutive failures so the screen can
  // escalate from "Try again" to "reach out to admin" on the second miss.
  const [graphError, setGraphError] = useState(false)
  const [graphFailCount, setGraphFailCount] = useState(0)
  const [womanView, setWomanView] = useState<WomanView>('sasural')

  const {
    collapsedUnitIds, initCollapseState,
    ancestorDepth, descendantDepth,
    hasMoreAncestors, hasMoreDescendants,
    setDepthFlags,
  } = useGraphStore()

  // ── Fetch raw data from backend ───────────────────────────────────────────
  const fetchGraph = useCallback(async () => {
    const myFetchId = ++fetchIdRef.current
    setGraphError(false)
    setGraphLoading(true)
    try {
      const data = await api.graph.fetch(perspectivePersonId, ancestorDepth, descendantDepth, familyId)
      // A newer fetch (perspective switch) started while we were awaiting —
      // drop this stale response so it can't overwrite the current tree.
      if (myFetchId !== fetchIdRef.current) return
      // Tag subsequent writes with the family in view. The backend applies it
      // only if we're a community owner/admin of that family's community, so
      // it's what enables cross-cluster edit / add-relation and is inert on our
      // own tree.
      setActFamily(data.meta.familyId ?? null)
      setDepthFlags({
        hasMoreAncestors:   data.meta.hasMoreAncestors,
        hasMoreDescendants: data.meta.hasMoreDescendants,
      })
      setServerFamilyName(data.meta.familyHeadName ?? null)
      setGraphMeta({
        familyId:      data.meta.familyId,
        familyKind:    data.meta.familyKind ?? 'personal',
        canContribute: !!data.meta.canContribute,
      })
      const rawE = data.edges.map(e => ({ ...e, type: 'sketchEdge' }))

      // Bake animation delays into rawNodes (once, uses only edge structure)
      const delays = bfsDelays(data.nodes, rawE)
      // In a project tree the anchor is the tree's root, not you — drop its
      // "You" caption unless it really is your own claimed node.
      const isProject = data.meta.familyKind === 'project'
      const rawN = data.nodes.map((n: Node) => {
        const d = n.data as { isSelf?: boolean; isViewerNode?: boolean }
        return {
          ...n,
          data: {
            ...(n.data as object),
            animDelay: delays.get(n.id) ?? 0,
            isPerspectiveView: !!perspectivePersonId || !!familyId,
            ...(isProject && d.isSelf && !d.isViewerNode ? { relationshipToSelf: '' } : {}),
          },
        }
      })

      // Initialise collapse state BEFORE setting raw nodes so that both
      // the Zustand store and the React state update in the same render batch.
      // (If we set raw nodes first, the layout runs once with empty collapsedSet,
      // then again after initCollapseState — causing nodes to visibly jump.)
      if (!collapseInitialised.current) {
        collapseInitialised.current = true
        const roles = computeNodeRoles(rawN, rawE)
        const defaultCollapsed = computeDefaultCollapsedUnits(rawE, roles)
        initCollapseState(defaultCollapsed)
      }

      setRawNodes(rawN)
      setRawEdges(rawE)
      setGraphFailCount(0)
    } catch (err) {
      if (myFetchId !== fetchIdRef.current) return
      console.error('Failed to fetch graph:', err)
      setGraphError(true)
      setGraphFailCount(c => c + 1)
    } finally {
      // Only the latest fetch owns the loading flag — a superseded one clearing
      // it would hide the loader while the current fetch is still running.
      if (myFetchId === fetchIdRef.current) setGraphLoading(false)
    }
  }, [perspectivePersonId, familyId, initCollapseState, ancestorDepth, descendantDepth, setDepthFlags])

  // ── Derive collapse set from store ────────────────────────────────────────
  const collapsedSet = useMemo(() => new Set(collapsedUnitIds), [collapsedUnitIds])

  // ── Filter by side (mayka / sasural) ─────────────────────────────────────
  const { nodes: filteredNodes, edges: filteredEdges, isMarriedWoman } = useMemo(
    () => rawNodes.length > 0
      ? filterGraphBySide(rawNodes, rawEdges, womanView)
      : { nodes: [], edges: [], isMarriedWoman: false },
    [rawNodes, rawEdges, womanView],
  )

  // ── Inject ghost nodes for intra-family marriages ────────────────────────
  // Cousin / sister-in-law marriages produce a SPOUSE_OF between two people
  // who both have lineage in the tree. Ghosts duplicate the further-from-self
  // partner so the spouse line and the couple's children render next to the
  // anchor, instead of crossing the canvas.
  const { nodes: ghostedNodes, edges: ghostedEdges } = useMemo(
    () => filteredNodes.length > 0
      ? (() => {
          const r = injectGhostsForIntraFamilyMarriages(filteredNodes, filteredEdges)
          return { nodes: r.nodes, edges: r.edges }
        })()
      : { nodes: [] as typeof filteredNodes, edges: [] as typeof filteredEdges },
    [filteredNodes, filteredEdges],
  )

  // ── Family name — topmost blood-line ancestor's first name ───────────────
  // Prefer the persisted lineage head (persons.family_head_id, via graph meta)
  // so this is no longer recomputed every visit. Two fallbacks to computeFamilyName:
  //   • pre-backfill, when the server value is still null;
  //   • the married-woman SASURAL view, which shows her husband's lineage —
  //     self's stored head points at her mayka, so recompute for that side.
  const familyName = useMemo(() => {
    const useServer = serverFamilyName && !(isMarriedWoman && womanView === 'sasural')
    return useServer ? serverFamilyName : computeFamilyName(ghostedNodes, ghostedEdges)
  }, [serverFamilyName, isMarriedWoman, womanView, ghostedNodes, ghostedEdges])

  // ── Inject UI-only "Unknown" parents for floating sibling groups ─────────
  // A sibling added to a parentless anchor links via SIBLING_OF only, which is
  // never drawn — so the group floats. Anchor it under a render-only father so
  // it reads as a normal family bracket. rawNodes/rawEdges (used by actions)
  // are untouched, so this never reaches the backend.
  const { nodes: anchoredNodes, edges: anchoredEdges } = useMemo(
    () => ghostedNodes.length > 0
      ? injectUnknownParents(ghostedNodes, ghostedEdges)
      : { nodes: ghostedNodes, edges: ghostedEdges },
    [ghostedNodes, ghostedEdges],
  )

  // ── Layout with collapse ──────────────────────────────────────────────────
  const laidOutNodes = useMemo(() => {
    if (anchoredNodes.length === 0) return []
    let perspective: 'self' | 'mother' | 'spouse' = 'self'
    if (isMarriedWoman && womanView === 'sasural') perspective = 'spouse'
    return layoutEngine(anchoredNodes, anchoredEdges, perspective, collapsedSet)
  }, [anchoredNodes, anchoredEdges, isMarriedWoman, womanView, collapsedSet])

  // ── Inject "Load N more" chips above the top row / below the bottom row ──
  // The chips are React Flow nodes positioned in flow coordinates so they pan
  // and zoom with the canvas. The layout engine centers the perspective anchor
  // such that anchor.position.x + NODE_W/2 = 0, so x=0 is the canvas centre —
  // exactly where the chips belong.
  const visibleNodes = useMemo(() => {
    if (laidOutNodes.length === 0) return laidOutNodes
    if (!hasMoreAncestors && !hasMoreDescendants) return laidOutNodes

    let minY =  Infinity
    let maxY = -Infinity
    for (const n of laidOutNodes) {
      if (n.position.y < minY) minY = n.position.y
      if (n.position.y > maxY) maxY = n.position.y
    }

    const chipX  = -LOAD_MORE_NODE_WIDTH / 2
    const CARD_HEIGHT = 160     // approx. PersonNode total height
    const MARGIN      = 32

    const extras: Node[] = []
    if (hasMoreAncestors) {
      extras.push({
        id: '__load_more_ancestors__',
        type: 'loadMoreNode',
        position: { x: chipX, y: minY - LOAD_MORE_NODE_HEIGHT - MARGIN },
        data: { direction: 'ancestors', animDelay: 0.1 },
        draggable: false, selectable: false, focusable: false,
      } as Node)
    }
    if (hasMoreDescendants) {
      extras.push({
        id: '__load_more_descendants__',
        type: 'loadMoreNode',
        position: { x: chipX, y: maxY + CARD_HEIGHT + MARGIN },
        data: { direction: 'descendants', animDelay: 0.1 },
        draggable: false, selectable: false, focusable: false,
      } as Node)
    }
    return [...laidOutNodes, ...extras]
  }, [laidOutNodes, hasMoreAncestors, hasMoreDescendants])

  // ── Remap edges for collapsed units ──────────────────────────────────────
  const collapseMap = useMemo(
    () => buildCollapseMap(anchoredEdges, collapsedSet),
    [anchoredEdges, collapsedSet],
  )

  const remappedEdges = useMemo(
    () => remapEdgesForCollapse(anchoredEdges, collapseMap),
    [anchoredEdges, collapseMap],
  )

  // ── Build display edges ───────────────────────────────────────────────────
  const displayEdges = useMemo(
    () => graphMeta?.familyKind === 'project'
      ? buildProjectDisplayEdges(visibleNodes, remappedEdges)
      : buildDisplayEdges(visibleNodes, remappedEdges),
    [visibleNodes, remappedEdges, graphMeta?.familyKind],
  )

  // ── Sync to React Flow internal state ────────────────────────────────────
  useEffect(() => { if (visibleNodes.length) setNodes(visibleNodes) }, [visibleNodes, setNodes])
  useEffect(() => { setEdges(remappedEdges) }, [remappedEdges, setEdges])

  // ── Boot ──────────────────────────────────────────────────────────────────
  // Re-runs whenever fetchGraph's identity changes (perspective switch OR a
  // depth bump from the "load more" chips). Only a perspective change clears
  // the data — that shows the full-screen loader and refits the viewport.
  // Depth loads keep the canvas mounted so the viewport (and the user's
  // manual expand/collapse state) stays put while the new rows stream in.
  const bootedPerspective = useRef<string | false>(false) // false = never booted
  useEffect(() => {
    if (!getToken()) { router.replace(signedOutUrl() ?? '/login'); return }
    const key = `${perspectivePersonId ?? ''}|${familyId ?? ''}`
    if (bootedPerspective.current !== key) {
      bootedPerspective.current = key
      setGraphLoading(true)
      setRawNodes([])
      setRawEdges([])
      collapseInitialised.current = false
    }
    fetchGraph()
  }, [fetchGraph, router, perspectivePersonId, familyId])

  // ── Stale-JWT recovery ────────────────────────────────────────────────────
  // After a merge the user's JWT still contains their old familyId, so the
  // graph loads with 0 nodes.  Detect this once and re-issue the token —
  // the backend picks the family containing their active person_id.
  const refreshAttempted = useRef(false)
  useEffect(() => {
    if (graphLoading) return
    // A failed fetch (cold-start timeout, etc.) leaves rawNodes empty but is
    // NOT a stale-JWT situation — let the retry screen handle it instead of
    // firing another cold request.
    if (graphError) return
    if (rawNodes.length > 0) { refreshAttempted.current = false; return }
    if (refreshAttempted.current) return
    refreshAttempted.current = true
    api.auth.refreshToken()
      .then(({ token }) => {
        setToken(token)
        collapseInitialised.current = false
        fetchGraph()
      })
      .catch(() => {})
  }, [graphLoading, graphError, rawNodes.length, fetchGraph])

  // Resets the collapse state so that new family units added by a merge are
  // included in the default-collapse computation on the next fetch.
  const resetAndFetch = useCallback(async () => {
    collapseInitialised.current = false
    await fetchGraph()
  }, [fetchGraph])

  // Optimistic update for a single person's data fields. Updating rawNodes
  // propagates through the useMemo chain (filteredNodes → ghostedNodes →
  // laidOutNodes → visibleNodes) so the canvas re-renders immediately without
  // a full fetchGraph round-trip.
  const updateRawNode = useCallback((id: string, data: Partial<PersonData>) => {
    setRawNodes(prev => prev.map(n =>
      n.id === id ? { ...n, data: { ...n.data, ...data } } : n
    ))
  }, [])

  const onWomanViewChange = useCallback((v: WomanView) => setWomanView(v), [])

  return {
    nodes, edges, rawNodes, rawEdges,
    setNodes, setEdges,
    onNodesChange, onEdgesChange,
    visibleNodes, displayEdges,
    graphLoading, graphError, graphFailCount, fetchGraph, resetAndFetch,
    isMarriedWoman, womanView, onWomanViewChange,
    familyName,
    // Real persons on the currently-viewed side (post side-filter, before any
    // couple/ghost/load-more synthetic nodes). Distinct from the raw family
    // total (rawNodes), which spans both sides + all married-in spouses.
    sideMemberCount: filteredNodes.length,
    updateRawNode,
    graphMeta,
  }
}
