// The family lines of a story map, drawn in map coordinates.

import type { StoryLine } from '@/lib/story/storyMap'

const TURN = { up: 0, right: 90, down: 180, left: 270 } as const

interface Props { lines: StoryLine[]; lit: Set<string> | null; width: number }

export default function StoryLines({ lines, lit, width }: Props) {
  return lines.map(l => {
    const on = !lit || l.people.filter(p => lit.has(p)).length > 1
    const color = lit && on ? '#E9D9B8' : '#8F8A82'
    return (
      <g key={l.key} style={{ opacity: on ? 1 : 0.18, transition: 'opacity 0.15s' }}>
        <path d={l.d} fill="none" stroke={color} strokeWidth={width} strokeDasharray={l.dashed ? '6 6' : undefined} />
        {l.arrows.map((a, i) => (
          <path key={i} d="M-5 9L0 1L5 9" fill="none" stroke={color} strokeWidth={width}
            transform={`translate(${a.x} ${a.y}) rotate(${TURN[a.to]})`} />
        ))}
      </g>
    )
  })
}

/** Never thinner than a pixel on screen, however far out the map is zoomed. */
export const lineWidth = (zoom: number) => Math.max(1.6, 1 / zoom)

/** From far away only first names are shown, which leaves room to set them larger. */
export const isFar = (zoom: number) => zoom < 0.5

/** Names grow as the map is zoomed out, as far as the gaps between cards allow. */
export const nameSize = (zoom: number) => isFar(zoom)
  ? Math.round(Math.min(25, Math.max(18, 9 / zoom)))
  : Math.round(Math.min(18, Math.max(11, 7.5 / zoom)))
