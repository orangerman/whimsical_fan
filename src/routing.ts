import { isContainer } from './catalog.ts'
import { center, distance, minus } from './types.ts'
import type { Box, Item, Point, Side } from './types.ts'

export const sides: Side[] = ['top', 'right', 'bottom', 'left']
export const normal: Record<Side, Point> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
}
export const opposite = (s: Side) => sides[(sides.indexOf(s) + 2) % 4]
export function anchor(b: Box, side: Side, offset = 0): Point {
  const p = center(b)
  if (side === 'left') p.x = b.x - offset
  if (side === 'right') p.x = b.x + b.w + offset
  if (side === 'top') p.y = b.y - offset
  if (side === 'bottom') p.y = b.y + b.h + offset
  return p
}
export function direction(b: Box, p: Point): Side {
  const d = minus(p, center(b))
  if (Math.abs(d.x) * b.h > Math.abs(d.y) * b.w) return d.x > 0 ? 'right' : 'left'
  return d.y > 0 ? 'bottom' : 'top'
}
function elbowSides(s: Box, t: Box, start: Side, end: Side): [Side, Side] {
  const gap: Record<Side, number> = {
    top: s.y - (t.y + t.h),
    bottom: t.y - (s.y + s.h),
    left: s.x - (t.x + t.w),
    right: t.x - (s.x + s.w),
  }
  // Keep a valid user-selected corner or pair of facing edges.
  const delta = minus(anchor(t, end), anchor(s, start))
  const along = (side: Side) => delta.x * normal[side].x + delta.y * normal[side].y
  if (along(start) > 0 && along(end) < 0) return [start, end]

  const facing = sides.reduce((best, side) => gap[side] > gap[best] ? side : best)
  return gap[facing] > 0 ? [facing, opposite(facing)] : [start, end]
}

const horizontal = (side: Side) => normal[side].x !== 0
const clearance = 36

function crosses(box: Box, a: Point, b: Point, margin: number) {
  return Math.max(a.x, b.x) > box.x - margin && Math.min(a.x, b.x) < box.x + box.w + margin &&
    Math.max(a.y, b.y) > box.y - margin && Math.min(a.y, b.y) < box.y + box.h + margin
}

function directPath(a: Point, b: Point, start: Side, end: Side) {
  if (horizontal(start) !== horizontal(end)) {
    return [a, horizontal(start) ? { x: b.x, y: a.y } : { x: a.x, y: b.y }, b]
  }
  const axis = horizontal(start) ? 'x' : 'y'
  const mid = (a[axis] + b[axis]) / 2
  return [a, { ...a, [axis]: mid }, { ...b, [axis]: mid }, b]
}

function outward(a: Point, b: Point, side: Side) {
  return (b.x - a.x) * normal[side].x + (b.y - a.y) * normal[side].y
}

function visible(node: Item, index: Map<string, Item>) {
  if (isContainer(node.type) || ['connector', 'stack', 'line', 'stroke', 'bracket'].includes(node.type)) return false
  let parent = node.parent && index.get(node.parent)
  while (parent) {
    if (parent.collapsed) return false
    parent = parent.parent && index.get(parent.parent)
  }
  return true
}

type PortCosts = Map<Side, number>

// Give the nearer branch first choice of an attachment point regardless of render order.
function reserve(edge: Item, node: Item, other: Item, index: Map<string, Item>, costs: PortCosts) {
  const from = edge.a?.id === node.id ? edge.a : edge.b
  if (from?.id !== node.id) return
  const to = from === edge.a ? edge.b : edge.a
  const neighbor = to?.id && index.get(to.id)
  if (!neighbor || neighbor === node || neighbor === other || !visible(neighbor, index)) return
  const difference = distance(center(node), center(neighbor)) - distance(center(node), center(other))
  if (difference > 0 || (difference === 0 && neighbor.id > other.id)) return
  const start = from.side ?? direction(node, center(neighbor))
  const end = to.side ?? direction(neighbor, center(node))
  const [side] = elbowSides(node, neighbor, start, end)
  // Prefer a separate port even if going around both shapes adds two turns.
  costs.set(side, node.w + node.h + other.w + other.h + 4 * clearance)
}

type Step = {
  point: Point
  horizontal: boolean
  cost: number
  start: Side
  previous?: Step
}

// Search only lanes through ports and along obstacle margins. A turn has a cost,
// so reaching a grid intersection horizontally and vertically are distinct states.
function detour(s: Item, t: Item, obstacles: Box[], starts: PortCosts, ends: PortCosts, margin: number) {
  const boxes = [s, t, ...obstacles]
  const xs = new Set([center(s).x, center(t).x])
  const ys = new Set([center(s).y, center(t).y])
  for (const box of boxes) {
    xs.add(box.x - margin).add(box.x + box.w + margin)
    ys.add(box.y - margin).add(box.y + box.h + margin)
  }
  const columns = [...xs].sort((a, b) => a - b)
  const rows = [...ys].sort((a, b) => a - b)
  const columnIndex = new Map(columns.map((value, i) => [value, i]))
  const rowIndex = new Map(rows.map((value, i) => [value, i]))
  const cell = (p: Point) => rowIndex.get(p.y)! * columns.length + columnIndex.get(p.x)!
  const queue: Step[] = []
  const best = new Map<number, Step>()
  const goals = new Map<number, Side>()
  function visit(step: Step) {
    const key = cell(step.point) * 2 + Number(step.horizontal)
    if (step.cost >= (best.get(key)?.cost ?? Infinity)) return
    best.set(key, step)
    queue.push(step)
  }
  function port(box: Box, side: Side) {
    const base = anchor(box, side)
    const p = anchor(box, side, margin)
    if (boxes.some(b => b !== box && (crosses(b, base, p, 0) || crosses(b, p, p, margin)))) return
    return p
  }
  for (const side of sides) {
    const point = port(s, side)
    if (point) visit({ point, horizontal: horizontal(side), start: side, cost: starts.get(side) ?? 0 })
    const goal = port(t, side)
    if (goal) goals.set(cell(goal), side)
  }
  let winner: { step: Step; end: Side; cost: number } | undefined
  const turn = 36
  for (let i = 0; i < queue.length; i++) {
    const step = queue[i]
    const at = cell(step.point)
    if (step !== best.get(at * 2 + Number(step.horizontal)) || step.cost >= (winner?.cost ?? Infinity)) continue
    const end = goals.get(at)
    if (end && (step.previous || end !== step.start)) {
      const cost = step.cost + (ends.get(end) ?? 0) + (horizontal(end) === step.horizontal ? 0 : turn)
      if (!winner || cost < winner.cost) winner = { step, end, cost }
    }
    const x = at % columns.length
    const y = Math.floor(at / columns.length)
    for (const side of sides) {
      const point = { x: columns[x + normal[side].x], y: rows[y + normal[side].y] }
      if (point.x === undefined || point.y === undefined) continue
      if (boxes.some(box => crosses(box, step.point, point, margin))) continue
      const cost = step.cost + distance(step.point, point) + (horizontal(side) === step.horizontal ? 0 : turn)
      visit({ point, cost, horizontal: horizontal(side), previous: step, start: step.start })
    }
  }
  if (!winner) return
  const via: Point[] = []
  let axis = horizontal(winner.end)
  for (let step: Step | undefined = winner.step; step; step = step.previous) {
    if (step.horizontal !== axis) via.push(step.point)
    axis = step.horizontal
  }
  return { start: winner.step.start, end: winner.end, via: via.reverse() }
}

export function automaticElbow(item: Item, index: Map<string, Item>, s: Item, t: Item, offset: number) {
  const start = item.a!.side ?? direction(s, center(t))
  const end = item.b!.side ?? direction(t, center(s))
  const [from, to] = elbowSides(s, t, start, end)
  const a = anchor(s, from)
  const b = anchor(t, to)
  const direct = directPath(a, b, from, to)
  const starts: PortCosts = new Map()
  const ends: PortCosts = new Map()
  const obstacles: Box[] = []
  for (const node of index.values()) {
    if (node === s || node === t || node.id === item.id || !node.opacity) continue
    if (node.type === 'connector') {
      reserve(node, s, t, index, starts)
      reserve(node, t, s, index, ends)
    } else if (visible(node, index)) obstacles.push(node)
  }
  function result(start: Side, end: Side, via: Point[]) {
    // A tight passage can be narrower than the usual rendering inset.
    const first = via[0] ?? anchor(t, end)
    const last = via.at(-1) ?? anchor(s, start)
    const inset = (box: Box, side: Side, next: Point) =>
      Math.max(0, Math.min(offset, outward(anchor(box, side), next, side) / (via.length ? 2 : 3)))
    const a = anchor(s, start, inset(s, start, first))
    const b = anchor(t, end, inset(t, end, last))
    return { a, b, start, end, points: [a, ...via, b] }
  }
  const blockers = (path: Point[], margin: number) =>
    obstacles.filter(box => path.some((p, i) => i > 0 && crosses(box, path[i - 1], p, margin)))
  const blocked = new Set(blockers(direct, 12))
  const enoughRoom = outward(a, direct[1], from) >= 14 && outward(b, direct.at(-2)!, to) >= 14
  if (enoughRoom && !blocked.size && !starts.has(from) && !ends.has(to)) {
    return result(from, to, direct.slice(1, -1))
  }
  for (const side of sides) {
    if (!starts.has(side)) starts.set(side, side === start ? 0 : 24)
    if (!ends.has(side)) ends.set(side, side === end ? 0 : 24)
  }
  // Add obstacles lazily: most boards need only the boxes on the original line.
  for (const margin of [clearance, 12, 4]) {
    while (true) {
      const route = detour(s, t, [...blocked], starts, ends, margin)
      if (!route) break
      const path = [anchor(s, route.start), ...route.via, anchor(t, route.end)]
      const hits = blockers(path, margin).filter(box => !blocked.has(box))
      if (!hits.length) return result(route.start, route.end, route.via)
      for (const box of hits) blocked.add(box)
    }
  }
  // If other shapes completely enclose a port, still leave both endpoints outwards.
  const fallback = detour(s, t, [], starts, ends, clearance)
  if (fallback) return result(fallback.start, fallback.end, fallback.via)
  return result(from, to, direct.slice(1, -1))
}
