// What sits around a story map: faint streaks of light behind it, film grain
// over it, and the heading.

import type { CSSProperties } from 'react'

const GRAIN = `url("data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="220" height="220"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 0.75 0 0 0 0 0.75 0 0 0 0 0.78 0 0 0 1.1 -0.42"/></filter><rect width="220" height="220" filter="url(#n)"/></svg>',
)}")`

export function StoryBackdrop() {
  const fill: CSSProperties = { position: 'absolute', inset: 0, pointerEvents: 'none' }
  return (
    <>
      <svg aria-hidden="true" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice"
        style={{ ...fill, inset: '0 -8%', width: '116%', height: '100%' }}>
        <defs><filter id="story-soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="4" /></filter></defs>
        <g fill="none" stroke="#8FA6CC" strokeLinecap="round" filter="url(#story-soft)">
          <path d="M150 420L620 -40" strokeWidth="3" opacity="0.17" />
          <path d="M470 330L900 -60" strokeWidth="2" opacity="0.13" />
          <path d="M1010 560L1420 90L1640 -30" strokeWidth="4" opacity="0.16" />
          <path d="M1290 330L1640 250" strokeWidth="3" opacity="0.2" />
          <path d="M800 0C850 260 830 520 1010 690S1330 700 1460 560" strokeWidth="3" opacity="0.13" />
          <path d="M-20 700C240 610 330 760 610 860" strokeWidth="3" opacity="0.1" />
        </g>
      </svg>
      <div aria-hidden="true" style={{ ...fill, zIndex: 10, opacity: 0.12, backgroundImage: GRAIN }} />
    </>
  )
}

export function StoryTitle({ children }: { children: string }) {
  return <h1 className={children.length > 24 ? 'story-title story-title-long' : 'story-title'}>{children}</h1>
}
