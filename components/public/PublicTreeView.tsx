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

import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react'
import { ReactFlowProvider, useReactFlow, type Node, type Edge } from '@xyflow/react'
import TreeCard from './TreeCard'
import './story/story.css'
import StoryMap from './story/StoryMap'
import StoryPhotos, { type NewPhoto } from './story/StoryPhotos'
import { storyGraph } from '@/lib/story/storyMap'
import { AnimatePresence, motion } from 'framer-motion'
import { IconBinaryTree2, IconArrowRight, IconEye, IconLoader2, IconRefresh, IconCube3dSphere, IconArrowsMove, IconPhotoPlus, IconInfoCircle } from '@tabler/icons-react'
import { publicFamilyGraphUrl, publicTreeGraphUrl } from '@/lib/familyGraph'
import DotField from '@/components/graph/DotField'
import GraphCanvasArea from '@/components/graph/GraphCanvasArea'
import PersonProfileView from '@/components/graph/PersonProfileView'
import NodeContextMenu from '@/components/graph/NodeContextMenu'
import { useGraphStore } from '@/store/graphStore'
import { useIsMobile } from '@/hooks/useIsMobile'
import { useRouter } from '@/hooks/useAppRouter'
import { useElapsedSeconds } from '@/hooks/useElapsedSeconds'
import { getTheme } from '@/lib/theme'
import { api, getToken, isColdStartError, type StoryMapData } from '@/lib/api'
import { bfsDelays, buildDisplayEdges } from '@/lib/graph/edgeUtils'
import { computePersonRelations } from '@/lib/graph/personRelations'
import { filterGraphBySide, type WomanView } from '@/lib/layouts/familySideFilter'
import { injectGhostsForIntraFamilyMarriages, isGhostNodeId, realIdFromGhost } from '@/lib/graph/ghostNodes'
import { layoutEngine } from '@/lib/layouts/layoutEngine'
import type { PersonData } from '@/types'
import Link from 'next/link'

const SAFFRON = 'var(--c-primary)'
const TERRACOTTA = 'var(--c-primary-strong)'

function asPersonData(data: unknown): PersonData {
  return data as PersonData
}

type View = 'family' | 'story'

type Props =
  | { personId: string; familyId?: undefined; /** Skip the profile and land on the tree. */ openOnTree?: boolean }
  | { familyId: string; personId?: undefined; openOnTree?: undefined }

export default function PublicTreeView(props: Props) {
  return (
    <ReactFlowProvider>
      <PublicTreeInner {...props} />
    </ReactFlowProvider>
  )
}

function PublicTreeInner({ personId: personIdProp, familyId, openOnTree }: Props) {
  const router = useRouter()
  // In family mode the focal person is the tree's root, known once it loads.
  const [rootId, setRootId] = useState('')
  const personId = personIdProp ?? rootId
  const treeMode = !!familyId

  // Whole trees can also be seen as a story map: everyone at once, where the
  // owner placed them. null = not chosen yet, so the owner's default applies.
  const [story, setStory] = useState<StoryMapData | null>(null)
  const [chosenView, setChosenView] = useState<View | null>(null)
  const [canArrange, setCanArrange] = useState(false)
  const [arranging, setArranging] = useState(false)
  const [addingPhotos, setAddingPhotos] = useState(false)
  const [mapVersion, setMapVersion] = useState(0)   // redraws the map when it was changed outside Arrange
  const [aboutOpen, setAboutOpen] = useState(false)
  // A story map is optional: it is offered only once the owner has made one.
  const hasMap = !!story?.cards.length
  const view: View = hasMap || arranging ? chosenView ?? (story?.opensFirst ? 'story' : 'family') : 'family'
  const showStory = view === 'story'

  const hasTreeBar = hasMap || (!!story && canArrange)
  const unlinked = story?.unlinked

  const themeDark = useGraphStore(s => s.isDark)
  const isDark = themeDark || showStory   // the story map is always dark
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
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(openOnTree ? null : personIdProp || null)
  const [menu, setMenu] = useState<{ nodeId: string; x: number; y: number } | null>(null)
  // A married woman's tree has two sides; null = not chosen yet, use the default.
  const [chosenSide, setChosenSide] = useState<WomanView | null>(null)
  const [canvasReady, setCanvasReady] = useState(false)

  // ── Fetch the public graph ────────────────────────────────────────────────
  const loadTree = useCallback(() => {
    if (!personIdProp && !familyId) { setStatus('error'); setErrorMsg('No person specified'); return }
    setStatus('loading')
    const request = familyId ? api.graph.fetchPublicByFamily(familyId) : api.graph.fetchPublic(personIdProp!)
    // The map is an extra: if it can't load, the family view still opens.
    const map = familyId ? api.projects.story(familyId).catch(() => null) : null
    Promise.all([request, map])
      .then(([data, savedMap]) => {
        setStory(savedMap)
        const asked = new URLSearchParams(window.location.search).get('view')
        if (familyId && (asked === 'story' || asked === 'family')) setChosenView(asked)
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
        else if (!openOnTree) setSelectedNodeId(personIdProp!)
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
  }, [personIdProp, familyId, openOnTree])

  useEffect(() => { loadTree() }, [loadTree])

  useEffect(() => {
    if (!familyId || !getToken()) return
    let active = true
    api.projects.storyAccess(familyId).then(a => { if (active) setCanArrange(a.canArrange) }).catch(() => {})
    return () => { active = false }
  }, [familyId])

  // In the address too, so a link to the map opens the map.
  const chooseView = (view: View) => {
    setMenu(null); setAboutOpen(false); setChosenView(view)
    window.history.replaceState(null, '', `?view=${view}`)
  }

  // The map also shows people the family view can't place.
  const storyNodes = useMemo(() => [...rawNodes, ...(unlinked?.nodes ?? [])], [rawNodes, unlinked])
  const storyEdges = useMemo(() => [...rawEdges, ...(unlinked?.edges ?? [])], [rawEdges, unlinked])

  const storyPeople = useMemo(() => storyGraph(storyNodes, storyEdges).people, [storyNodes, storyEdges])

  // Show new photos straight away. A replaced photo keeps its address, so the
  // browser would otherwise go on showing the old one for a few minutes.
  const showPhotos = (photos: Map<string, NewPhoto>) => {
    const update = (nodes: Node[]) => nodes.map(n => {
      const p = photos.get(n.id)
      return p ? { ...n, data: { ...n.data, photoUrl: p.photo, photoThumbnailUrl: p.thumb } } : n
    })
    setRawNodes(update)
    setStory(s => s && { ...s, unlinked: { ...s.unlinked, nodes: update(s.unlinked.nodes) } })
  }

  // ── Layout pipeline (pure) ────────────────────────────────────────────────
  // "View her family tree" means the family she was born into, when it's known.
  const hasParents = useMemo(
    () => rawEdges.some(e => e.target === personId && (e.data as { relType?: string } | undefined)?.relType === 'PARENT_OF'),
    [rawEdges, personId],
  )
  const side: WomanView = chosenSide ?? (openOnTree && hasParents ? 'mayka' : 'sasural')

  const { laidOutNodes, displayEdges, isMarriedWoman } = useMemo(() => {
    if (rawNodes.length === 0) return { laidOutNodes: [] as Node[], displayEdges: [] as Edge[], isMarriedWoman: false }
    const { nodes: fNodes, edges: fEdges, isMarriedWoman } = filterGraphBySide(rawNodes, rawEdges, side)
    const { nodes: gNodes, edges: gEdges } = injectGhostsForIntraFamilyMarriages(fNodes, fEdges)
    // Mirror useGraphData's default: a married woman's sasural view anchors on her spouse.
    const perspective = isMarriedWoman && side === 'sasural' ? 'spouse' : 'self'
    const laid = layoutEngine(gNodes, gEdges, perspective, new Set())
    return { laidOutNodes: laid, displayEdges: buildDisplayEdges(laid, gEdges), isMarriedWoman }
  }, [rawNodes, rawEdges, side])

  // ── Fit the viewport once the tree is laid out ────────────────────────────
  useEffect(() => {
    // The story map frames itself; run again when the family view comes back.
    if (laidOutNodes.length === 0 || showStory) return
    const id = setTimeout(() => {
      // Keep the cards clear of the side switch and hint at the bottom.
      const padding = isMarriedWoman ? { x: 0.15, top: '90px', bottom: '140px' } as const
        : hasTreeBar ? { x: 0.15, top: '140px', bottom: '60px' } as const : 0.3
      fitView({ padding, duration: 0, maxZoom: 1 })
      setCanvasReady(true)
    }, 60)
    return () => clearTimeout(id)
  }, [laidOutNodes, fitView, isMarriedWoman, showStory, hasTreeBar])

  // ── Selected person → profile node (ghost-stripped, isSelf cleared) ───────
  const profileNode = useMemo(() => {
    if (!selectedNodeId) return null
    const realId = isGhostNodeId(selectedNodeId) ? realIdFromGhost(selectedNodeId) : selectedNodeId
    const found = storyNodes.find(n => n.id === realId)
    if (!found) return null
    // The focal node carries isSelf=true (needed for layout). Clear it for the
    // profile so a guest never sees "You" / "This is you".
    return { ...found, data: { ...found.data, isSelf: false } }
  }, [selectedNodeId, storyNodes])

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

  // ── Person menu: right-click, or the card's "…" button on touch ────────────
  useEffect(() => {
    const onLongPress = (e: Event) => {
      const { nodeId, clientX, clientY } = (e as CustomEvent<{ nodeId: string; clientX: number; clientY: number }>).detail
      setMenu({ nodeId, x: clientX, y: clientY })
    }
    window.addEventListener('node-longpress', onLongPress)
    return () => window.removeEventListener('node-longpress', onLongPress)
  }, [])
  const menuRealId = menu ? realIdFromGhost(menu.nodeId) : null
  const menuNode = menuRealId ? storyNodes.find(n => n.id === menuRealId) : undefined
  const menuPerson = menuNode && asPersonData(menuNode.data)

  const link3D: CSSProperties = {
    pointerEvents: 'auto', display: 'inline-flex', alignItems: 'center', gap: 7, textDecoration: 'none',
    fontSize: 13.5, fontWeight: 700, color: t.text,
    background: t.controlBg, border: `1.5px solid ${t.controlBorder}`,
    padding: '7px 14px', borderRadius: 12, boxShadow: '0 2px 10px rgba(0,0,0,0.05)',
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
    <div className="app-viewport public-tree" style={{ position: 'relative', overflow: 'hidden', background: t.pageBg, transition: 'background 0.4s' }}>
      {showStory && familyId ? (
        <StoryMap
          key={mapVersion}
          familyId={familyId} nodes={storyNodes} edges={storyEdges} saved={story!}
          arranging={arranging} isMobile={isMobile}
          onOpenPerson={selectNode}
          onPersonMenu={(event, id) => setMenu({ nodeId: id, x: event.clientX, y: event.clientY })}
          onBackground={() => setMenu(null)}
          onSaved={saved => setStory(s => s && { ...s, ...saved })}
          onRemoved={() => {
            setStory(s => s && { ...s, cards: [], title: null, opensFirst: false, updatedAt: null })
            setArranging(false); chooseView('family')
          }}
          onStopArranging={() => setArranging(false)}
        />
      ) : <>
      <DotField isDark={isDark} />

      <GraphCanvasArea
        isDark={isDark} isMobile={isMobile} canvasReady={canvasReady}
        nodes={laidOutNodes} edges={displayEdges}
        onNodesChange={() => {}}
        onEdgesChange={() => {}}
        onPaneClick={() => { setMenu(null); clearSelection() }}
        onNodeClick={id => { setMenu(null); selectNode(id) }}
        onNodeContextMenu={(event, nodeId) => setMenu({ nodeId, x: event.clientX, y: event.clientY })}
        onMoveStart={() => setMenu(null)}
      />
      </>}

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
          {!(treeMode && isMobile) && <span style={{
            pointerEvents: 'auto', display: 'inline-flex', alignItems: 'center', gap: 6,
            fontSize: 12.5, fontWeight: 700, color: isDark ? '#C5B49D' : TERRACOTTA,
            background: isDark ? 'rgb(var(--c-primary-rgb) / 0.16)' : 'rgb(var(--c-primary-rgb) / 0.10)',
            border: `1px solid ${isDark ? 'rgb(var(--c-primary-rgb) / 0.3)' : 'rgb(var(--c-primary-rgb) / 0.2)'}`,
            padding: '7px 12px', borderRadius: 20,
          }}>
            <IconEye size={14} strokeWidth={2.2} /> {isMobile ? 'Read-only' : 'Public tree · read-only'}
          </span>}
          {!arranging && (
            <a
              href={familyId ? publicTreeGraphUrl(familyId) : publicFamilyGraphUrl(personId)}
              target="_blank" rel="noopener noreferrer"
              aria-label="View this tree in 3D" style={link3D}
            >
              <IconCube3dSphere size={16} strokeWidth={2} /> {isMobile ? '3D' : 'View in 3D'}
            </a>
          )}
          <Link href="/signup" style={{
            pointerEvents: 'auto', display: 'inline-flex', alignItems: 'center', gap: 7, textDecoration: 'none',
            fontSize: 13.5, fontWeight: 700, color: '#fff',
            background: 'linear-gradient(135deg, var(--c-primary) 0%, var(--c-primary-strong) 100%)',
            padding: '8px 16px', borderRadius: 12, boxShadow: '0 3px 12px rgb(var(--c-primary-rgb) / 0.32)',
          }}>
            {isMobile ? 'Join' : 'Build your tree'} <IconArrowRight size={15} strokeWidth={2.5} />
          </Link>
        </div>
      </div>

      {/* Tree mode: the tree card (name, owner, contributors, how to contribute) */}
      {hasTreeBar && !profileNode && !arranging && (
        <div className={canArrange && showStory ? 'story-switch story-switch-owner' : 'story-switch'}>
          {hasMap && <div role="group" aria-label="How to show this tree" style={{
            pointerEvents: 'auto', display: 'flex', gap: 2, padding: 4, borderRadius: 14,
            background: t.controlBg, border: `1.5px solid ${t.controlBorder}`, boxShadow: '0 2px 10px rgba(0,0,0,0.05)',
          }}>
            {(['family', 'story'] as const).map(v => {
              const on = (v === 'story') === showStory
              return (
                <button key={v} type="button" aria-pressed={on} onClick={() => chooseView(v)} style={{
                  border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, fontWeight: 700,
                  padding: '7px 14px', borderRadius: 10, color: on ? t.text : showStory ? '#A39C90' : t.textMuted,
                  background: on ? (isDark ? 'rgba(255,255,255,0.12)' : 'rgb(var(--c-primary-rgb) / 0.12)') : 'transparent',
                }}>
                  {v === 'family' ? 'Family view' : 'Story map'}
                </button>
              )
            })}
          </div>}
          {!hasMap && (
            <button type="button" onClick={() => { setMenu(null); setChosenView('story'); setArranging(true) }} style={{
              pointerEvents: 'auto', display: 'inline-flex', alignItems: 'center', gap: 7, cursor: 'pointer', fontFamily: 'inherit',
              fontSize: 13, fontWeight: 700, padding: '0 14px', minHeight: 40, borderRadius: 14, color: t.text, background: t.controlBg, border: `1.5px solid ${t.controlBorder}`,
            }}>
              <IconArrowsMove size={16} /> Create story map
            </button>
          )}
          {showStory && canArrange && (
            <button type="button" onClick={() => { setMenu(null); setAboutOpen(false); setArranging(true) }} style={{
              pointerEvents: 'auto', display: 'inline-flex', alignItems: 'center', gap: 7, cursor: 'pointer', fontFamily: 'inherit',
              fontSize: 13, fontWeight: 700, padding: '0 14px', minHeight: 40, borderRadius: 14, color: '#1A1714', background: '#E9D9B8', border: 'none',
            }}>
              <IconArrowsMove size={16} /> Arrange
            </button>
          )}
          {canArrange && (
            <button type="button" onClick={() => { setMenu(null); setAboutOpen(false); setAddingPhotos(true) }} style={{
              pointerEvents: 'auto', display: 'inline-flex', alignItems: 'center', gap: 7, cursor: 'pointer', fontFamily: 'inherit',
              fontSize: 13, fontWeight: 700, padding: '0 14px', minHeight: 40, borderRadius: 14, color: t.text, background: t.controlBg, border: `1.5px solid ${t.controlBorder}`,
            }}>
              <IconPhotoPlus size={16} /> Add photos
            </button>
          )}
        </div>
      )}
      {showStory && !profileNode && !arranging && (
        <button type="button" aria-expanded={aboutOpen} onClick={() => setAboutOpen(o => !o)} style={{
          position: 'absolute', zIndex: 21, right: isMobile ? 12 : 22, bottom: isMobile ? 16 : 22,
          display: 'inline-flex', alignItems: 'center', gap: 7, cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, fontWeight: 700,
          color: t.text, background: t.controlBg, border: `1.5px solid ${t.controlBorder}`, padding: '9px 14px', borderRadius: 12,
        }}>
          <IconInfoCircle size={16} /> {aboutOpen ? 'Close' : 'About this tree'}
        </button>
      )}

      {treeMode && !profileNode && familyId && (!showStory || (aboutOpen && !arranging)) && (
        <TreeCard familyId={familyId} isDark={isDark} isMobile={isMobile} />
      )}

      {addingPhotos && familyId && story && (
        <StoryPhotos
          familyId={familyId} people={storyPeople} map={story}
          onUploaded={showPhotos}
          onMapSaved={saved => { setStory(s => s && { ...s, ...saved }); setMapVersion(v => v + 1) }}
          onClose={() => setAddingPhotos(false)}
        />
      )}

      {menu && menuRealId && menuPerson && (
        <NodeContextMenu
          nodeId={menu.nodeId} x={menu.x} y={menu.y}
          personName={menuPerson.fullName} gender={menuPerson.gender}
          canEdit={false} canAddRelation={false} canMerge={false}
          isSelf={menuRealId === personId}
          onViewProfile={() => selectNode(menu.nodeId)}
          onViewTree={() => router.push(`/p/${menuRealId}?view=tree`)}
          onAddRelation={() => {}} onEdit={() => {}} onMergeNode={() => {}}
          onClose={() => setMenu(null)}
        />
      )}

      {/* A married woman's tree: her husband's side or the family she was born into */}
      {isMarriedWoman && !profileNode && (
        <div style={{
          position: 'absolute', bottom: isMobile ? 76 : 72, left: 0, right: 0, zIndex: 20,
          display: 'flex', justifyContent: 'center', pointerEvents: 'none',
        }}>
          <div role="group" aria-label="Which side of her family to show" style={{
            pointerEvents: 'auto', display: 'flex', gap: 2, padding: 4, borderRadius: 14,
            background: t.controlBg, border: `1.5px solid ${t.controlBorder}`, boxShadow: '0 2px 10px rgba(0,0,0,0.05)',
          }}>
            {(['sasural', 'mayka'] as const).map(v => (
              <button key={v} type="button" aria-pressed={side === v} onClick={() => setChosenSide(v)} style={{
                border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12.5, fontWeight: 700,
                padding: '7px 14px', borderRadius: 10,
                color: side === v ? SAFFRON : t.textMuted,
                background: side === v ? 'rgb(var(--c-primary-rgb) / 0.12)' : 'transparent',
              }}>
                {v === 'sasural' ? 'Husband’s side' : 'Birth family'}
              </button>
            ))}
          </div>
        </div>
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
            Viewing <strong style={{ color: t.text }}>{focalName}</strong>’s family — {isMobile ? 'tap a photo for their profile, ⋯ for their family' : 'click a photo for their profile, right-click for their family'}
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
