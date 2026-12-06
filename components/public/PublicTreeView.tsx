'use client'

// Public, read-only family-tree viewer (no auth), shared by two routes:
//   /p/<personId>  — a person picked from the landing search: opens on their
//                    profile, then their tree.
//   /t/<familyId>  — a whole public tree picked from the family search: opens at
//                    its root with a tree card (owner, contributors, and how to
//                    contribute for public project trees).
// Everything is read-only — no edit, merge, invite, or add affordances. The
// backend (`/api/graph/public`) only serves PUBLIC, non-community trees and
// strips sensitive fields.
//
// The layout pipeline mirrors hooks/useGraphData but without auth, the Zustand
// collapse state, or "Load more" paging (the backend returns the whole tree).

import { useCallback, useEffect, useMemo, useState } from 'react'
import { ReactFlowProvider, useReactFlow, type Node, type Edge } from '@xyflow/react'
import TreeCard from './TreeCard'
import { AnimatePresence, motion } from 'framer-motion'
import { IconBinaryTree2, IconArrowRight, IconEye, IconLoader2, IconRefresh, IconCube3dSphere } from '@tabler/icons-react'
import { publicFamilyGraphUrl, publicTreeGraphUrl } from '@/lib/familyGraph'
import DotField from '@/components/graph/DotField'
import GraphCanvasArea from '@/components/graph/GraphCanvasArea'
import PersonProfileView from '@/components/graph/PersonProfileView'
import { useGraphStore } from '@/store/graphStore'
import { useIsMobile } from '@/hooks/useIsMobile'
import { useElapsedSeconds } from '@/hooks/useElapsedSeconds'
import { getTheme } from '@/lib/theme'
import { api, isColdStartError } from '@/lib/api'
import { bfsDelays, buildDisplayEdges } from '@/lib/graph/edgeUtils'
import { computePersonRelations } from '@/lib/graph/personRelations'
import { filterGraphBySide } from '@/lib/layouts/familySideFilter'
import { injectGhostsForIntraFamilyMarriages, isGhostNodeId, realIdFromGhost } from '@/lib/graph/ghostNodes'
import { layoutEngine } from '@/lib/layouts/layoutEngine'
import type { PersonData } from '@/types'
import Link from 'next/link'

const SAFFRON = 'var(--c-primary)'
const TERRACOTTA = 'var(--c-primary-strong)'

function asPersonData(data: unknown): PersonData {
  return data as PersonData
}

type Props = { personId: string; familyId?: undefined } | { familyId: string; personId?: undefined }

export default function PublicTreeView(props: Props) {
  return (
    <ReactFlowProvider>
      <PublicTreeInner {...props} />
    </ReactFlowProvider>
  )
}

function PublicTreeInner({ personId: personIdProp, familyId }: Props) {
  // In family mode the focal person is the tree's root, known once it loads.
  const [rootId, setRootId] = useState('')
  const personId = personIdProp ?? rootId
  const treeMode = !!familyId

  const isDark = useGraphStore(s => s.isDark)
  const setActiveNodeId = useGraphStore(s => s.setActiveNodeId)
  const isMobile = useIsMobile()
  const t = getTheme(isDark)
  const { fitView } = useReactFlow()

  const [rawNodes, setRawNodes] = useState<Node[]>([])
  const [rawEdges, setRawEdges] = useState<Edge[]>([])
  // 'cold' = backend unreachable / still waking (retryable); 'error' = a real
  // response such as the tree being private or missing (terminal).
  const [status, setStatus] = useState<'loading' | 'ready' | 'cold' | 'error'>('loading')
  const [errorMsg, setErrorMsg] = useState('')
  const [failCount, setFailCount] = useState(0)   // consecutive cold-start misses
  const seconds = useElapsedSeconds(status === 'loading')
  // Person mode lands on the searched person's profile first; "Back to tree"
  // reveals the canvas. Tree mode lands on the canvas with the tree card.
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(personIdProp || null)
  const [canvasReady, setCanvasReady] = useState(false)

  // ── Fetch the public graph ────────────────────────────────────────────────
  const loadTree = useCallback(() => {
    if (!personIdProp && !familyId) { setStatus('error'); setErrorMsg('No person specified'); return }
    setStatus('loading')
    const request = familyId ? api.graph.fetchPublicByFamily(familyId) : api.graph.fetchPublic(personIdProp!)
    request
      .then(data => {
        const rawE = data.edges.map(e => ({ ...e, type: 'sketchEdge' }))
        const delays = bfsDelays(data.nodes, rawE)
        const rawN = data.nodes.map(n => ({
          ...n,
          data: {
            ...(n.data as object),
            animDelay: delays.get(n.id) ?? 0,
            // The focal person anchors the layout as "self", but a guest is never
            // "you" — drop that caption (the node still shows a "Viewing" tag).
            ...(asPersonData(n.data).isSelf ? { relationshipToSelf: '' } : {}),
          },
        }))
        setRawNodes(rawN)
        setRawEdges(rawE)
        if (familyId) setRootId(data.meta.perspectivePersonId ?? '')
        else setSelectedNodeId(personIdProp!)
        setStatus('ready')
        setFailCount(0)
      })
      .catch((err: Error) => {
        // A cold/unreachable backend is retryable; a real error (private tree,
        // 404) is terminal and gets the "this tree isn't public" screen.
        if (isColdStartError(err)) {
          setFailCount(c => c + 1)
          setStatus('cold')
        } else {
          setErrorMsg(err.message || 'This tree is not available')
          setStatus('error')
        }
      })
  }, [personIdProp, familyId])

  useEffect(() => { loadTree() }, [loadTree])

  // ── Layout pipeline (pure) ────────────────────────────────────────────────
  const { laidOutNodes, displayEdges } = useMemo(() => {
    if (rawNodes.length === 0) return { laidOutNodes: [] as Node[], displayEdges: [] as Edge[] }
    const { nodes: fNodes, edges: fEdges, isMarriedWoman } = filterGraphBySide(rawNodes, rawEdges, 'sasural')
    const { nodes: gNodes, edges: gEdges } = injectGhostsForIntraFamilyMarriages(fNodes, fEdges)
    // Mirror useGraphData's default: a married woman's sasural view anchors on her spouse.
    const perspective = isMarriedWoman ? 'spouse' : 'self'
    const laid = layoutEngine(gNodes, gEdges, perspective, new Set())
    return { laidOutNodes: laid, displayEdges: buildDisplayEdges(laid, gEdges) }
  }, [rawNodes, rawEdges])

  // ── Fit the viewport once the tree is laid out ────────────────────────────
  useEffect(() => {
    if (laidOutNodes.length === 0) return
    const id = setTimeout(() => {
      fitView({ padding: 0.3, duration: 0, maxZoom: 1 })
      setCanvasReady(true)
    }, 60)
    return () => clearTimeout(id)
  }, [laidOutNodes, fitView])

  // ── Selected person → profile node (ghost-stripped, isSelf cleared) ───────
  const profileNode = useMemo(() => {
    if (!selectedNodeId) return null
    const realId = isGhostNodeId(selectedNodeId) ? realIdFromGhost(selectedNodeId) : selectedNodeId
    const found = rawNodes.find(n => n.id === realId)
    if (!found) return null
    // The focal node carries isSelf=true (needed for layout). Clear it for the
    // profile so a guest never sees "You" / "This is you".
    return { ...found, data: { ...found.data, isSelf: false } }
  }, [selectedNodeId, rawNodes])

  const focalName = useMemo(() => {
    const n = rawNodes.find(p => p.id === personId)
    return n ? asPersonData(n.data).fullName : ''
  }, [rawNodes, personId])

  const selectNode = (id: string) => {
    if (id.startsWith('couple_') || id.startsWith('__load_more')) return
    setSelectedNodeId(id)
    setActiveNodeId(id)
  }
  const clearSelection = () => {
    setSelectedNodeId(null)
    setActiveNodeId(null)
  }

  // ── Loading / error states ────────────────────────────────────────────────
  if (status === 'loading') {
    return (
      <div style={{ minHeight: '100dvh', background: t.pageBg, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24, textAlign: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <motion.div animate={{ rotate: 360 }} transition={{ duration: 0.8, repeat: Infinity, ease: 'linear' }}>
            <IconLoader2 size={28} color={SAFFRON} />
          </motion.div>
          <span style={{ fontSize: 15, fontWeight: 600, color: SAFFRON, fontVariantNumeric: 'tabular-nums', minWidth: 34, textAlign: 'left' }}>
            {seconds}s
          </span>
        </div>
        {seconds >= 5 && (
          <p style={{ margin: 0, fontSize: 13, color: t.textMuted, maxWidth: 320, lineHeight: 1.5 }}>
            Waking up the server — the first load after a quiet spell can take up to a minute. Hang tight…
          </p>
        )}
      </div>
    )
  }

  if (status === 'cold') {
    const exhausted = failCount >= 2
    return (
      <div style={{ minHeight: '100dvh', background: t.pageBg, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: 24, gap: 16 }}>
        <div style={{ fontSize: 40 }}>🌳</div>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800, letterSpacing: '-0.02em', color: t.text }}>
            {exhausted ? 'The server isn’t responding' : 'This is taking longer than usual'}
          </h1>
          <p style={{ margin: '8px 0 0', fontSize: 15, color: t.textMuted, maxWidth: 360 }}>
            {exhausted
              ? 'We couldn’t reach the server after a couple of tries. Please try again in a little while.'
              : 'The server may be waking up after being idle. Give it a moment, then try again.'}
          </p>
        </div>
        <button
          onClick={loadTree}
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 8, border: 'none', cursor: 'pointer',
            padding: '12px 22px', borderRadius: 12, fontSize: 15, fontWeight: 700, color: '#fff',
            background: 'linear-gradient(135deg, var(--c-primary) 0%, var(--c-primary-strong) 100%)',
            boxShadow: '0 4px 16px rgb(var(--c-primary-rgb) / 0.32)', fontFamily: 'inherit',
          }}
        >
          <IconRefresh size={16} strokeWidth={2.5} /> Try again
        </button>
      </div>
    )
  }

  if (status === 'error') {
    return (
      <div style={{ minHeight: '100dvh', background: t.pageBg, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: 24, gap: 16 }}>
        <div style={{ fontSize: 40 }}>🌳</div>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800, letterSpacing: '-0.02em', color: t.text }}>
            This tree isn’t public
          </h1>
          <p style={{ margin: '8px 0 0', fontSize: 15, color: t.textMuted, maxWidth: 360 }}>
            {errorMsg}. It may be private, part of a community, or no longer exist.
          </p>
        </div>
        <Link
          href="/"
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 8, textDecoration: 'none',
            padding: '12px 22px', borderRadius: 12, fontSize: 15, fontWeight: 700, color: '#fff',
            background: 'linear-gradient(135deg, var(--c-primary) 0%, var(--c-primary-strong) 100%)',
            boxShadow: '0 4px 16px rgb(var(--c-primary-rgb) / 0.32)',
          }}
        >
          Back to search <IconArrowRight size={16} strokeWidth={2.5} />
        </Link>
      </div>
    )
  }

  // ── Tree view ─────────────────────────────────────────────────────────────
  return (
    <div className="app-viewport" style={{ position: 'relative', overflow: 'hidden', background: t.pageBg, transition: 'background 0.4s' }}>
      <DotField isDark={isDark} />

      <GraphCanvasArea
        isDark={isDark} isMobile={isMobile} canvasReady={canvasReady}
        nodes={laidOutNodes} edges={displayEdges}
        onNodesChange={() => {}}
        onEdgesChange={() => {}}
        onPaneClick={clearSelection}
        onNodeClick={selectNode}
        onNodeContextMenu={() => {}}
      />

      {/* Top bar — brand + read-only badge + sign-up CTA. Sits above the canvas;
          hidden visually while the full-screen profile overlay is open. */}
      <div style={{
        position: 'absolute', top: 0, left: 0, right: 0, zIndex: 20,
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        gap: 12, padding: isMobile ? '12px 14px' : '16px 22px', pointerEvents: 'none',
      }}>
        <Link href="/" style={{
          pointerEvents: 'auto', display: 'flex', alignItems: 'center', gap: 9, textDecoration: 'none',
          background: t.controlBg, border: `1.5px solid ${t.controlBorder}`,
          padding: '8px 14px', borderRadius: 12, boxShadow: '0 2px 10px rgba(0,0,0,0.05)',
        }}>
          <div style={{
            width: 24, height: 24, borderRadius: 7, display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: 'linear-gradient(135deg, var(--c-primary) 0%, var(--c-primary-strong) 100%)',
          }}>
            <IconBinaryTree2 size={15} color="#fff" strokeWidth={2.2} />
          </div>
          <span style={{ fontSize: 15, fontWeight: 800, letterSpacing: '-0.02em', color: t.text }}>Ancestree</span>
        </Link>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{
            pointerEvents: 'auto', display: 'inline-flex', alignItems: 'center', gap: 6,
            fontSize: 12.5, fontWeight: 700, color: TERRACOTTA,
            background: isDark ? 'rgb(var(--c-primary-rgb) / 0.16)' : 'rgb(var(--c-primary-rgb) / 0.10)',
            border: `1px solid ${isDark ? 'rgb(var(--c-primary-rgb) / 0.3)' : 'rgb(var(--c-primary-rgb) / 0.2)'}`,
            padding: '7px 12px', borderRadius: 20,
          }}>
            <IconEye size={14} strokeWidth={2.2} /> {isMobile ? 'Read-only' : 'Public tree · read-only'}
          </span>
          <a
            href={familyId ? publicTreeGraphUrl(familyId) : publicFamilyGraphUrl(personId)}
            target="_blank" rel="noopener noreferrer"
            aria-label="View this tree in 3D"
            style={{
              pointerEvents: 'auto', display: 'inline-flex', alignItems: 'center', gap: 7, textDecoration: 'none',
              fontSize: 13.5, fontWeight: 700, color: t.text,
              background: t.controlBg, border: `1.5px solid ${t.controlBorder}`,
              padding: '7px 14px', borderRadius: 12, boxShadow: '0 2px 10px rgba(0,0,0,0.05)',
            }}
          >
            <IconCube3dSphere size={16} strokeWidth={2} /> {isMobile ? '3D' : 'View in 3D'}
          </a>
          <Link href="/signup" style={{
            pointerEvents: 'auto', display: 'inline-flex', alignItems: 'center', gap: 7, textDecoration: 'none',
            fontSize: 13.5, fontWeight: 700, color: '#fff',
            background: 'linear-gradient(135deg, var(--c-primary) 0%, var(--c-primary-strong) 100%)',
            padding: '8px 16px', borderRadius: 12, boxShadow: '0 3px 12px rgb(var(--c-primary-rgb) / 0.32)',
          }}>
            Build your tree <IconArrowRight size={15} strokeWidth={2.5} />
          </Link>
        </div>
      </div>

      {/* Tree mode: the tree card (name, owner, contributors, how to contribute) */}
      {treeMode && !profileNode && familyId && (
        <TreeCard familyId={familyId} isDark={isDark} isMobile={isMobile} />
      )}

      {/* Bottom hint — only on the bare tree (no profile open), person mode */}
      {!treeMode && !profileNode && focalName && (
        <div style={{
          position: 'absolute', bottom: isMobile ? 16 : 22, left: 0, right: 0, zIndex: 20,
          display: 'flex', justifyContent: 'center', pointerEvents: 'none', padding: '0 16px',
        }}>
          <div style={{
            fontSize: 13, fontWeight: 600, color: t.textMuted,
            background: t.controlBg, border: `1.5px solid ${t.controlBorder}`,
            padding: '8px 16px', borderRadius: 20, boxShadow: '0 2px 10px rgba(0,0,0,0.05)',
            textAlign: 'center',
          }}>
            Viewing <strong style={{ color: t.text }}>{focalName}</strong>’s family — tap any photo to see their profile
          </div>
        </div>
      )}

      {/* Full-screen read-only profile (no onEdit → no edit button) */}
      <AnimatePresence>
        {profileNode && (
          <PersonProfileView
            key={selectedNodeId}
            node={profileNode}
            relations={computePersonRelations(profileNode.id, rawNodes, rawEdges)}
            onViewPerson={(pid) => setSelectedNodeId(pid)}
            onBack={clearSelection}
          />
        )}
      </AnimatePresence>
    </div>
  )
}
