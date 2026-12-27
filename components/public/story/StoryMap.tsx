'use client'

// The story map of a PUBLIC tree: every person at once, where the owner placed
// them, on a dark poster-like canvas. Visitors look; the owner can arrange. The
// lines always come from the real relationships (see lib/story/storyMap.ts).

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react'
import {
  Controls, ReactFlow, ReactFlowProvider, ViewportPortal, useReactFlow, useStore, useViewport,
  type Edge, type Node, type NodeChange,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { IconArrowBackUp, IconCopyPlus, IconCrop, IconFlipVertical, IconInfinity, IconLayoutDashboard, IconPhoto, IconTrash } from '@tabler/icons-react'
import { api, type StoryMapData } from '@/lib/api'
import {
  CARD_H, CARD_W, startingCards, storyGraph, storyLines, withEveryone, type PhotoCrop, type StoryCard, type StoryLine,
} from '@/lib/story/storyMap'
import StoryLines, { isFar, lineWidth, nameSize } from './StoryLines'
import { StoryBackdrop, StoryTitle } from './StoryBackdrop'
import StoryCardNode, { type StoryNodeData } from './StoryCardNode'

const nodeTypes = { story: StoryCardNode }
const INK = '#EDE6DA', MUTED = '#A39C90', PANEL = '#161513', EDGE = 'rgba(255,255,255,0.14)'

interface Props {
  familyId: string
  nodes: Node[]
  edges: Edge[]
  saved: StoryMapData
  arranging: boolean
  isMobile: boolean
  onOpenPerson: (personId: string) => void
  onPersonMenu: (event: MouseEvent, personId: string) => void
  onBackground: () => void
  onSaved: (saved: Omit<StoryMapData, 'unlinked' | 'treeName'>) => void
  onRemoved: () => void
  onStopArranging: () => void
}

export default function StoryMap(props: Props) {
  return <ReactFlowProvider><StoryMapInner {...props} /></ReactFlowProvider>
}

function StoryMapInner({
  familyId, nodes, edges, saved, arranging, isMobile,
  onOpenPerson, onPersonMenu, onBackground, onSaved, onRemoved, onStopArranging,
}: Props) {
  const { fitView } = useReactFlow()
  const nameHeight = useStore(s => nameSize(s.transform[2]))
  const far = useStore(s => isFar(s.transform[2]))
  const graph = useMemo(() => storyGraph(nodes, edges), [nodes, edges])
  const fromSaved = useCallback(
    () => saved.cards.length ? withEveryone(saved.cards, graph) : startingCards(nodes, edges, graph),
    [saved, graph, nodes, edges],
  )

  const [cards, setCards] = useState<StoryCard[]>(fromSaved)
  const [history, setHistory] = useState<StoryCard[][]>([])
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [opensFirst, setOpensFirst] = useState(saved.opensFirst)
  const [title, setTitle] = useState(saved.title ?? '')
  const [cropping, setCropping] = useState(false)
  const [hovered, setHovered] = useState<string | null>(null)
  const dragging = useRef(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const dirty = arranging && (history.length > 0 || opensFirst !== saved.opensFirst || title.trim() !== (saved.title ?? ''))

  // Keep the edges of the map clear of the bars above and below it.
  const fit = useCallback((duration = 0) => fitView({
    padding: isMobile ? { x: '16px', top: arranging ? '80px' : '130px', bottom: arranging ? '275px' : '110px' }
      : { x: '50px', top: arranging ? '80px' : '130px', bottom: arranging ? '230px' : '90px' },
    duration, minZoom: 0.05, maxZoom: 1,
  }), [fitView, isMobile, arranging])

  // Starting or stopping changes how much room the bars take.
  useEffect(() => { const id = setTimeout(() => fit(300), 30); return () => clearTimeout(id) }, [fit])

  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  // ── Changes, each one undoable ────────────────────────────────────────────
  const remember = () => setHistory(h => [...h.slice(-49), cards])
  const change = (next: StoryCard[]) => { remember(); setCards(next) }

  const onNodesChange = (changes: NodeChange[]) => {
    const moved = new Map<string, { x: number; y: number }>()
    for (const c of changes) if (c.type === 'position' && c.position) moved.set(c.id, c.position)
    if (moved.size) {
      // Arrow keys move a card without a drag, so remember those here.
      if (!dragging.current) remember()
      setCards(cs => cs.map(c => moved.has(c.id) ? { ...c, ...moved.get(c.id)! } : c))
    }
    if (changes.some(c => c.type === 'select')) setSelected(s => {
      const next = new Set(s)
      for (const c of changes) if (c.type === 'select') { if (c.selected) next.add(c.id); else next.delete(c.id) }
      return next
    })
  }

  const only = selected.size === 1 ? cards.find(c => selected.has(c.id)) : undefined
  const crop = only?.crop ?? { x: 50, y: 0, zoom: 1 }
  // Dragging a slider is one step to undo, so it is remembered when the drag starts.
  const setCrop = (part: Partial<PhotoCrop>) =>
    setCards(cs => cs.map(c => c === only ? { ...c, crop: { ...crop, ...part } } : c))
  const copies = only ? cards.filter(c => c.personId === only.personId).length : 0

  const canCrop = !!only && !only.knot && !!graph.people.get(only.personId)!.photoUrl

  const showAgain = () => {
    if (!only) return
    const id = `${only.personId}:${crypto.randomUUID().slice(0, 8)}`
    change([...cards, { id, personId: only.personId, x: only.x + CARD_W + 40, y: only.y + 40 }])
    setSelected(new Set([id]))
  }
  const undo = () => {
    const last = history.at(-1)
    if (!last) return
    setCards(last); setHistory(h => h.slice(0, -1)); setSelected(new Set())
  }
  const startOver = () => {
    change(startingCards(nodes, edges, graph)); setSelected(new Set())
    requestAnimationFrame(() => fit(300))
  }

  const stop = () => { setHistory([]); setSelected(new Set()); setError(''); onStopArranging() }
  const cancel = () => {
    if (dirty && !window.confirm('Discard your changes to this map?')) return
    setCards(fromSaved()); setOpensFirst(saved.opensFirst); setTitle(saved.title ?? ''); stop()
  }
  const save = async () => {
    setSaving(true); setError('')
    try {
      const map = { cards, opensFirst, title: title.trim() || null }
      const { updatedAt } = await api.projects.saveStory(familyId, { ...map, basedOn: saved.updatedAt })
      onSaved({ ...map, updatedAt }); stop()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Couldn’t save the map. Try again.')
    } finally { setSaving(false) }
  }

  const remove = async () => {
    if (!window.confirm('Remove this story map? Your layout, photo crops and title will be lost. The people and their photos stay.')) return
    setSaving(true); setError('')
    try {
      await api.projects.removeStory(familyId)
      onRemoved()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Couldn’t remove the map. Try again.')
      setSaving(false)
    }
  }

  // ── What to draw ──────────────────────────────────────────────────────────
  const lines = useMemo(() => storyLines(cards, graph.families), [cards, graph])
  const lit = useMemo(
    () => hovered && !arranging ? new Set([hovered, ...(graph.relatives.get(hovered) ?? [])]) : null,
    [hovered, arranging, graph],
  )
  const data = useMemo(() => {
    const m = new Map<string, { card: StoryNodeData; knot: StoryNodeData }>()
    for (const [id, person] of graph.people) m.set(id, { card: { person, knot: false }, knot: { person, knot: true } })
    return m
  }, [graph])
  const dataFor = (c: StoryCard) => c.crop && !c.knot
    ? { ...data.get(c.personId)!.card, crop: c.crop }
    : data.get(c.personId)![c.knot ? 'knot' : 'card']
  const flowNodes: Node[] = cards.map(c => ({
    id: c.id, type: 'story', position: { x: c.x, y: c.y }, origin: [0.5, 0.5],
    data: dataFor(c),
    width: CARD_W, height: CARD_H, selected: arranging && selected.has(c.id),
    ariaLabel: graph.people.get(c.personId)!.fullName,
    className: lit && !lit.has(c.personId) ? 'story-dim' : undefined,
  }))
  const personOf = (cardId: string) => cards.find(c => c.id === cardId)!.personId

  const tool: CSSProperties = {
    display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 36, padding: '0 12px', borderRadius: 9, cursor: 'pointer',
    border: `1px solid ${EDGE}`, background: 'transparent', color: INK, fontFamily: 'inherit', fontSize: 13, fontWeight: 600,
  }

  return (
    <div className={far ? 'story-map story-far' : 'story-map'} style={{
      position: 'absolute', inset: 0, zIndex: 1, color: INK,
      background: 'radial-gradient(90% 80% at 50% 45%, #12110F 0%, #070707 70%)',
      '--story-name': `${nameHeight}px`,
    } as CSSProperties}>
      <StoryBackdrop />
      {!arranging && <StoryTitle>{saved.title ?? saved.treeName}</StoryTitle>}
      <ReactFlow
        nodes={flowNodes} edges={[]} nodeTypes={nodeTypes}
        onInit={() => fit()}
        onNodesChange={onNodesChange}
        onSelectionDragStart={() => { dragging.current = true; remember() }}
        onSelectionDragStop={() => { dragging.current = false }}
        onNodeDragStart={() => { dragging.current = true; remember() }}
        onNodeDragStop={() => { dragging.current = false }}
        onNodeClick={(_, n) => { if (!arranging) { setHovered(null); onOpenPerson(personOf(n.id)) } }}
        onNodeContextMenu={(e, n) => { e.preventDefault(); if (!arranging) onPersonMenu(e, personOf(n.id)) }}
        onNodeMouseEnter={isMobile ? undefined : (_, n) => setHovered(personOf(n.id))}
        onNodeMouseLeave={isMobile ? undefined : () => setHovered(null)}
        onPaneClick={onBackground} onMoveStart={onBackground}
        nodesDraggable={arranging} elementsSelectable={arranging} nodesConnectable={false}
        deleteKeyCode={null} snapToGrid snapGrid={[8, 8]}
        minZoom={0.05} maxZoom={2.5}
        style={{ background: 'transparent' }}
      >
        <ViewportPortal><Lines lines={lines} lit={lit} /></ViewportPortal>
        <Controls showInteractive={false} position="bottom-left" fitViewOptions={{ padding: 0.15 }} />
      </ReactFlow>

      {hovered && !arranging && graph.people.has(hovered) && (
        <div style={{
          position: 'absolute', zIndex: 20, left: '50%', bottom: 26, transform: 'translateX(-50%)', pointerEvents: 'none',
          fontSize: 17, letterSpacing: '0.18em', textTransform: 'uppercase', whiteSpace: 'nowrap',
        }}>
          {graph.people.get(hovered)!.fullName}
        </div>
      )}

      {arranging && (
        <div role="toolbar" aria-label="Arrange the story map" style={{
          position: 'absolute', zIndex: 30, left: '50%', bottom: isMobile ? 12 : 20, transform: 'translateX(-50%)',
          width: 'max-content', maxWidth: 'calc(100vw - 24px)', padding: 12, borderRadius: 14,
          background: PANEL, border: `1px solid ${EDGE}`, boxShadow: '0 12px 40px rgba(0,0,0,0.6)',
        }}>
          <div style={{ fontSize: 13, color: MUTED, marginBottom: 10 }}>
            {only
              ? <><strong style={{ color: INK }}>{graph.people.get(only.personId)!.fullName}</strong>{copies > 1 ? ` · shown ${copies} times` : ''}</>
              : isMobile ? 'Drag a card to move it. Tap one for more options.' : 'Drag cards to move them. Hold Shift and drag to select several.'}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            {only && <>
              <button type="button" style={tool} onClick={showAgain}><IconCopyPlus size={16} /> Show again</button>
              {copies > 1 && <button type="button" style={tool} onClick={() => { change(cards.filter(c => c !== only)); setSelected(new Set()) }}><IconTrash size={16} /> Remove this copy</button>}
              <button type="button" style={tool} onClick={() => change(cards.map(c => c === only ? { ...c, knot: !c.knot } : c))}>
                {only.knot ? <><IconPhoto size={16} /> Show as photo</> : <><IconInfinity size={16} /> Show as ∞</>}
              </button>
              {canCrop && <button type="button" style={tool} aria-expanded={cropping} onClick={() => setCropping(o => !o)}><IconCrop size={16} /> Crop photo</button>}
            </>}
            <button type="button" style={{ ...tool, opacity: history.length ? 1 : 0.45 }} disabled={!history.length} onClick={undo}><IconArrowBackUp size={16} /> Undo</button>
            <button type="button" style={tool} onClick={startOver}><IconLayoutDashboard size={16} /> Start over</button>
            {saved.cards.length > 0 && <button type="button" style={{ ...tool, color: '#FCA5A5' }} disabled={saving} onClick={remove}><IconTrash size={16} /> Remove map</button>}
          </div>
          {canCrop && cropping && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center', marginTop: 10, fontSize: 13 }}>
              {([['Zoom', 'zoom', 1, 8, 0.05], ['Left–right', 'x', 0, 100, 1], ['Up–down', 'y', 0, 100, 1]] as const).map(([label, key, min, max, step]) => (
                <label key={key} style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  {label}
                  <input type="range" min={min} max={max} step={step} value={crop[key]} style={{ width: 96, accentColor: '#E9D9B8' }}
                    onPointerDown={remember} onKeyDown={e => { if (e.key.startsWith('Arrow')) remember() }}
                    onChange={e => setCrop({ [key]: Number(e.target.value) })} />
                </label>
              ))}
              <button type="button" style={tool} aria-pressed={!!crop.flip} onClick={() => { remember(); setCrop({ flip: !crop.flip }) }}><IconFlipVertical size={16} /> Mirror</button>
            </div>
          )}
          <input
            type="text" value={title} maxLength={60} placeholder={saved.treeName} aria-label="Title over the map"
            onChange={e => setTitle(e.target.value)}
            style={{ width: '100%', height: 36, marginTop: 10, padding: '0 12px', borderRadius: 9, border: `1px solid ${EDGE}`, background: '#0E0D0C', color: INK, fontFamily: 'inherit', fontSize: 14 }}
          />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginTop: 10 }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, marginRight: 'auto', paddingRight: 16, cursor: 'pointer' }}>
              <input type="checkbox" checked={opensFirst} onChange={e => setOpensFirst(e.target.checked)} />
              Visitors see this map first
            </label>
            <button type="button" style={tool} onClick={cancel} disabled={saving}>Cancel</button>
            <button type="button" onClick={save} disabled={saving}
              style={{ ...tool, background: '#E9D9B8', color: '#1A1714', borderColor: '#E9D9B8', opacity: saving ? 0.6 : 1 }}>
              {saving ? 'Saving…' : 'Save map'}
            </button>
          </div>
          {error && <p role="alert" style={{ margin: '10px 0 0', fontSize: 13, color: '#FCA5A5', maxWidth: 460 }}>{error}</p>}
        </div>
      )}
    </div>
  )
}

function Lines({ lines, lit }: { lines: StoryLine[]; lit: Set<string> | null }) {
  const { zoom } = useViewport()
  return (
    <svg width="1" height="1" aria-hidden="true" style={{ position: 'absolute', overflow: 'visible', zIndex: -1, pointerEvents: 'none' }}>
      <StoryLines lines={lines} lit={lit} width={lineWidth(zoom)} />
    </svg>
  )
}
