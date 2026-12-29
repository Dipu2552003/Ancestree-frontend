import type { Node, Edge } from '@xyflow/react'
import type { CoupleBar, EdgeData, PersonData } from '@/types'

/**
 * Display edges for public (project) trees. Personal and community trees keep
 * using buildDisplayEdges.
 *
 *  - Every couple gets its own bracket to its own children, so a child never
 *    hangs under a parent's other partner.
 *  - Birth parents are always drawn; an adoptive or step parent gets a separate
 *    dashed line when a birth parent is shown too.
 */

const ROW_TOLERANCE = 80

const dataOf = (e: Edge) => (e.data ?? {}) as unknown as EdgeData
const isBirth = (e: Edge) => dataOf(e).subType !== 'adopted' && dataOf(e).subType !== 'step'

export function buildProjectDisplayEdges(nodes: Node[], edges: Edge[]): Edge[] {
  const pos = new Map(nodes.map(n => [n.id, n.position]))
  const delayOf = new Map(nodes.map(n => [n.id, (n.data as unknown as PersonData).animDelay ?? 0]))
  const delay = (a: string, b: string) => Math.max(delayOf.get(a) ?? 0, delayOf.get(b) ?? 0) + 70

  const parentLinks = edges.filter(e => dataOf(e).relType === 'PARENT_OF' && pos.has(e.source) && pos.has(e.target))
  const hasBirthParent = new Set(parentLinks.filter(isBirth).map(e => e.target))
  const isExtra = (e: Edge) => !isBirth(e) && hasBirthParent.has(e.target)

  const childrenOf = new Map<string, Set<string>>()
  for (const e of parentLinks) {
    if (isExtra(e)) continue
    if (!childrenOf.has(e.source)) childrenOf.set(e.source, new Set())
    childrenOf.get(e.source)!.add(e.target)
  }

  // ── Couples that have children together ───────────────────────────────────
  const couples: { left: string; right: string; kids: string[]; apart: boolean }[] = []
  const coveredSpouse = new Set<string>()
  const coveredParent = new Set<string>()   // "parent>child"
  const seen = new Set<string>()
  for (const e of edges) {
    if (dataOf(e).relType !== 'SPOUSE_OF') continue
    const a = pos.get(e.source), b = pos.get(e.target)
    if (!a || !b) continue
    const key = [e.source, e.target].sort().join('|')
    if (seen.has(key)) { coveredSpouse.add(e.id); continue }
    seen.add(key)

    const theirs = childrenOf.get(e.target)
    const kids = [...(childrenOf.get(e.source) ?? [])].filter(k => theirs?.has(k))
    if (kids.length === 0) continue

    const [left, right] = a.x <= b.x ? [e.source, e.target] : [e.target, e.source]
    const lo = Math.min(a.x, b.x), hi = Math.max(a.x, b.x)
    const apart = Math.abs(a.y - b.y) < ROW_TOLERANCE && nodes.some(n =>
      n.position.x > lo && n.position.x < hi && Math.abs(n.position.y - a.y) < ROW_TOLERANCE)
    couples.push({ left, right, kids, apart })
    coveredSpouse.add(e.id)
    for (const k of kids) { coveredParent.add(`${left}>${k}`); coveredParent.add(`${right}>${k}`) }
  }

  // ── Partners with someone between them join by a bar under the cards ──────
  // Wider bars sit lower, so bars in one row never lie on top of each other.
  const span = (c: { left: string; right: string }) => [pos.get(c.left)!.x, pos.get(c.right)!.x]
  const sameRow = (a: string, b: string) => Math.abs(pos.get(a)!.y - pos.get(b)!.y) < ROW_TOLERANCE
  const bars: CoupleBar[] = []
  const apart = couples.filter(c => c.apart)
    .sort((a, b) => (span(a)[1] - span(a)[0]) - (span(b)[1] - span(b)[0]))
  for (const c of apart) {
    const [l, r] = span(c)
    const under = bars.filter(b => sameRow(b.left, c.left) && span(b)[0] <= r && span(b)[1] >= l)
    bars.push({ left: c.left, right: c.right, level: under.length ? Math.max(...under.map(b => b.level)) + 1 : 0 })
  }

  const result: Edge[] = couples.map(c => {
    const bar = bars.find(b => b.left === c.left && b.right === c.right)
    return {
      id: `family-${[c.left, c.right].sort().join('|')}`,
      source: c.left,
      target: c.right,
      type: 'familyEdge',
      data: {
        sharedChildren: c.kids,
        animDelay: delay(c.left, c.right),
        bar,
        // Lower bars this couple's own line has to cross on its way down.
        crosses: bars.filter(b => b !== bar && sameRow(b.left, c.left) && b.level > (bar?.level ?? -1)),
      },
    } as unknown as Edge
  })

  for (const e of edges) {
    const { relType } = dataOf(e)
    const a = pos.get(e.source), b = pos.get(e.target)
    if (!a || !b || relType === 'SIBLING_OF') continue
    const data = { ...e.data, animDelay: delay(e.source, e.target) }
    if (relType === 'SPOUSE_OF') {
      if (coveredSpouse.has(e.id)) continue
      result.push(a.x <= b.x
        ? { ...e, sourceHandle: 'right-s', targetHandle: 'left',  data }
        : { ...e, sourceHandle: 'left-s',  targetHandle: 'right', data })
    } else if (isExtra(e) || !coveredParent.has(`${e.source}>${e.target}`)) {
      result.push({ ...e, sourceHandle: 'bottom', targetHandle: 'top', data: { ...data, dashed: isExtra(e) } })
    }
  }
  return result
}
