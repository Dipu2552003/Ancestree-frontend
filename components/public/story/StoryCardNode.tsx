'use client'

// One portrait on the story map: photo (or a silhouette) with the name set small
// underneath, or an infinity knot for the point where a time loop closes.

import { memo } from 'react'
import type { NodeProps } from '@xyflow/react'
import { CARD_H, CARD_W, type PhotoCrop } from '@/lib/story/storyMap'
import type { PersonData } from '@/types'

export type StoryNodeData = { person: PersonData; knot: boolean; crop?: PhotoCrop } & Record<string, unknown>

/** Stands in for a missing photo, like the empty frames of a wall of portraits. */
function Silhouette({ female }: { female: boolean }) {
  return (
    <svg viewBox="0 0 96 124" width="100%" height="100%" aria-hidden="true" style={{ display: 'block' }}>
      <rect width="96" height="124" fill="#23211E" />
      <g fill="#4A4640">
        {female && <path d="M48 24c-17 0-24 12-24 28 0 14-3 22-6 30h60c-3-8-6-16-6-30 0-16-7-28-24-28Z" />}
        <ellipse cx="48" cy="52" rx={female ? 16 : 18} ry="22" fill={female ? '#5A554D' : undefined} />
        <path d="M40 68h16v14c16 3 29 11 33 42H7c4-31 17-39 33-42Z" fill={female ? '#5A554D' : undefined} />
      </g>
    </svg>
  )
}

interface PortraitProps { person: PersonData; knot: boolean; crop?: PhotoCrop; selected?: boolean }

export function StoryPortrait({ person, knot, crop, selected }: PortraitProps) {
  const [first, ...rest] = person.fullName.trim().split(/\s+/)
  const focus = crop && `${crop.x}% ${crop.y}%`
  const ring = selected ? '0 0 0 3px #E9D9B8' : undefined

  return (
    <div style={{ width: CARD_W, height: CARD_H, position: 'relative' }}>
      {knot ? (
        <div style={{ position: 'absolute', inset: '0 -14px', display: 'grid', placeItems: 'center', borderRadius: 4, boxShadow: ring }}>
          <svg width="124" height="62" viewBox="0 0 124 62" fill="none" stroke="#F1ECE4" strokeWidth="6" aria-hidden="true"
            style={{ background: '#070707' }}>
            <path d="M62 31C48 8 6 2 6 31s42 23 56 0 56-29 56 0-42 23-56 0Z" />
          </svg>
        </div>
      ) : (
        <div className="story-photo" style={{
          width: '100%', height: '100%', overflow: 'hidden', borderRadius: 2, background: '#1B1A18',
          border: '1px solid rgba(255,255,255,0.14)', boxShadow: ring,
          transform: crop?.flip ? 'scaleX(-1)' : undefined,
        }}>
          {person.photoUrl
            ? <img src={person.photoUrl} alt="" draggable={false} style={{
                width: '100%', height: '100%', objectFit: 'cover',
                ...(crop && { objectPosition: focus, transformOrigin: focus, transform: `scale(${crop.zoom})` }),
              }} />
            : <Silhouette female={person.gender === 'female'} />}
        </div>
      )}
      <div style={{
        position: 'absolute', top: '100%', left: '50%', transform: 'translateX(-50%)', marginTop: knot ? -26 : 7, width: 'var(--story-label, 150px)',
        textAlign: 'center', fontSize: 'var(--story-name, 11px)', lineHeight: 1.25, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#B9B2A6',
        pointerEvents: 'none',
      }}>
        {/* Backed, so a line passing behind never strikes through the name. */}
        <span style={{ background: '#0B0A09', padding: '1px 3px', boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone' }}>{first}{rest.length > 0 && <span className={knot ? undefined : 'story-surname'}> {rest.join(' ')}</span>}</span>
      </div>
    </div>
  )
}

function StoryCardNode({ data, selected }: NodeProps) {
  const { person, knot, crop } = data as StoryNodeData
  return <StoryPortrait person={person} knot={knot} crop={crop} selected={selected} />
}

export default memo(StoryCardNode)
