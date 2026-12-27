import type { Node, Edge } from '@xyflow/react'
import type { EdgeData } from '@/types'

export function computeGenerations(nodes: Node[], edges: Edge[]): Map<string, number> {
  const gens = new Map<string, number>()
  if (nodes.length === 0) return gens

  const selfId =
    nodes.find(n => (n.data as Record<string, unknown>).isSelf)?.id ?? nodes[0].id

  const queue: Array<{ id: string; gen: number }> = [{ id: selfId, gen: 0 }]
  const visited = new Set<string>()

  while (queue.length > 0) {
    const { id, gen } = queue.shift()!
    if (visited.has(id)) continue
    visited.add(id)
    gens.set(id, gen)

    for (const e of edges) {
      const rel = (e.data as unknown as EdgeData)?.relType
      if (rel === 'PARENT_OF') {
        if (e.target === id && !visited.has(e.source))
          queue.push({ id: e.source, gen: gen - 1 })
        if (e.source === id && !visited.has(e.target))
          queue.push({ id: e.target, gen: gen + 1 })
      } else if (rel === 'SPOUSE_OF') {
        if (e.source === id && !visited.has(e.target))
          queue.push({ id: e.target, gen })
        if (e.target === id && !visited.has(e.source))
          queue.push({ id: e.source, gen })
      }
    }
  }

  for (const n of nodes) {
    if (!gens.has(n.id)) gens.set(n.id, 0)
  }

  // Someone who married across generations (Dark's Hannah: wife of Egon AND of
  // his great-great-grandson) can't sit beside both spouses, and the walk above
  // then drops a child level with, or above, a parent. Only such trees take the
  // second method; every other tree keeps the rows it has always had.
  const broken = edges.some(e =>
    (e.data as unknown as EdgeData)?.relType === 'PARENT_OF' &&
    gens.has(e.source) && gens.has(e.target) &&
    gens.get(e.target)! <= gens.get(e.source)!)
  return broken ? (rowsFromAncestry(nodes, edges, selfId, gens) ?? gens) : gens
}

/**
 * Rows where a parent is ALWAYS above their child. Spouses share a row unless
 * that would break the rule, in which case the marriage spans rows.
 * Returns null if the parent links themselves form a loop (no valid rows exist).
 */
function rowsFromAncestry(
  nodes: Node[], edges: Edge[], selfId: string, walked: Map<string, number>,
): Map<string, number> | null {
  const ids  = new Set(nodes.map(n => n.id))
  const rel  = (e: Edge) => (e.data as unknown as EdgeData)?.relType
  const live = edges.filter(e => ids.has(e.source) && ids.has(e.target))
  const parentLinks = live.filter(e => rel(e) === 'PARENT_OF')

  const group = new Map([...ids].map(id => [id, id]))
  const find = (id: string): string => {
    while (group.get(id) !== id) id = group.get(id)!
    return id
  }

  // Longest path down from the roots, over groups of people sharing a row.
  const layers = (): Map<string, number> | null => {
    const kids = new Map<string, string[]>(), waiting = new Map<string, number>()
    for (const id of ids) { kids.set(find(id), []); waiting.set(find(id), 0) }
    for (const e of parentLinks) {
      const p = find(e.source), c = find(e.target)
      if (p === c) return null
      kids.get(p)!.push(c)
      waiting.set(c, waiting.get(c)! + 1)
    }
    const depth = new Map<string, number>()
    const ready = [...waiting].filter(([, n]) => n === 0).map(([g]) => g)
    for (const g of ready) depth.set(g, 0)
    for (let i = 0; i < ready.length; i++) {
      const g = ready[i]
      for (const c of kids.get(g)!) {
        depth.set(c, Math.max(depth.get(c) ?? 0, depth.get(g)! + 1))
        waiting.set(c, waiting.get(c)! - 1)
        if (waiting.get(c) === 0) ready.push(c)
      }
    }
    if (ready.length !== waiting.size) return null
    // Someone with no parents shown sits just above their children, not at the top.
    const childOnly = new Set(parentLinks.map(e => find(e.target)))
    for (const g of ready)
      if (!childOnly.has(g) && kids.get(g)!.length > 0)
        depth.set(g, Math.min(...kids.get(g)!.map(c => depth.get(c)!)) - 1)
    return depth
  }

  const start = layers()
  if (!start) return null

  // Put couples on one row, closest first, skipping any that can't share one.
  // ponytail: re-layers per marriage, O(marriages × people). Only broken trees
  // get here; use incremental reachability if one ever has thousands of couples.
  const apart = (e: Edge) => Math.abs(start.get(e.source)! - start.get(e.target)!)
  const marriages = live
    .filter(e => rel(e) === 'SPOUSE_OF' || rel(e) === 'SIBLING_OF')
    .sort((a, b) => apart(a) - apart(b))
  for (const e of marriages) {
    const a = find(e.source), b = find(e.target)
    if (a === b) continue
    group.set(a, b)
    if (!layers()) group.set(a, a)
  }

  const final = layers()!
  const selfRow = final.get(find(selfId))!
  const out = new Map<string, number>()
  for (const id of ids) out.set(id, final.get(find(id))! - selfRow)
  for (const [id, g] of walked) if (!out.has(id)) out.set(id, g)
  return out
}
