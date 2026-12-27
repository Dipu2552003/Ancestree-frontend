'use client'

// Small overview of the whole tree with the visible area outlined.
//
// React Flow's own <MiniMap> only draws nodes whose measured size is passed
// back in the `nodes` prop. Ours are recomputed by the layout engine and never
// carry one, so it drew nobody (and, outside <ReactFlow>, a solid black mask).
// This one uses the layout positions directly.

import { useStore, type Node } from '@xyflow/react'
import { getTheme } from '@/lib/theme'

const W = 200, H = 150, PAD = 60

// Card sizes from PersonNode / CollapsedCoupleNode; close enough for an overview.
const CARD_H = 158
const cardW = (n: Node) => (n.type === 'collapsedCouple' ? 260 : 128)

export default function TreeMiniMap({ nodes, isDark }: { nodes: Node[]; isDark: boolean }) {
  const t = getTheme(isDark)
  const [tx, ty, zoom] = useStore(s => s.transform)
  const paneW = useStore(s => s.width)
  const paneH = useStore(s => s.height)

  const people = nodes.filter(n => !n.hidden && !n.id.startsWith('__load_more_'))
  if (people.length === 0 || !paneW || !paneH) return null

  const view = { x: -tx / zoom, y: -ty / zoom, w: paneW / zoom, h: paneH / zoom }
  const x0 = Math.min(...people.map(n => n.position.x)) - PAD
  const y0 = Math.min(...people.map(n => n.position.y)) - PAD
  const x1 = Math.max(...people.map(n => n.position.x + cardW(n))) + PAD
  const y1 = Math.max(...people.map(n => n.position.y + CARD_H)) + PAD

  const isSelf = (n: Node) => {
    const d = n.data as { isSelf?: boolean; person1?: { isSelf?: boolean }; person2?: { isSelf?: boolean } }
    return !!(d.isSelf || d.person1?.isSelf || d.person2?.isSelf)
  }

  return (
    <div style={{
      position: 'absolute', right: 15, bottom: 15, width: W, height: H, overflow: 'hidden',
      pointerEvents: 'none', background: t.mapBg, border: `1.5px solid ${t.controlBorder}`, borderRadius: 10,
      boxShadow: isDark ? '0 2px 12px rgba(0,0,0,0.4)' : '0 2px 8px rgba(0,0,0,0.06)',
    }}>
      <svg width="100%" height="100%" viewBox={`${x0} ${y0} ${x1 - x0} ${y1 - y0}`} role="img" aria-label="Overview of the whole tree">
        {people.map(n => (
          <rect
            key={n.id}
            x={n.position.x} y={n.position.y} width={cardW(n)} height={CARD_H} rx={10}
            style={{ fill: isSelf(n) ? 'var(--c-primary)' : isDark ? '#5E5145' : '#CFC3B0' }}
          />
        ))}
        <rect
          x={view.x} y={view.y} width={view.w} height={view.h}
          vectorEffect="non-scaling-stroke"
          style={{ fill: 'rgb(var(--c-primary-rgb) / 0.08)', stroke: 'var(--c-primary)', strokeWidth: 1.5 }}
        />
      </svg>
    </div>
  )
}
