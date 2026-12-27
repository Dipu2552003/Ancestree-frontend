'use client'

// Landing page (public) — a wordless exploration of one great family tree,
// ending in search.
//
//   foot    The camera starts at the base of a trunk of twisting light strands,
//           roots spreading into a pool of light below, looking up.
//   ascend  It spirals up around the trunk; each fork (a person) splits into
//           two parents, strands thinning and warming gold → terracotta.
//   crest   It rises above the canopy while light keeps climbing the strands.
//   land    It glides out to the whole tree turning slowly behind the search.
//
// Hand-rolled perspective projection on one 2D <canvas> (no 3D library):
// ~520 branches as ~600 strands × 12 samples, ~380 dust motes, ~150 pulses.
// Search queries PUBLIC family trees (no auth, name-only on the backend).

import { useState, useEffect, useRef, useCallback, useSyncExternalStore, Fragment } from 'react'
import { useRouter } from '@/hooks/useAppRouter'
import {
  motion, AnimatePresence, useReducedMotion, useScroll, useSpring, useTransform, useMotionValue,
  useMotionValueEvent, type MotionValue,
} from 'framer-motion'
import { IconSearch, IconArrowRight, IconBinaryTree2, IconSun, IconMoon, IconRefresh, IconChevronDown, IconCube3dSphere } from '@tabler/icons-react'
import { publicFamilyGraphUrl, publicTreeGraphUrl } from '@/lib/familyGraph'
import { useGraphStore } from '@/store/graphStore'
import { useElapsedSeconds } from '@/hooks/useElapsedSeconds'
import { api, getToken } from '@/lib/api'
import type { SearchResult, FamilySearchResult } from '@/lib/api'
import Link from 'next/link'

const EASE = [0.22, 1, 0.36, 1] as const
const SUGGESTIONS = ['Maharana Pratap', 'Gandhi', 'Khandelwal']   // name-only search

// Scroll timeline (fraction of the stage section).
const LAND: [number, number] = [0.89, 0.96]              // search page fades in as the camera settles

// ── 3D tree ─────────────────────────────────────────────────────────────────
type V3 = [number, number, number]
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const norm = (a: V3): V3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l] }

const DEPTH = 9
const S = 12                                             // samples per branch curve

// A branch is a bundle of twisting strands; strands thin out generation by generation.
interface Seg    { level: number; pts: Float32Array; kids: number[]; len: number }
interface Strand { level: number; pts: Float32Array; bright: number }

// Seeded PRNG so the tree is the same every visit.
function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function basis(d: V3): [V3, V3] {
  const ref: V3 = Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]
  const u = norm(cross(d, ref))
  return [u, cross(d, u)]
}

// World is z-up: the tree rises from the origin, roots reach below it.
function buildTree() {
  const rnd = mulberry32(11)
  const bend = mulberry32(23)            // separate stream: bends don't change the tree's shape
  const segs: Seg[] = []
  const grow = (P: V3, din: V3, d: V3, len: number, level: number, maxLevel: number, spread: number, decay: number): number => {
    const Q = add(P, mul(d, len))
    // gentle, irregular bends so no branch is a clean arc
    const [bu, bv] = basis(d)
    const kink = (k: number) => add(mul(bu, (bend() - 0.5) * len * k), mul(bv, (bend() - 0.5) * len * k))
    const c1 = add(add(P, mul(din, len * 0.45)), kink(0.28)), c2 = add(sub(Q, mul(d, len * 0.35)), kink(0.22))
    const pts = new Float32Array(S * 3)
    for (let s = 0; s < S; s++) {
      const t = s / (S - 1), u = 1 - t
      const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, e = t * t * t
      for (let k = 0; k < 3; k++) pts[s * 3 + k] = a * P[k] + b * c1[k] + c * c2[k] + e * Q[k]
    }
    const idx = segs.push({ level, pts, kids: [], len }) - 1
    if (level < maxLevel) {
      // every person forks into their two parents, opposite each other
      const [u, v] = basis(d)
      const phi = rnd() * Math.PI * 2
      for (const k of [0, 1]) {
        const a = phi + k * Math.PI + (rnd() - 0.5) * 0.6
        const th = spread + rnd() * 0.22
        const off = add(mul(u, Math.cos(a)), mul(v, Math.sin(a)))
        const nd = norm(add(mul(d, Math.cos(th)), mul(off, Math.sin(th))))
        segs[idx].kids.push(grow(Q, d, nd, len * (decay + rnd() * 0.06), level + 1, maxLevel, spread, decay))
      }
    }
    return idx
  }
  const up: V3 = [0, 0, 1], down: V3 = [0, 0, -1]
  grow([0, 0, 0], up, up, 340, 0, DEPTH - 1, 0.36, 0.78)
  const crown = segs.length
  // roots: shallow, wide, few
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + 0.4
    const d = norm([Math.cos(a), Math.sin(a), -1.1])
    grow([0, 0, 0], down, d, 130, 1, 4, 0.6, 0.72)
  }

  // Twist each branch into a loose bundle of strands. Everything is uneven on
  // purpose — spacing, thickness, twist, wobble, brightness — and the strands
  // draw together where they meet a person, like fibres gathering into a knot.
  const srnd = mulberry32(31)
  const strands: Strand[] = []
  segs.forEach(sg => {
    const p = sg.pts
    const n = Math.max(1, 6 - sg.level)
    const P: V3 = [p[0], p[1], p[2]], Q: V3 = [p[(S - 1) * 3], p[(S - 1) * 3 + 1], p[(S - 1) * 3 + 2]]
    const [u, v] = basis(norm(sub(Q, P)))
    const br = n === 1 ? 0 : 13 * 0.8 ** sg.level
    const dir = srnd() < 0.5 ? -1 : 1
    for (let k = 0; k < n; k++) {
      const phase = (k / n) * Math.PI * 2 + (srnd() - 0.5) * 1.1
      const twist = dir * (0.8 + srnd() * 1.6)
      const rk = br * (0.55 + srnd() * 0.7)
      const wob = srnd() * Math.PI * 2, wobA = 0.15 + srnd() * 0.35, wobF = 4 + srnd() * 5
      const pts = new Float32Array(S * 3)
      for (let s = 0; s < S; s++) {
        const t = s / (S - 1)
        const th = phase + t * twist
        const r = rk * (0.25 + 0.75 * Math.sin(Math.PI * t) ** 0.8) * (1 + wobA * Math.sin(t * wobF + wob))
        for (let j = 0; j < 3; j++) pts[s * 3 + j] = p[s * 3 + j] + (u[j] * Math.cos(th) + v[j] * Math.sin(th)) * r
      }
      strands.push({ level: sg.level, pts, bright: n === 1 ? 0.8 + srnd() * 0.2 : 0.45 + srnd() * 0.55 })
    }
  })
  return { segs, crown, strands }
}

// ── Camera keyframes: wide establishing shot → in to the foot of the trunk →
//    spiral up through the branches → crest the canopy → glide out to the
//    landing shot. ──────────────────────────────────────────────────────────
//              p     dist  camZ  lookZ  angle
const KEYS = [
  [0.00, 2250,  220,  420, -0.5],
  [0.14,  950,  140,  480,  0.45],
  [0.30,  420,  380,  560,  1.3],
  [0.50,  700,  930,  840,  2.5],
  [0.72,  980, 1520,  900,  3.4],
  [0.92, 1700,  900,  760,  4.3],
]
const catmull = (a: number, b: number, c: number, d: number, t: number) =>
  0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t)
function cameraAt(p: number): number[] {
  const last = KEYS.length - 1
  if (p >= KEYS[last][0]) return KEYS[last].slice(1)
  let i = 0
  while (i < last - 1 && p >= KEYS[i + 1][0]) i++
  const t = Math.max(0, (p - KEYS[i][0]) / (KEYS[i + 1][0] - KEYS[i][0]))
  const k0 = KEYS[Math.max(0, i - 1)], k1 = KEYS[i], k2 = KEYS[i + 1], k3 = KEYS[Math.min(last, i + 2)]
  return [1, 2, 3, 4].map(j => catmull(k0[j], k1[j], k2[j], k3[j], t))
}

// ── Small helpers ───────────────────────────────────────────────────────────
const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
type RGB = [number, number, number]
const rgba = (c: RGB, a: number) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`
const mixRGB = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
const INK_LIGHT: RGB = [107, 93, 79]
// Colour grade by generation: gold → amber → saffron → terracotta, warmer the further back.
const GRADE: RGB[] = [[246, 226, 188], [238, 192, 128], [232, 152, 88], [214, 112, 92]]
const LEVEL_RGB: RGB[] = Array.from({ length: DEPTH }, (_, l) => {
  const t = (l / (DEPTH - 1)) * (GRADE.length - 1), i = Math.min(GRADE.length - 2, Math.floor(t)), r = t - i
  return mixRGB(GRADE[i], GRADE[i + 1], r)
})

function glowSprite(): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  grad.addColorStop(0, 'rgba(255,248,232,1)')
  grad.addColorStop(0.22, 'rgba(255,226,180,0.55)')
  grad.addColorStop(1, 'rgba(255,214,160,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 64, 64)
  return c
}

// ── The canvas piece ────────────────────────────────────────────────────────
function TreeCanvas({ progress, isDark, focused, reduced }: {
  progress: MotionValue<number>; isDark: boolean; focused: boolean; reduced: boolean
}) {
  const ref  = useRef<HTMLCanvasElement>(null)
  const live = useRef({ isDark, focused })
  useEffect(() => { live.current = { isDark, focused } }, [isDark, focused])

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')!
    const { segs, crown, strands } = buildTree()
    const glow = glowSprite()
    const rnd = mulberry32(5)

    const DUST = 380
    const dust = new Float32Array(DUST * 3)
    for (let i = 0; i < DUST; i++) {
      dust[i * 3] = (rnd() - 0.5) * 2600; dust[i * 3 + 1] = (rnd() - 0.5) * 2600; dust[i * 3 + 2] = -200 + rnd() * 1900
    }
    // far, out-of-focus lights all around for depth
    const BOKEH = 50
    const bokeh = new Float32Array(BOKEH * 4)
    for (let i = 0; i < BOKEH; i++) {
      const a = rnd() * Math.PI * 2, r = 2600 + rnd() * 2600
      bokeh[i * 4] = Math.cos(a) * r; bokeh[i * 4 + 1] = Math.sin(a) * r
      bokeh[i * 4 + 2] = -600 + rnd() * 3000; bokeh[i * 4 + 3] = rnd()
    }
    // light flowing up the tree: pulses start at the trunk and climb outward
    const pulses = Array.from({ length: 150 }, () => ({ seg: (rnd() * crown) | 0, t: rnd() }))

    let vw = 0, vh = 0, raf = 0, last = performance.now()
    const born = performance.now()                       // the tree grows from a seed on load
    const mouse = { x: 0, y: 0, tx: 0, ty: 0 }
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      vw = canvas.clientWidth; vh = canvas.clientHeight
      canvas.width = vw * dpr; canvas.height = vh * dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    const onMove = (e: PointerEvent) => { mouse.tx = e.clientX / window.innerWidth * 2 - 1; mouse.ty = e.clientY / window.innerHeight * 2 - 1 }
    resize()
    window.addEventListener('resize', resize)
    window.addEventListener('pointermove', onMove)

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      const dt = Math.min(0.05, (now - last) / 1000); last = now
      const p = reduced ? 1 : progress.get()
      const { isDark: dark, focused: foc } = live.current
      mouse.x += (mouse.tx - mouse.x) * 0.05; mouse.y += (mouse.ty - mouse.y) * 0.05

      const L = dark ? 0 : clamp01((p - 0.86) / 0.08)       // dark exploration → light-theme landing
      // growth on load: trunk first, then each generation unfurls (~3.6s)
      const growT = reduced ? 1 : clamp01((now - born) / 3600)
      const grownAt = (level: number) => (level / DEPTH) * 0.72   // start of a generation's growth
      const GROW = 0.28
      const glowMode = L < 0.5
      const cx = vw / 2, cy = vh / 2

      // ── camera ──
      const [D, camZ, lookZ, ang] = cameraAt(p)
      const a = ang + 0.6 + now * 0.00006 + mouse.x * 0.18
      const C: V3 = [Math.sin(a) * D, -Math.cos(a) * D, camZ - mouse.y * 60]
      const F = norm(sub([0, 0, lookZ], C))
      const R = norm(cross(F, [0, 0, 1])), U = cross(R, F)
      const focal = Math.min(vw, vh) * 1.02
      const proj = (x: number, y: number, z: number): [number, number, number] | null => {
        const dx = x - C[0], dy = y - C[1], dz = z - C[2]
        const zc = dx * F[0] + dy * F[1] + dz * F[2]
        if (zc < 8) return null
        return [cx + (dx * R[0] + dy * R[1] + dz * R[2]) / zc * focal, cy - (dx * U[0] + dy * U[1] + dz * U[2]) / zc * focal, zc]
      }
      const fogOf = (z: number) => clamp01(1 - z / 4200) ** 1.1 * clamp01((z - 10) / 50)

      // ── background ──
      ctx.globalCompositeOperation = 'source-over'
      ctx.fillStyle = rgba(mixRGB([7, 6, 5], [248, 244, 238], L), 1)
      ctx.fillRect(0, 0, vw, vh)
      if (glowMode) {
        const v = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(vw, vh) * 0.75)
        v.addColorStop(0, `rgba(64,44,26,${0.45 * (1 - L * 2)})`)
        v.addColorStop(1, 'rgba(64,44,26,0)')
        ctx.fillStyle = v
        ctx.fillRect(0, 0, vw, vh)
      }

      const treeA = (p >= 0.9 && foc ? 0.45 : 1) * (1 - L * 0.35)
      ctx.globalCompositeOperation = glowMode ? 'lighter' : 'source-over'
      ctx.lineCap = 'round'

      // ── bokeh + dust ──
      if (glowMode) {
        for (let i = 0; i < BOKEH; i++) {
          const q = proj(bokeh[i * 4], bokeh[i * 4 + 1], bokeh[i * 4 + 2])
          if (!q) continue
          const sz = Math.min(240, Math.max(12, focal * 90 / q[2]))
          ctx.globalAlpha = (0.05 + bokeh[i * 4 + 3] * 0.1) * (1 - L * 2)
          ctx.drawImage(glow, q[0] - sz / 2, q[1] - sz / 2, sz, sz)
        }
        ctx.globalAlpha = 1
      }
      const dustCol = mixRGB(LEVEL_RGB[0], INK_LIGHT, L)
      for (let i = 0; i < DUST; i++) {
        const q = proj(dust[i * 3], dust[i * 3 + 1], dust[i * 3 + 2] + Math.sin(now * 0.0003 + i) * 12)
        if (!q) continue
        ctx.fillStyle = rgba(dustCol, fogOf(q[2]) * 0.6 * treeA)
        const r = Math.min(3.5, Math.max(0.6, 1.6 * focal / q[2]))
        ctx.fillRect(q[0] - r / 2, q[1] - r / 2, r, r)
      }

      // ── pool of light at the foot of the trunk ──
      const base = proj(0, 0, 0)
      if (base && glowMode) {
        // starts as the seed the tree grows from, settles into a soft pool
        const sz = Math.min(900, focal * (520 + (1 - growT) * 300) / base[2])
        ctx.globalAlpha = (0.32 + (1 - growT) * 0.5) * treeA
        ctx.drawImage(glow, base[0] - sz / 2, base[1] - sz * 0.22, sz, sz * 0.44)
        ctx.globalAlpha = 1
      }

      // ── strands ──
      for (const st of strands) {
        const grown = clamp01((growT - grownAt(st.level)) / GROW)
        if (grown <= 0) continue
        const pts = st.pts
        const mid = proj(pts[18], pts[19], pts[20])
        const zMid = mid ? mid[2] : 80
        const fog = fogOf(zMid)
        if (fog <= 0.01) continue
        const reach = grown * (S - 1), whole = Math.floor(reach), frac = reach - whole
        ctx.beginPath()
        let pen = false, px = 0, py = 0
        for (let s = 0; s <= whole; s++) {
          const q = proj(pts[s * 3], pts[s * 3 + 1], pts[s * 3 + 2])
          if (!q) { pen = false; continue }
          if (pen) ctx.lineTo(q[0], q[1]); else { ctx.moveTo(q[0], q[1]); pen = true }
          px = q[0]; py = q[1]
        }
        if (pen && whole < S - 1 && frac > 0) {            // the growing tip
          const q = proj(pts[(whole + 1) * 3], pts[(whole + 1) * 3 + 1], pts[(whole + 1) * 3 + 2])
          if (q) ctx.lineTo(lerp(px, q[0], frac), lerp(py, q[1], frac))
        }
        const col = mixRGB(LEVEL_RGB[st.level], INK_LIGHT, L)
        const near = glowMode && zMid < 380                  // a touch of glow on the nearest strands only
        if (near) { ctx.shadowColor = rgba(col, 0.55); ctx.shadowBlur = Math.min(10, 2500 / zMid) }
        ctx.strokeStyle = rgba(col, Math.min(1, fog * (glowMode ? 0.62 : 0.55) * st.bright * treeA))
        ctx.lineWidth = Math.min(3.5, Math.max(0.4, 1.8 * 0.84 ** st.level * focal / zMid))
        ctx.stroke()
        if (near) ctx.shadowBlur = 0
      }

      // ── people: an orb at every fork ──
      for (let si = 0; si < crown; si++) {
        const sg = segs[si]
        if (!sg.kids.length) continue
        const pts = sg.pts
        const q = proj(pts[(S - 1) * 3], pts[(S - 1) * 3 + 1], pts[(S - 1) * 3 + 2])
        if (!q) continue
        const fog = fogOf(q[2]) * treeA * clamp01((growT - grownAt(sg.level) - GROW * 0.85) / 0.05)
        if (fog <= 0.01) continue
        const core = Math.max(0.7, 4.5 * 0.84 ** sg.level * focal / q[2])
        if (glowMode) {
          const sz = Math.min(64, core * 5.5)
          ctx.globalAlpha = fog
          ctx.drawImage(glow, q[0] - sz / 2, q[1] - sz / 2, sz, sz)
          ctx.globalAlpha = 1
          ctx.fillStyle = rgba([255, 248, 236], fog)
        } else ctx.fillStyle = rgba(INK_LIGHT, fog * 0.75)
        ctx.beginPath(); ctx.arc(q[0], q[1], Math.min(5, core), 0, Math.PI * 2); ctx.fill()
      }

      // ── light climbing the tree (once it has grown) ──
      if (!reduced && growT > 0.7) {
        const flowA = clamp01((growT - 0.7) / 0.3)
        for (const pu of pulses) {
          const sg = segs[pu.seg]
          pu.t += dt * 0.45 * (foc ? 1.8 : 1) * 260 / sg.len
          if (pu.t >= 1) {
            pu.t -= 1
            pu.seg = sg.kids.length ? sg.kids[(rnd() * 2) | 0] : (rnd() * 7) | 0   // leaves → back near the trunk
          }
          const ps = segs[pu.seg].pts, fs = pu.t * (S - 1), i = Math.min(S - 2, Math.floor(fs)), r = fs - i
          const q = proj(lerp(ps[i * 3], ps[i * 3 + 3], r), lerp(ps[i * 3 + 1], ps[i * 3 + 4], r), lerp(ps[i * 3 + 2], ps[i * 3 + 5], r))
          if (!q) continue
          const fog = fogOf(q[2]) * treeA * flowA * 0.85
          const sz = Math.min(28, Math.max(2, 700 / q[2]))
          if (glowMode) { ctx.globalAlpha = fog; ctx.drawImage(glow, q[0] - sz / 2, q[1] - sz / 2, sz, sz); ctx.globalAlpha = 1 }
          else { ctx.fillStyle = rgba(INK_LIGHT, fog * 0.8); ctx.beginPath(); ctx.arc(q[0], q[1], Math.max(1, sz / 10), 0, Math.PI * 2); ctx.fill() }
        }
      }
      ctx.globalCompositeOperation = 'source-over'
    }
    raf = requestAnimationFrame(frame)

    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
      window.removeEventListener('pointermove', onMove)
    }
  }, [progress, reduced])

  return <canvas ref={ref} className="st-canvas" aria-hidden />
}

// ── Search helpers ──────────────────────────────────────────────────────────
function initial(name: string): string {
  return name.trim().charAt(0).toUpperCase() || '?'
}

function metaLine(r: SearchResult): string {
  return [
    r.father_name ? `child of ${r.father_name.split(' ')[0]}` : null,
    r.native_village ?? r.current_city,
    r.birth_year ? `b. ${r.birth_year}` : null,
  ].filter(Boolean).join(' · ')
}

function groupByFamily(results: SearchResult[]): [string, SearchResult[]][] {
  const map = new Map<string, SearchResult[]>()
  for (const r of results) {
    const key = r.family_name || 'Unnamed family'
    map.set(key, [...(map.get(key) ?? []), r])
  }
  return [...map.entries()]
}

function useTypewriter(words: string[], active: boolean): string {
  const [text, setText] = useState('')
  useEffect(() => {
    if (!active) return
    let wordIndex = 0, charIndex = 0, deleting = false
    let timer: ReturnType<typeof setTimeout>
    const step = () => {
      const word = words[wordIndex]
      if (!deleting) {
        charIndex++
        setText(word.slice(0, charIndex))
        if (charIndex === word.length) { deleting = true; timer = setTimeout(step, 1600); return }
        timer = setTimeout(step, 95)
      } else {
        charIndex--
        setText(word.slice(0, charIndex))
        if (charIndex === 0) { deleting = false; wordIndex = (wordIndex + 1) % words.length; timer = setTimeout(step, 350); return }
        timer = setTimeout(step, 45)
      }
    }
    timer = setTimeout(step, 500)
    return () => clearTimeout(timer)
  }, [words, active])
  return text
}

// Signing in or out in another tab updates this one too.
const onSessionChange = (cb: () => void) => {
  window.addEventListener('storage', cb)
  return () => window.removeEventListener('storage', cb)
}

export default function Landing() {
  const signedIn = useSyncExternalStore(onSessionChange, () => !!getToken(), () => false)
  const router = useRouter()
  const reduceMotion = !!useReducedMotion()
  const [query,   setQuery]   = useState('')
  const [results, setResults] = useState<SearchResult[]>([])
  const [families, setFamilies] = useState<FamilySearchResult[]>([])
  const [loading, setLoading] = useState(false)
  const [focused, setFocused] = useState(false)
  const [touched, setTouched] = useState(false)
  const [active,  setActive]  = useState(-1)
  const [searchError, setSearchError] = useState(false)
  const [failCount,   setFailCount]   = useState(0)
  const [atEnd,   setAtEnd]   = useState(false)
  const [darkBg,  setDarkBg]  = useState(true)
  const boxRef   = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const storyRef = useRef<HTMLElement>(null)
  const seconds  = useElapsedSeconds(loading)
  const { isDark, setIsDark } = useGraphStore()

  // Scroll → spring (smooth scrub, and keeps framer on its JS path).
  const { scrollYProgress } = useScroll({ target: storyRef, offset: ['start start', 'end end'] })
  const spring = useSpring(scrollYProgress, { stiffness: 200, damping: 36, restDelta: 0.0005 })
  const finished = useMotionValue(1)
  const progress = reduceMotion ? finished : spring
  useMotionValueEvent(spring, 'change', v => { setAtEnd(v > 0.93); setDarkBg(v < 0.9) })
  const ready = reduceMotion || atEnd
  const headerOnDark = !reduceMotion && darkBg

  const landOp  = useTransform(progress, LAND, [0, 1])
  const landY   = useTransform(progress, LAND, [24, 0])
  const cueHide   = useTransform(progress, [0, 0.03], [1, 0])
  const introHide = useTransform(progress, [0, 0.07], [1, 0])
  const introY    = useTransform(progress, [0, 0.07], [0, -30])
  const rail    = useTransform(progress, [0, 1], [0, 1])

  const typed = useTypewriter(SUGGESTIONS, query.length === 0)

  // Backend returns [] under 2 chars; a thrown error = backend unreachable.
  const runSearch = useCallback((raw: string) => {
    const trimmed = raw.trim()
    if (trimmed.length < 2) { setResults([]); setFamilies([]); setLoading(false); setSearchError(false); return }
    setLoading(true)
    setSearchError(false)
    // People and whole families in parallel. Family search failing on its own
    // just hides that section — people search decides the error state.
    Promise.all([
      api.search.publicPersons(trimmed),
      api.search.families(trimmed).catch(() => ({ results: [] as FamilySearchResult[] })),
    ])
      .then(([people, fams]) => { setResults(people.results); setFamilies(fams.results); setActive(-1); setFailCount(0) })
      .catch(() => { setResults([]); setFamilies([]); setSearchError(true); setFailCount(c => c + 1) })
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    const id = setTimeout(() => runSearch(query), 280)
    return () => clearTimeout(id)
  }, [query, runSearch])

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setFocused(false)
    }
    document.addEventListener('mousedown', onOutside)
    return () => document.removeEventListener('mousedown', onOutside)
  }, [])

  // Jump to the end of the flight (where the search lives) and focus it.
  const goToSearch = useCallback(() => {
    const s = storyRef.current
    if (!ready && s) {
      window.scrollTo({ top: s.offsetTop + s.offsetHeight - window.innerHeight, behavior: reduceMotion ? 'auto' : 'smooth' })
      setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 1000)
    } else inputRef.current?.focus({ preventScroll: true })
  }, [ready, reduceMotion])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable)
      if ((e.key === '/' && !typing) || (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey))) {
        e.preventDefault()
        goToSearch()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [goToSearch])

  const groups = groupByFamily(results)
  const flat   = groups.flatMap(([, items]) => items)
  // Keyboard order = visual order: families first, then people.
  const optionHrefs = [...families.map(f => `/t/${f.id}`), ...flat.map(p => `/p/${p.id}`)]
  const showResults = ready && focused && query.trim().length >= 2

  const onInputKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') { setFocused(false); inputRef.current?.blur(); return }
    if (!showResults || optionHrefs.length === 0) return
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(i => (i + 1) % optionHrefs.length) }
    if (e.key === 'ArrowUp')   { e.preventDefault(); setActive(i => (i <= 0 ? optionHrefs.length - 1 : i - 1)) }
    if (e.key === 'Enter') {
      const href = optionHrefs[active >= 0 ? active : 0]
      if (href) router.push(href)
    }
  }

  const vars = (isDark ? {
    '--lp-paper': '#0B0A09', '--lp-paper-rgb': '11 10 9', '--lp-card': '#14120F', '--lp-ink': '#EDE8E3', '--lp-muted': '#A6998A',
    '--lp-rule': 'rgba(197,180,157,0.22)', '--lp-accent': '#E3C9A0', '--lp-thumb': '#2A2620',
    '--lp-edge': 'rgba(243,227,195,0.45)', '--lp-glow': '0 0 0 1px rgba(243,227,195,.06), 0 0 60px rgba(243,227,195,.14)',
    '--lp-cta-bg': '#EDE8E3', '--lp-cta-ink': '#0B0A09',
  } : {
    '--lp-paper': '#F8F4EE', '--lp-paper-rgb': '248 244 238', '--lp-card': '#FFFFFF', '--lp-ink': '#252525', '--lp-muted': '#6B6052',
    '--lp-rule': 'rgba(107,93,79,0.22)', '--lp-accent': '#7A6D69', '--lp-thumb': '#EFE9DF',
    '--lp-edge': 'rgba(107,93,79,0.28)', '--lp-glow': '0 18px 40px -18px rgba(0,0,0,.28)',
    '--lp-cta-bg': '#252525', '--lp-cta-ink': '#F8F4EE',
  }) as React.CSSProperties

  let optIndex = -1

  return (
    <main className="lp" style={vars}>
      <style>{CSS}</style>

      <header className={`lp-header${headerOnDark ? ' on-dark' : ''}`}>
        <Link href="/" className="lp-brand">
          <span className="lp-mark"><IconBinaryTree2 size={16} strokeWidth={2.2} /></span>
          Ancestree
        </Link>
        <nav className="lp-nav">
          <button className="lp-icon-btn" onClick={goToSearch} aria-label="Search family trees"><IconSearch size={16} /></button>
          <button className="lp-icon-btn" onClick={() => setIsDark(!isDark)} aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}>
            {isDark ? <IconSun size={16} /> : <IconMoon size={16} />}
          </button>
          <Link href="/community" className="lp-link lp-hide-sm">Communities</Link>
          {signedIn ? (
            <Link href="/graph" className="lp-cta lp-cta-sm">My tree</Link>
          ) : (<>
            <Link href="/login" className="lp-link">Sign in</Link>
            <Link href="/signup" className="lp-cta lp-cta-sm">Sign up</Link>
          </>)}
        </nav>
      </header>

      <section ref={storyRef} className={`st${reduceMotion ? ' is-reduced' : ''}`} aria-label="Ancestree — search family trees">
        <div className="st-stage">
          <TreeCanvas progress={progress} isDark={isDark} focused={focused} reduced={reduceMotion} />

          {/* ── landing: revealed as the camera settles on the whole tree ── */}
          <motion.div className={`lp-land${ready ? ' is-ready' : ''}`} style={{ opacity: landOp, y: landY }}>
            <h1 className="lp-h1">Find your <em>family.</em></h1>
            <p className="lp-sub">Search any name across public family trees — or start your own.</p>

            <div ref={boxRef} className="lp-search">
              <label className={`lp-field${focused ? ' is-focused' : ''}`}>
                <IconSearch size={20} className="lp-field-icon" aria-hidden />
                <input
                  ref={inputRef}
                  value={query}
                  onChange={e => { setQuery(e.target.value); setTouched(true) }}
                  onFocus={() => setFocused(true)}
                  onKeyDown={onInputKey}
                  placeholder={query.length === 0 ? typed : ''}
                  aria-label="Search public family trees by name"
                  role="combobox"
                  aria-expanded={showResults}
                  aria-controls="lp-results"
                  aria-autocomplete="list"
                  aria-activedescendant={active >= 0 ? `lp-opt-${active}` : undefined}
                  autoComplete="off"
                  spellCheck={false}
                  tabIndex={ready ? 0 : -1}
                />
                {loading ? <span className="lp-pulse" aria-hidden /> : !focused && <kbd className="lp-kbd" aria-hidden>/</kbd>}
              </label>

              <AnimatePresence>
                {showResults && (
                  <motion.div
                    key="results" className="lp-results-wrap"
                    initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.12 } }}
                  >
                    <svg className="lp-roots" viewBox="0 0 600 40" preserveAspectRatio="none" aria-hidden>
                      {['M300 0 V12 Q300 20 290 20 H100 Q90 20 90 28 V40', 'M300 0 V40', 'M300 0 V12 Q300 20 310 20 H500 Q510 20 510 28 V40'].map((d, i) => (
                        <motion.path
                          key={d} d={d} fill="none" stroke="var(--lp-accent)" strokeWidth={1.2} vectorEffect="non-scaling-stroke"
                          initial={{ pathLength: 0 }} animate={{ pathLength: 1 }}
                          transition={{ duration: reduceMotion ? 0 : 0.45, ease: EASE, delay: i * 0.05 }}
                        />
                      ))}
                    </svg>
                    <motion.div
                      className="lp-results" id="lp-results" role="listbox" aria-label="Search results"
                      initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.25, ease: EASE, delay: reduceMotion ? 0 : 0.28 }}
                    >
                      {optionHrefs.length > 0 ? (<>
                        {families.length > 0 && (
                          <div className="lp-group" role="presentation">Families</div>
                        )}
                        {families.map(f => {
                          optIndex++
                          const i = optIndex
                          return (
                            <div
                              key={f.id} id={`lp-opt-${i}`} role="option" aria-selected={i === active}
                              className={`lp-opt${i === active ? ' is-active' : ''}`}
                              onMouseEnter={() => setActive(i)}
                              onClick={() => router.push(`/t/${f.id}`)}
                            >
                              <span className="lp-thumb lp-thumb-tree"><IconBinaryTree2 size={18} aria-hidden /></span>
                              <span className="lp-opt-text">
                                <span className="lp-opt-name">{f.name}</span>
                                <span className="lp-opt-meta">
                                  {f.kind === 'project' ? 'Public tree' : 'Family tree'} · {f.people} {f.people === 1 ? 'person' : 'people'}
                                  {f.kind === 'project' && f.contributors > 0 ? ` · ${f.contributors} ${f.contributors === 1 ? 'contributor' : 'contributors'}` : ''}
                                </span>
                              </span>
                              <a
                                className="lp-opt-3d"
                                href={publicTreeGraphUrl(f.id)}
                                target="_blank" rel="noopener noreferrer"
                                onClick={e => e.stopPropagation()}
                                aria-label={`View the ${f.name} tree in 3D`}
                                title="View this family tree in 3D"
                              >
                                <IconCube3dSphere size={14} aria-hidden /> 3D
                              </a>
                              <IconArrowRight size={15} className="lp-opt-arrow" aria-hidden />
                            </div>
                          )
                        })}
                        {groups.map(([family, items]) => (
                          <Fragment key={family}>
                            <div className="lp-group" role="presentation">{family}</div>
                            {items.map(r => {
                              optIndex++
                              const i = optIndex
                              return (
                                // A div, not a button: it holds the separate 3D link
                                // (no interactive content may nest inside a <button>).
                                // Keyboard selection runs through the combobox input.
                                <div
                                  key={r.id} id={`lp-opt-${i}`} role="option" aria-selected={i === active}
                                  className={`lp-opt${i === active ? ' is-active' : ''}`}
                                  onMouseEnter={() => setActive(i)}
                                  onClick={() => router.push(`/p/${r.id}`)}
                                >
                                  <span className="lp-thumb">
                                    {r.photo_url
                                      // eslint-disable-next-line @next/next/no-img-element
                                      ? <img src={r.photo_url} alt="" />
                                      : initial(r.full_name)}
                                  </span>
                                  <span className="lp-opt-text">
                                    <span className="lp-opt-name">{r.full_name}</span>
                                    <span className="lp-opt-meta">{metaLine(r) || 'Public tree'}</span>
                                  </span>
                                  <a
                                    className="lp-opt-3d"
                                    href={publicFamilyGraphUrl(r.id)}
                                    target="_blank" rel="noopener noreferrer"
                                    onClick={e => e.stopPropagation()}
                                    aria-label={`View ${r.full_name}'s family tree in 3D`}
                                    title="View this family tree in 3D"
                                  >
                                    <IconCube3dSphere size={14} aria-hidden /> 3D
                                  </a>
                                  <IconArrowRight size={15} className="lp-opt-arrow" aria-hidden />
                                </div>
                              )
                            })}
                          </Fragment>
                        ))}
                      </>) : loading ? (
                        <div className="lp-state">
                          <span className="lp-trace" aria-hidden><span /></span>
                          <p>Tracing roots…{seconds >= 5 && <span className="lp-secs"> {seconds}s — the archive is waking up</span>}</p>
                        </div>
                      ) : searchError ? (
                        <div className="lp-state">
                          {failCount >= 2 ? (
                            <p>The archive isn’t responding right now. Please try again in a little while.</p>
                          ) : (
                            <>
                              <p>Couldn’t reach the archive — it may be waking up.</p>
                              <button className="lp-cta lp-cta-sm" onClick={() => runSearch(query)}>
                                <IconRefresh size={14} strokeWidth={2.5} /> Try again
                              </button>
                            </>
                          )}
                        </div>
                      ) : touched ? (
                        <div className="lp-state">
                          <p>No record of <em>“{query.trim()}”</em> yet.</p>
                          <Link href="/signup" className="lp-textlink">Be the first to plant them <IconArrowRight size={14} /></Link>
                        </div>
                      ) : null}
                    </motion.div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <div className="lp-actions" style={{ visibility: showResults ? 'hidden' : 'visible' }}>
              <Link href={signedIn ? '/graph' : '/signup'} className="lp-cta">{signedIn ? 'Open my tree' : 'Start your tree'} <IconArrowRight size={16} /></Link>
              <Link href="/community" className="lp-textlink">Explore communities <IconArrowRight size={14} /></Link>
            </div>
          </motion.div>

          {/* ── entry title card: appears once the tree has grown, leaves on scroll ── */}
          {!reduceMotion && (
            <motion.div className="st-intro" style={{ opacity: introHide, y: introY }}>
              <motion.div
                initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 1.2, ease: EASE, delay: 2.4 }}
              >
                <p className="st-intro-eyebrow"><span /> A living family tree <span /></p>
                <p className="st-intro-title">Ancestree</p>
                <p className="st-intro-sub">Every family is a story that keeps growing. Scroll to explore yours.</p>
              </motion.div>
            </motion.div>
          )}

          <motion.button className="st-cue" style={{ opacity: cueHide }} onClick={goToSearch} aria-label="Skip to search">
            <IconChevronDown size={22} strokeWidth={1.5} />
          </motion.button>
          <div className="st-rail" aria-hidden><motion.span style={{ scaleY: rail }} /></div>
        </div>
      </section>

      <footer className="lp-footer">
        <span>© {new Date().getFullYear()} Ancestree</span>
        <nav>
          <Link href="/community">Communities</Link>
          {signedIn ? <Link href="/graph">My tree</Link> : (<>
            <Link href="/login">Sign in</Link>
            <Link href="/signup">Sign up</Link>
          </>)}
        </nav>
      </footer>
    </main>
  )
}

// ponytail: page-scoped stylesheet (keyframes, media queries, hover states);
// every selector is lp-/st- prefixed so nothing leaks into the app.
const CSS = `
.lp { --serif: var(--font-serif), Georgia, 'Times New Roman', serif; --st-ink: #EDE8E3;
  position: relative; background: var(--lp-paper); color: var(--lp-ink); overflow-x: clip; }
.lp em { font-style: italic; }

.lp-header { position: fixed; top: 0; left: 0; right: 0; z-index: 40; display: flex; align-items: center; justify-content: space-between;
  padding: 18px clamp(16px, 5vw, 56px); color: var(--lp-ink); transition: color .4s; }
.lp-header.on-dark { color: var(--st-ink); }
.lp-brand { display: inline-flex; align-items: center; gap: 10px; font-family: var(--serif); font-size: 21px; font-weight: 600;
  letter-spacing: -0.02em; color: inherit; text-decoration: none; }
.lp-mark { width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center; border: 1px solid currentColor; }
.lp-nav { display: flex; align-items: center; gap: 4px; }
.lp-link { font-size: 14px; font-weight: 500; color: inherit; text-decoration: none; padding: 8px 12px; border-radius: 999px;
  white-space: nowrap; opacity: .85; transition: opacity .15s, background .15s; }
.lp-link:hover { opacity: 1; background: rgba(127,115,100,.16); }
.lp-icon-btn { width: 36px; height: 36px; border-radius: 50%; display: grid; place-items: center; cursor: pointer;
  background: transparent; border: 1px solid rgba(127,115,100,.35); color: inherit; transition: background .15s; }
.lp-icon-btn:hover { background: rgba(127,115,100,.16); }
.lp-cta { display: inline-flex; align-items: center; gap: 8px; font-family: inherit; font-weight: 600; font-size: 15px; line-height: 1;
  padding: 14px 24px; border-radius: 999px; border: none; cursor: pointer; text-decoration: none; white-space: nowrap;
  background: var(--lp-cta-bg); color: var(--lp-cta-ink); transition: transform .2s, box-shadow .2s; }
.lp-cta:hover { transform: translateY(-1px); box-shadow: 0 8px 22px rgba(0,0,0,.18); }
.lp-cta-sm { padding: 10px 18px; font-size: 14px; }
.on-dark .lp-cta { background: var(--st-ink); color: #0B0A09; }
.lp-textlink { display: inline-flex; align-items: center; gap: 6px; font-weight: 600; font-size: 15px; color: var(--lp-ink);
  text-decoration: underline; text-decoration-color: var(--lp-rule); text-underline-offset: 5px; }
.lp-textlink:hover { text-decoration-color: var(--lp-ink); }

/* stage */
.st { position: relative; height: 520vh; }
.st.is-reduced { height: 100vh; height: 100dvh; }
.st-stage { position: sticky; top: 0; height: 100vh; height: 100dvh; }
.st-canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.st-intro { position: absolute; left: 0; right: 0; bottom: 11vh; z-index: 21; text-align: center; padding: 0 16px;
  color: #EDE8E3; pointer-events: none; }
.st-intro-eyebrow { display: inline-flex; align-items: center; gap: 12px; margin: 0 0 14px; font-size: 11.5px; font-weight: 600;
  letter-spacing: .22em; text-transform: uppercase; color: #C9B48F; }
.st-intro-eyebrow span { width: 26px; height: 1px; background: currentColor; opacity: .7; }
.st-intro-title { margin: 0 0 14px; font-family: var(--serif); font-weight: 500; font-size: clamp(52px, 8.4vw, 112px);
  line-height: .9; letter-spacing: -0.045em; text-shadow: 0 0 40px rgba(7,6,5,.9); }
.st-intro-sub { margin: 0 auto; max-width: 40ch; font-size: clamp(14px, 1.5vw, 16px); line-height: 1.6; color: #A8998A; }
.st-cue { position: absolute; left: 50%; bottom: 28px; transform: translateX(-50%); background: none; border: none; cursor: pointer;
  color: rgba(237,232,227,.7); animation: st-bob 2s ease-in-out infinite; z-index: 21; }
@keyframes st-bob { 50% { translate: 0 6px; } }
.st-rail { position: absolute; right: clamp(16px, 4vw, 40px); top: 50%; transform: translateY(-50%); width: 1px; height: 30vh;
  background: rgba(197,180,157,.16); z-index: 21; }
.st-rail span { position: absolute; inset: 0; background: #F3E3C3; transform-origin: top; box-shadow: 0 0 8px #F3E3C3; }

/* landing */
.lp-land { position: absolute; inset: 0; z-index: 30; display: flex; flex-direction: column; align-items: center; justify-content: center;
  text-align: center; padding: 0 16px; pointer-events: none; }
.lp-land.is-ready { pointer-events: auto; }
.lp-land::before { content: ''; position: absolute; left: 50%; top: 50%; width: min(900px, 120vw); height: 520px; transform: translate(-50%, -50%);
  background: radial-gradient(closest-side, rgb(var(--lp-paper-rgb) / .85), rgb(var(--lp-paper-rgb) / .5) 55%, transparent); z-index: -1; pointer-events: none; }
.lp-h1 { font-family: var(--serif); font-weight: 500; font-size: clamp(46px, 7.6vw, 100px); line-height: .95;
  letter-spacing: -0.04em; margin: 0 0 18px; }
.lp-h1 em { color: var(--lp-accent); }
.lp-sub { font-size: clamp(15px, 1.6vw, 17px); line-height: 1.6; color: var(--lp-muted); max-width: 44ch; margin: 0 0 34px; }

.lp-search { position: relative; width: 100%; max-width: 620px; text-align: left; }
.lp-field { display: flex; align-items: center; gap: 14px; height: 68px; padding: 0 22px; box-sizing: border-box;
  background: var(--lp-card); border: 1px solid var(--lp-edge); border-radius: 999px; cursor: text;
  box-shadow: var(--lp-glow); transition: border-color .2s, box-shadow .25s; }
.lp-field.is-focused { border-color: var(--lp-ink); box-shadow: 0 0 0 5px var(--lp-rule), var(--lp-glow); }
.lp-field-icon { color: var(--lp-muted); flex-shrink: 0; }
.lp-field.is-focused .lp-field-icon { color: var(--lp-ink); }
.lp-field input { flex: 1; min-width: 0; height: 100%; border: none; outline: none; background: transparent;
  font-family: var(--serif); font-size: 22px; color: var(--lp-ink); letter-spacing: -0.01em; }
.lp-field input::placeholder { color: var(--lp-muted); opacity: .7; font-style: italic; }
.lp-kbd { font: 500 12px/1 ui-monospace, monospace; color: var(--lp-muted); border: 1px solid var(--lp-rule);
  border-bottom-width: 2px; border-radius: 6px; padding: 4px 8px; }
.lp-pulse { width: 8px; height: 8px; border-radius: 50%; background: var(--lp-accent); animation: lp-pulse 1s ease-in-out infinite; }
@keyframes lp-pulse { 50% { opacity: .25; transform: scale(.7); } }
.lp-actions { display: flex; align-items: center; justify-content: center; gap: 24px; flex-wrap: wrap; margin-top: 32px; }

.lp-results-wrap { position: absolute; top: 68px; left: 0; right: 0; z-index: 2; }
.lp-roots { display: block; width: 100%; height: 40px; }
.lp-results { background: var(--lp-card); border: 1px solid var(--lp-rule); border-radius: 22px; overflow: hidden auto;
  max-height: max(180px, calc(50dvh - 120px)); box-shadow: 0 30px 60px -20px rgba(0,0,0,.4); padding: 6px; }
.lp-group { padding: 12px 14px 6px; font-size: 11px; font-weight: 600; letter-spacing: .16em; text-transform: uppercase; color: var(--lp-muted); }
.lp-opt { width: 100%; display: flex; align-items: center; gap: 14px; padding: 10px 12px; border: none; border-radius: 14px;
  background: transparent; cursor: pointer; text-align: left; font-family: inherit; color: var(--lp-ink); transition: background .12s; }
.lp-opt.is-active { background: var(--lp-rule); }
.lp-thumb { width: 40px; height: 40px; flex-shrink: 0; border-radius: 50%; background: var(--lp-thumb); border: 1px solid var(--lp-rule);
  display: grid; place-items: center; font-family: var(--serif); font-size: 17px; color: var(--lp-accent); overflow: hidden; }
.lp-thumb img { width: 100%; height: 100%; object-fit: cover; }
.lp-thumb-tree { border-radius: 12px; }
.lp-opt-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.lp-opt-name { font-family: var(--serif); font-size: 17px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.lp-opt-meta { font-size: 12.5px; color: var(--lp-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.lp-opt-3d { display: inline-flex; align-items: center; gap: 5px; flex-shrink: 0; padding: 5px 10px; border-radius: 999px;
  font-size: 12px; font-weight: 600; color: var(--lp-muted); text-decoration: none; border: 1px solid var(--lp-rule);
  transition: color .15s, border-color .15s, background .15s; }
.lp-opt-3d:hover, .lp-opt-3d:focus-visible { color: var(--lp-ink); border-color: var(--lp-ink); background: var(--lp-card); }
.lp-opt-arrow { color: var(--lp-muted); opacity: 0; transform: translateX(-4px); transition: opacity .15s, transform .15s; }
.lp-opt.is-active .lp-opt-arrow { opacity: 1; transform: none; }
.lp-state { padding: 26px 18px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 12px; }
.lp-state p { margin: 0; font-size: 15px; color: var(--lp-muted); line-height: 1.55; }
.lp-state em { font-family: var(--serif); }
.lp-secs { font-size: 12.5px; opacity: .8; }
.lp-trace { width: 120px; height: 1px; background: var(--lp-rule); overflow: hidden; }
.lp-trace span { display: block; width: 40%; height: 100%; background: var(--lp-accent); animation: lp-trace 1.4s ease-in-out infinite; }
@keyframes lp-trace { from { transform: translateX(-100%); } to { transform: translateX(260%); } }

.lp-footer { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap;
  padding: 24px clamp(16px, 5vw, 56px) 32px; border-top: 1px solid var(--lp-rule); font-size: 13px; color: var(--lp-muted); }
.lp-footer nav { display: flex; gap: 20px; }
.lp-footer a { color: var(--lp-muted); text-decoration: none; }
.lp-footer a:hover { color: var(--lp-ink); }

@media (max-width: 640px) {
  .lp-hide-sm { display: none; }
  .lp-link { padding: 8px 10px; }
  .lp-brand { font-size: 19px; }
  .lp-nav { gap: 2px; }
  .lp-icon-btn { width: 32px; height: 32px; }
  .st-rail { display: none; }
  .lp-field { height: 60px; padding: 0 18px; }
  .lp-field input { font-size: 19px; }
  .lp-results-wrap { top: 60px; }
}
@media (prefers-reduced-motion: reduce) {
  .lp-pulse, .lp-trace span, .st-cue { animation: none; }
}
`
