// Story map — a public tree drawn where its owner placed each card, rather than
// in rows by generation. Pure functions: who is on the map, where new cards
// start, and how the family lines run between cards sitting anywhere.
//
// Lines always come from the recorded relationships. Moving a card, or showing
// someone twice, only changes the picture.

import type { Edge, Node } from '@xyflow/react'
import type { EdgeData, PersonData } from '@/types'
import { computeGenerations } from '@/lib/layouts/computeGenerations'

export const CARD_W = 96
export const CARD_H = 124
const STEP_X = 168
const STEP_Y = 260

/** x/y are the centre of the card. A person may have several cards. */
export interface StoryCard { id: string; personId: string; x: number; y: number; knot?: boolean; crop?: PhotoCrop }

/** The part of a photo to show: focus point in percent, magnification, mirrored or not. */
export interface PhotoCrop { x: number; y: number; zoom: number; flip?: boolean }

export interface StoryFamily { key: string; parents: string[]; kids: string[]; siblings?: boolean }

export interface StoryGraph {
  people: Map<string, PersonData>
  families: StoryFamily[]
  /** Everyone directly tied to a person (parents, partners, children). */
  relatives: Map<string, Set<string>>
}

const relOf = (e: Edge) => (e.data as unknown as EdgeData | undefined)?.relType

/**
 * The tree's people and families. A time-loop split stores one person as two
 * records (sameAsId); here they are one again, as in the 3D view.
 */
export function storyGraph(nodes: Node[], edges: Edge[]): StoryGraph {
  const ids = new Set(nodes.map(n => n.id))
  const alias = new Map<string, string>()
  for (const n of nodes) {
    const same = (n.data as { sameAsId?: string | null }).sameAsId
    if (same && same !== n.id && ids.has(same)) alias.set(n.id, same)
  }
  const real = (id: string) => alias.get(id) ?? id

  const people = new Map<string, PersonData>()
  for (const n of nodes) if (!alias.has(n.id)) people.set(n.id, n.data as unknown as PersonData)

  const parentsOf = new Map<string, Set<string>>()
  const couples = new Map<string, [string, string]>()
  const siblings: [string, string][] = []
  const pairKey = (a: string, b: string) => [a, b].sort().join('|')
  for (const e of edges) {
    const a = real(e.source), b = real(e.target), rel = relOf(e)
    if (a === b || !people.has(a) || !people.has(b)) continue
    if (rel === 'PARENT_OF') parentsOf.set(b, (parentsOf.get(b) ?? new Set()).add(a))
    else if (rel === 'SPOUSE_OF') couples.set(pairKey(a, b), [a, b])
    else if (rel === 'SIBLING_OF') siblings.push([a, b])
  }

  const families = new Map<string, StoryFamily>()
  const add = (parents: string[], kid?: string) => {
    const key = [...parents].sort().join('|')
    const family = families.get(key) ?? { key, parents, kids: [] }
    if (kid) family.kids.push(kid)
    families.set(key, family)
  }
  for (const [kid, set] of parentsOf) {
    let rest = [...set]
    // More than two recorded parents: keep the couple together, others separate.
    while (rest.length > 2) {
      const pair = rest.flatMap((a, i) => rest.slice(i + 1).map(b => [a, b])).find(([a, b]) => couples.has(pairKey(a, b)))
      const take = pair ?? rest.slice(0, 1)
      add(take, kid)
      rest = rest.filter(id => !take.includes(id))
    }
    if (rest.length) add(rest, kid)
  }
  for (const pair of couples.values()) add(pair)
  for (const [a, b] of siblings) {
    const shared = [...(parentsOf.get(a) ?? [])].some(p => parentsOf.get(b)?.has(p))
    if (!shared) families.set(`~${pairKey(a, b)}`, { key: `~${pairKey(a, b)}`, parents: [], kids: [a, b], siblings: true })
  }

  const relatives = new Map<string, Set<string>>([...people.keys()].map(id => [id, new Set<string>()]))
  const tie = (a: string, b: string) => { relatives.get(a)!.add(b); relatives.get(b)!.add(a) }
  for (const { parents, kids, siblings: sib } of families.values()) {
    if (parents.length === 2) tie(parents[0], parents[1])
    for (const k of kids) for (const p of parents) tie(p, k)
    if (sib) tie(kids[0], kids[1])
  }
  return { people, families: [...families.values()], relatives }
}

// ── Where cards start ───────────────────────────────────────────────────────

const newCard = (personId: string, x: number, y: number): StoryCard => ({ id: personId, personId, x, y })

/** A first arrangement for the owner to work from: rows by generation, everyone at once. */
export function startingCards(nodes: Node[], edges: Edge[], graph: StoryGraph): StoryCard[] {
  const rows = computeGenerations(nodes, edges)

  // Partners on the same row stay side by side, as one block.
  const block = new Map([...graph.people.keys()].map(id => [id, id]))
  const find = (id: string): string => { while (block.get(id) !== id) id = block.get(id)!; return id }
  for (const f of graph.families)
    if (f.parents.length === 2 && rows.get(f.parents[0]) === rows.get(f.parents[1]))
      block.set(find(f.parents[0]), find(f.parents[1]))
  const members = new Map<string, string[]>()
  for (const id of graph.people.keys()) members.set(find(id), [...(members.get(find(id)) ?? []), id])
  const byRow = new Map<number, string[]>()
  for (const b of members.keys()) byRow.set(rows.get(b) ?? 0, [...(byRow.get(rows.get(b) ?? 0) ?? []), b])
  const rowKeys = [...byRow.keys()].sort((a, b) => a - b)

  const x = new Map<string, number>()
  for (const r of rowKeys) {
    let at = 0
    for (const b of byRow.get(r)!) for (const id of members.get(b)!) { x.set(id, at); at += STEP_X }
  }

  // Pull each block towards its relatives in other rows, sweeping down then up.
  const wish = (id: string) => {
    const xs = [...graph.relatives.get(id)!].filter(o => rows.get(o) !== rows.get(id)).map(o => x.get(o)!)
    return xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : null
  }
  for (let sweep = 0; sweep < 14; sweep++) {
    for (const r of sweep % 2 ? [...rowKeys].reverse() : rowKeys) {
      const blocks = byRow.get(r)!.map(b => {
        const ids = members.get(b)!
          .map(id => ({ id, w: wish(id) ?? x.get(id)! }))
          .sort((p, q) => p.w - q.w).map(p => p.id)
        const wishes = ids.map((id, i) => { const w = wish(id); return w === null ? null : w - i * STEP_X }).filter(w => w !== null)
        const left = wishes.length ? wishes.reduce((s, v) => s + v, 0) / wishes.length : x.get(ids[0])!
        return { ids, left }
      }).sort((p, q) => p.left - q.left)

      // Closest spots to those wishes with no two blocks touching: merge
      // neighbours that collide and centre the merged run.
      const runs: { sum: number; n: number; items: { ids: string[]; offset: number }[] }[] = []
      let offset = 0
      for (const b of blocks) {
        runs.push({ sum: b.left - offset, n: 1, items: [{ ids: b.ids, offset }] })
        offset += b.ids.length * STEP_X
        while (runs.length > 1 && runs.at(-2)!.sum / runs.at(-2)!.n > runs.at(-1)!.sum / runs.at(-1)!.n) {
          const last = runs.pop()!, prev = runs.at(-1)!
          prev.sum += last.sum; prev.n += last.n; prev.items.push(...last.items)
        }
      }
      for (const run of runs) for (const it of run.items)
        it.ids.forEach((id, i) => x.set(id, run.sum / run.n + it.offset + i * STEP_X))
    }
  }
  return [...graph.people.keys()].map(id => newCard(id, Math.round(x.get(id)!), (rows.get(id) ?? 0) * STEP_Y))
}

/**
 * The saved cards, minus people who left the tree, plus a card next to the
 * closest relative for anyone added since.
 */
export function withEveryone(saved: StoryCard[], graph: StoryGraph): StoryCard[] {
  const cards = saved.filter(c => graph.people.has(c.personId))
  const placed = new Map<string, StoryCard>()
  for (const c of cards) if (!placed.has(c.personId)) placed.set(c.personId, c)

  const free = (x: number, y: number) =>
    cards.every(c => Math.abs(c.x - x) >= CARD_W + 24 || Math.abs(c.y - y) >= CARD_H + 40)
  const put = (id: string, x: number, y: number) => {
    let at = x
    for (let i = 1; !free(at, y); i++) at = x + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (STEP_X / 2)
    const c = newCard(id, at, y)
    cards.push(c); placed.set(id, c)
  }

  const waiting = new Set([...graph.people.keys()].filter(id => !placed.has(id)))
  while (waiting.size) {
    const before = waiting.size
    for (const f of graph.families) {
      const partners = f.parents.map(p => placed.get(p)), kids = f.kids.map(k => placed.get(k))
      const partner = partners.find(Boolean), kid = kids.find(Boolean)
      f.kids.forEach((k, i) => {
        if (kids[i] || !waiting.has(k)) return
        if (partner) put(k, partner.x, partner.y + STEP_Y)
        else if (kid) put(k, kid.x + STEP_X, kid.y)
        else return
        waiting.delete(k)
      })
      f.parents.forEach((p, i) => {
        if (partners[i] || !waiting.has(p)) return
        if (partner) put(p, partner.x + STEP_X, partner.y)
        else if (kid) put(p, kid.x, kid.y - STEP_Y)
        else return
        waiting.delete(p)
      })
    }
    if (waiting.size === before) {
      // Not connected to anyone on the map yet: start below everything.
      const [id] = waiting
      put(id, cards.length ? Math.min(...cards.map(c => c.x)) : 0, cards.length ? Math.max(...cards.map(c => c.y)) + STEP_Y : 0)
      waiting.delete(id)
    }
  }
  return cards
}

// ── Lines ───────────────────────────────────────────────────────────────────

export interface StoryLine {
  key: string
  d: string
  /** Small arrowheads: tip position and the way it points. */
  arrows: { x: number; y: number; to: 'up' | 'down' | 'left' | 'right' }[]
  people: string[]
  dashed?: boolean
}

const halfW = CARD_W / 2, halfH = CARD_H / 2
const dist = (a: StoryCard, x: number, y: number) => Math.hypot(a.x - x, a.y - y)

/**
 * One line per family, between whichever cards of those people sit closest
 * together. A family placed on the map more than once gets a line for each copy.
 */
export function storyLines(cards: StoryCard[], families: StoryFamily[]): StoryLine[] {
  const everyCard = new Map<string, StoryCard[]>()
  for (const c of cards) everyCard.set(c.personId, [...(everyCard.get(c.personId) ?? []), c])
  const lines: StoryLine[] = []

  /** Draws a family between the given cards, unless they sit further apart than `limit`. Returns the cards used. */
  const draw = (f: StoryFamily, cardsOf: Map<string, StoryCard[]>, key: string, limit = Infinity) => {
    const segs: string[] = [], arrows: StoryLine['arrows'] = []
    const line = (...pts: [number, number][]) => { segs.push('M' + pts.map(p => p.join(' ')).join('L')) }
    const done = (dashed = false) => {
      if (segs.length) lines.push({ key, d: segs.join(''), arrows, people: [...f.parents, ...f.kids], dashed })
    }
    /** Reach a card from the side it is approached on. */
    const intoSide = (fromX: number, y: number, c: StoryCard) => {
      const right = c.x > fromX, edge = c.x + (right ? -halfW : halfW)
      if (right ? edge <= fromX : edge >= fromX) return
      line([fromX, y], [edge, y])
      arrows.push({ x: edge, y, to: right ? 'right' : 'left' })
    }

    if (f.siblings) {
      const [a, b] = nearestPair(cardsOf.get(f.kids[0]), cardsOf.get(f.kids[1])) ?? []
      if (a && b) { line([a.x, a.y], [b.x, b.y]); done(true) }
      return null
    }

    // The trunk: a vertical line children hang from. `free` is the stretch of it
    // already drawn (partners on different rows), which children can branch off.
    let trunkX: number, trunkY: number, top: number, bottom: number
    let free: [number, number] | null = null
    const used = new Set<string>()
    const pair = f.parents.length === 2 ? nearestPair(cardsOf.get(f.parents[0]), cardsOf.get(f.parents[1]), f.kids.map(k => cardsOf.get(k) ?? [])) : null
    if (pair) {
      const [a, b] = pair
      used.add(a.id).add(b.id)
      if (Math.abs(a.y - b.y) < halfH) {
        const [l, r] = a.x <= b.x ? [a, b] : [b, a]
        trunkY = (a.y + b.y) / 2
        const from = l.x + halfW, to = r.x - halfW
        trunkX = (l.x + r.x) / 2
        if (to > from) {
          line([from, trunkY], [to, trunkY])
          arrows.push({ x: from, y: trunkY, to: 'left' }, { x: to, y: trunkY, to: 'right' })
        }
        top = Math.min(a.y, b.y) - halfH; bottom = Math.max(a.y, b.y) + halfH
      } else {
        const [u, v] = a.y < b.y ? [a, b] : [b, a]
        const stacked = Math.abs(u.x - v.x) < halfW
        trunkX = u.x
        const end = stacked ? v.y - halfH : v.y
        line([u.x, u.y + halfH], [u.x, end])
        if (stacked) arrows.push({ x: u.x, y: end, to: 'down' })
        else intoSide(u.x, v.y, v)
        free = [u.y + halfH, end]
        trunkY = stacked ? (free[0] + free[1]) / 2 : end
        top = v.y - halfH; bottom = v.y + halfH
      }
    } else {
      const p = f.parents.flatMap(id => cardsOf.get(id) ?? [])[0]
      if (!p) return null
      const kidCards = f.kids.flatMap(k => cardsOf.get(k) ?? [])
      const best = (cardsOf.get(p.personId) ?? [p]).reduce((m, c) =>
        near(kidCards, c) < near(kidCards, m) ? c : m)
      used.add(best.id)
      trunkX = best.x; trunkY = best.y; top = best.y - halfH; bottom = best.y + halfH
    }

    const kids = f.kids.map(k => (cardsOf.get(k) ?? []).filter(c => !used.has(c.id))
      .reduce<StoryCard | null>((m, c) => !m || dist(c, trunkX, trunkY) < dist(m, trunkX, trunkY) ? c : m, null))
      .filter(c => c !== null)
    const reach = Math.max(0, ...kids.map(c => dist(c, trunkX, trunkY)), pair && !kids.length ? dist(pair[0], pair[1].x, pair[1].y) : 0)
    if (reach > limit) return null
    const branch = (c: StoryCard) => { line([trunkX, trunkY], [trunkX, c.y]); intoSide(trunkX, c.y, c) }

    const below: StoryCard[] = [], above: StoryCard[] = []
    for (const c of kids) {
      if (free && c.y > free[0] && c.y < free[1] && Math.abs(c.x - trunkX) > halfW) intoSide(trunkX, c.y, c)
      else if (c.y - halfH >= bottom) below.push(c)
      else if (c.y + halfH <= top) above.push(c)
      else if (pair) branch(c)
      else intoSide(trunkX + (c.x > trunkX ? halfW : -halfW), (c.y + trunkY) / 2, c)
    }

    for (const [group, sign] of [[below, 1], [above, -1]] as const) {
      if (!group.length) continue
      const start = pair ? trunkY : trunkY + sign * halfH
      const edge = (c: StoryCard) => c.y - sign * halfH
      const arrow = sign > 0 ? 'down' : 'up'
      const inColumn = group.some((a, i) => group.some((b, j) => j > i && Math.abs(a.x - b.x) < CARD_W))
      if (inColumn) {
        // Children stacked in a column: one trunk past them all, a branch into each side.
        for (const c of group) {
          if (Math.abs(c.x - trunkX) <= halfW) { line([trunkX, start], [trunkX, edge(c)]); arrows.push({ x: trunkX, y: edge(c), to: arrow }) }
          else { line([trunkX, start], [trunkX, c.y]); intoSide(trunkX, c.y, c) }
        }
        continue
      }
      const nearest = group.reduce((m, c) => sign * edge(c) < sign * edge(m) ? c : m)
      const gap = Math.abs(edge(nearest) - (sign > 0 ? bottom : top))
      const bend = edge(nearest) - sign * Math.min(gap / 2, 48)
      if (group.length === 1 && Math.abs(nearest.x - trunkX) < halfW) {
        line([trunkX, start], [trunkX, edge(nearest)])
        arrows.push({ x: trunkX, y: edge(nearest), to: arrow })
        continue
      }
      line([trunkX, start], [trunkX, bend])
      for (const c of group) {
        line([trunkX, bend], [c.x, bend], [c.x, edge(c)])
        arrows.push({ x: c.x, y: edge(c), to: arrow })
      }
    }
    done()
    return { used: new Set([...used, ...kids.map(c => c.id)]), reach }
  }

  for (const f of families) {
    let last = draw(f, everyCard, f.key)
    // Another copy needs its own card for a child and a parent; a parent with a
    // single card can stand between two copies. A couple without children needs
    // both. Cards much further apart than the first time are there for another family.
    if (!last) continue
    const taken = new Set(last.used), limit = last.reach * 1.5
    for (let copy = 2; last; copy++) {
      const spare = (id: string) => (everyCard.get(id) ?? []).filter(c => !taken.has(c.id))
      if (f.kids.length ? !f.parents.some(p => spare(p).length) || !f.kids.some(k => spare(k).length)
        : !f.parents.every(p => spare(p).length)) break
      const left = new Map([...f.parents, ...f.kids].map(id => [id, spare(id)]))
      for (const p of f.parents) if (everyCard.get(p)?.length === 1) left.set(p, everyCard.get(p)!)
      if (f.parents.some(p => !left.get(p)!.length)) break
      last = draw(f, left, `${f.key}#${copy}`, limit)
      last?.used.forEach(id => taken.add(id))
    }
  }
  return lines
}

const near = (cards: StoryCard[], to: StoryCard) => Math.min(Infinity, ...cards.map(c => dist(c, to.x, to.y)))

/** The two cards to join: close to each other and, for a couple, to their children. */
function nearestPair(as: StoryCard[] = [], bs: StoryCard[] = [], kids: StoryCard[][] = []): [StoryCard, StoryCard] | null {
  let best: [StoryCard, StoryCard] | null = null, d = Infinity
  for (const a of as) for (const b of bs) {
    const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2
    const toKids = kids.map(cards => Math.min(...cards.map(c => dist(c, x, y)))).filter(Number.isFinite)
    const n = dist(a, b.x, b.y) + (toKids.length ? toKids.reduce((s, v) => s + v, 0) / toKids.length : 0)
    if (n < d) { d = n; best = [a, b] }
  }
  return best
}
