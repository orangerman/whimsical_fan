import { bounds, center, clamp, contains, distance, fromPoints, minus, plus } from './types.ts'
import type { Box, End, Item, Point, Side } from './types.ts'

export const sides: Side[] = ['top', 'right', 'bottom', 'left']
export const normal: Record<Side, Point> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
}
export const opposite = (s: Side) => sides[(sides.indexOf(s) + 2) % 4]
export type Index = Map<string, Item>
export const indexItems = (items: Item[]) => new Map(items.map((i) => [i.id, i]))

export function anchor(b: Box, side: Side, offset = 0): Point {
  const n = normal[side]
  return { x: b.x + b.w / 2 + n.x * (b.w / 2 + offset), y: b.y + b.h / 2 + n.y * (b.h / 2 + offset) }
}
export function direction(b: Box, p: Point): Side {
  const d = minus(p, center(b))
  if (Math.abs(d.x) * b.h > Math.abs(d.y) * b.w) return d.x > 0 ? 'right' : 'left'
  return d.y > 0 ? 'bottom' : 'top'
}
export const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0)
export function sizes(item: Item, axis: 'row' | 'col') {
  const count = axis === 'row' ? item.cells!.length : item.cells![0].length
  const raw = axis === 'row' ? item.rowSizes : item.colSizes
  const values = raw?.length === count ? raw : Array<number>(count).fill(1)
  const unit = (axis === 'row' ? item.h : item.w) / sum(values)
  return values.map((v) => v * unit)
}
export function cellBox(item: Item, [r, c]: [number, number]): Box {
  const cols = sizes(item, 'col'),
    rows = sizes(item, 'row')
  if (!cols[c] || !rows[r]) return item
  return { x: item.x + sum(cols.slice(0, c)), y: item.y + sum(rows.slice(0, r)), w: cols[c], h: rows[r] }
}
function target(e: End, index: Index): Box | undefined {
  const node = e.id ? index.get(e.id) : undefined
  if (!node?.cells || !e.cell) return node
  if (!node.erDomain) return cellBox(node, e.cell)
  const row = cellBox(node, [e.cell[0], 0])
  return { ...row, x: node.x, w: node.w }
}
export function attach(items: Item[], p: Point, margin: number, skip?: string): End {
  const item = items.findLast(
    (i) => i.id !== skip && i.type !== 'connector' && i.type !== 'section' && contains(i, p, margin),
  )
  if (!item) return p
  if (item.erDomain) {
    const rows = sizes(item, 'row')
    let bottom = item.y
    const row = rows.findIndex((height) => (bottom += height) >= p.y)
    const cell: [number, number] = [row < 0 ? rows.length - 1 : row, 0]
    const side = p.x < center(item).x ? 'left' : 'right'
    return { ...anchor({ ...cellBox(item, cell), w: item.w }, side), id: item.id, cell, side }
  }
  const cell =
    item.cells && contains(item, p, -margin)
      ? ([
          sizes(item, 'row').findIndex((_, k, a) => sum(a.slice(0, k + 1)) > p.y - item.y),
          sizes(item, 'col').findIndex((_, k, a) => sum(a.slice(0, k + 1)) > p.x - item.x),
        ] as [number, number])
      : undefined
  const box = cell ? cellBox(item, cell) : item
  if (item.type === 'sequence' && p.y > item.y + 48)
    return { x: center(item).x, y: p.y, id: item.id, offset: p.y - item.y }
  const side = direction(box, p)
  return { ...anchor(box, side), side, id: item.id, cell }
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
export function endpoints(item: Item, index: Index, offset = 0) {
  const a = item.a!,
    b = item.b!
  const s = target(a, index),
    t = target(b, index)
  if (s && t && index.get(a.id!)?.erDomain && index.get(b.id!)?.erDomain) {
    const start = t.x + t.w + 48 <= s.x ? 'left' : 'right'
    const end = s.x + s.w + 48 <= t.x ? 'left' : 'right'
    return { a: anchor(s, start, offset), b: anchor(t, end, offset), start, end } as const
  }
  const loop = !!a.id && a.id === b.id && !a.cell && !b.cell
  let start = a.side ?? (loop ? 'right' : s ? direction(s, t ? center(t) : b) : undefined)
  let end = b.side ?? (loop ? 'top' : t ? direction(t, s ? center(s) : a) : undefined)
  if (
    s && t && start && end && !loop && item.route === 'elbow' && !item.bend &&
    !a.cell && !b.cell && a.offset === undefined && b.offset === undefined
  ) {
    ;[start, end] = elbowSides(s, t, start, end)
  }
  function position(box: Box | undefined, e: End, side?: Side) {
    if (!box) return e
    if (e.offset !== undefined) return { x: center(box).x, y: box.y + Math.min(box.h, e.offset) }
    return anchor(box, side!, offset)
  }
  return { a: position(s, a, start), b: position(t, b, end), start, end }
}
export function route(item: Item, index: Index, offset = 0) {
  const { a, b, start, end } = endpoints(item, index, offset)
  if (start === 'right' && end === 'right' && item.route === 'elbow' && !item.bend &&
      index.get(item.a!.id!)?.erDomain && index.get(item.b!.id!)?.erDomain) {
    const x = Math.max(a.x, b.x) + 72
    if (a.y === b.y) return [a, { x, y: a.y }, { x, y: a.y - 36 }, { x: x - 36, y: a.y - 36 }, { x: x - 36, y: b.y }, b]
    return [a, { x, y: a.y }, { x, y: b.y }, b]
  }
  const mid = item.bend || center(fromPoints(a, b))
  if (item.erRelation && !item.bend && item.route === 'elbow' && Math.abs(a.x - b.x) > 168) {
    // Leave room for vertical links inside the source domain.
    mid.x = Math.max(a.x, b.x) - 66
  }
  const horizontal = (s: Side) => s === 'right' || s === 'left'
  const h = start ? horizontal(start) : end ? horizontal(end) : Math.abs(a.x - b.x) >= Math.abs(a.y - b.y)
  const v = end ? horizontal(end) : h
  if (item.a!.id && item.a!.id === item.b!.id && !item.a!.cell && !item.b!.cell) {
    const node = index.get(item.a!.id)!
    const right = item.bend?.x ?? node.x + node.w + 48
    const top = item.bend?.y ?? b.y - 48
    if (item.a!.offset !== undefined)
      return [a, { x: right, y: a.y }, { x: right, y: a.y + 28 }, { x: b.x, y: a.y + 28 }, b]
    return [a, { x: right, y: a.y }, { x: right, y: top }, { x: b.x, y: top }, b]
  }
  if (item.route === 'straight') return item.bend ? [a, mid, b] : [a, b]
  if (item.bend && h === v) {
    const axis = h ? 'y' : 'x'
    const outside = mid[axis] < Math.min(a[axis], b[axis]) || mid[axis] > Math.max(a[axis], b[axis])
    if (item.route === 'curve') {
      const base = center(fromPoints(a, b))
      const ctrl = plus(mid, { x: (mid.x - base.x) / 3, y: (mid.y - base.y) / 3 })
      return [a, ctrl, ctrl, b]
    }
    if (outside) {
      const k = h ? 'x' : 'y'
      const first = (a[k] + mid[k]) / 2,
        last = (b[k] + mid[k]) / 2
      return [a, { ...a, [k]: first }, { ...mid, [k]: first }, { ...mid, [k]: last }, { ...b, [k]: last }, b]
    }
  }
  if (h !== v && !item.bend) return [a, h ? { x: b.x, y: a.y } : { x: a.x, y: b.y }, b]
  const p = h ? { x: mid.x, y: a.y } : { x: a.x, y: mid.y }
  const q = v ? { x: mid.x, y: b.y } : { x: b.x, y: mid.y }
  return h === v ? [a, p, q, b] : [a, p, mid, q, b]
}
export function itemBox(item: Item, index: Index): Box {
  if (item.type !== 'connector') return item
  return bounds(route(item, index).map((p) => ({ ...p, w: 0, h: 0 })))
}
export function sceneBox(items: Item[], index = indexItems(items)) {
  return bounds(items.map((i) => itemBox(i, index)))
}
export function interpolate(a: Point, b: Point, t: number): Point {
  return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }
}
export function onPath(points: Point[], position: number) {
  const seg = points.slice(1).map((p, i) => distance(points[i], p))
  let left = sum(seg) * position
  for (const [i, n] of seg.entries()) {
    if (n > 0 && left <= n) return interpolate(points[i], points[i + 1], left / n)
    left -= n
  }
  return points[points.length - 1]
}
export function project(points: Point[], p: Point) {
  let nearest = distance(p, points[0]),
    position = 0,
    total = 0
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i],
      d = minus(b, a),
      q = minus(p, a)
    const len = distance(a, b)
    if (!len) continue
    const t = clamp((q.x * d.x + q.y * d.y) / (len * len), 0, 1)
    const dist = distance(p, interpolate(a, b, t))
    if (dist < nearest) {
      nearest = dist
      position = total + t * len
    }
    total += len
  }
  return { position: total ? position / total : 0, distance: nearest }
}
const xy = (p: Point) => p.x + ' ' + p.y
export function curvePoints(points: Point[]) {
  const [a, p] = points,
    b = points.at(-1)!,
    q = points.at(-2)!
  return Array.from({ length: 33 }, (_, i) => {
    const t = i / 32
    const u = interpolate(p, q, t)
    return interpolate(interpolate(interpolate(a, p, t), u, t), interpolate(u, interpolate(q, b, t), t), t)
  })
}
export function connectorPath(points: Point[], item: Item, previous: Point[][] = []) {
  const ps = points.filter((p, i) => !i || distance(points[i - 1], p) > 0.01)
  let path = 'M' + xy(ps[0])
  if (item.route === 'curve')
    return path + ' C' + xy(points[1]) + ' ' + xy(points.at(-2)!) + ' ' + xy(points.at(-1)!)
  for (let k = 1; k < ps.length; k++) {
    const a = ps[k - 1],
      b = ps[k],
      c = ps[k + 1],
      len = distance(a, b)
    if (item.hop && item.hop !== 'none' && len > 32) {
      const hits: number[] = []
      for (const prior of previous)
        for (let j = 1; j < prior.length; j++) {
          const r = minus(b, a),
            s = minus(prior[j], prior[j - 1]),
            q = minus(prior[j - 1], a)
          const cross = (u: Point, v: Point) => u.x * v.y - u.y * v.x
          const den = cross(r, s)
          if (!den) continue
          const t = cross(q, s) / den,
            u = cross(q, r) / den
          if (t * len > 15 && (1 - t) * len > 15 && u > 0 && u < 1) hits.push(t)
        }
      let last = -1
      for (const t of hits.sort((x, y) => x - y)) {
        if ((t - last) * len < 14) continue
        path +=
          ' L' +
          xy(interpolate(a, b, t - 6 / len)) +
          (item.hop === 'gap' ? ' M' : ' A6 6 0 0 1 ') +
          xy(interpolate(a, b, t + 6 / len))
        last = t
      }
    }
    if (c && item.route !== 'straight') {
      const after = distance(b, c),
        r = Math.min(8, len / 2, after / 2)
      path += ' L' + xy(interpolate(a, b, 1 - r / len)) + ' Q' + xy(b) + ' ' + xy(interpolate(b, c, r / after))
    } else path += ' L' + xy(b)
  }
  return path
}
export function moved(item: Item, d: Point): Item {
  if (item.type !== 'connector') return { ...item, ...plus(item, d) }
  const shift = (e: End) => (e.id ? e : plus(e, d))
  return { ...item, a: shift(item.a!), b: shift(item.b!), bend: item.bend && plus(item.bend, d) }
}
export function resized(item: Item, old: Box, next: Box): Item {
  const sx = next.w / (old.w || 1),
    sy = next.h / (old.h || 1)
  const scale = (p: Point) => ({ x: next.x + (p.x - old.x) * sx, y: next.y + (p.y - old.y) * sy })
  if (item.type === 'connector') {
    const transform = (e: End) => (e.id ? e : scale(e))
    return { ...item, a: transform(item.a!), b: transform(item.b!), bend: item.bend && scale(item.bend) }
  }
  return { ...item, ...scale(item), w: Math.max(1, item.w * sx), h: Math.max(1, item.h * sy) }
}
export function resizeBox(b: Box, p: Point, handle: string, ratio: boolean, centered: boolean) {
  const mid = center(b)
  const xdir = handle.includes('w') ? -1 : handle.includes('e') ? 1 : 0
  const ydir = handle.includes('n') ? -1 : handle.includes('s') ? 1 : 0
  const factor = centered ? 2 : 1
  let w = xdir ? Math.max(4, b.w + factor * xdir * (p.x - mid.x - (xdir * b.w) / 2)) : b.w
  let h = ydir ? Math.max(4, b.h + factor * ydir * (p.y - mid.y - (ydir * b.h) / 2)) : b.h
  if (ratio && b.w && b.h) {
    if (!ydir || (xdir && w / b.w > h / b.h)) h = (w * b.h) / b.w
    else w = (h * b.w) / b.h
  }
  return {
    x: b.x + (b.w - w) * (centered ? 0.5 : (1 - xdir) / 2),
    y: b.y + (b.h - h) * (centered ? 0.5 : (1 - ydir) / 2),
    w,
    h,
  }
}

export type Guide = { axis: 'x' | 'y'; value: number; start: number; end: number }
export function snapMove(box: Box, targets: Item[], threshold: number) {
  const guides: Guide[] = [],
    delta = { x: 0, y: 0 }
  for (const axis of ['x', 'y'] as const) {
    const size = axis === 'x' ? 'w' : 'h',
      other = axis === 'x' ? 'y' : 'x',
      length = axis === 'x' ? 'h' : 'w'
    let best = threshold,
      guide: Guide | undefined
    for (const t of targets) {
      if (t.type === 'connector') continue
      for (const start of [box[axis], box[axis] + box[size] / 2, box[axis] + box[size]]) {
        for (const value of [t[axis], t[axis] + t[size] / 2, t[axis] + t[size]]) {
          const d = value - start
          if (Math.abs(d) < best) {
            best = Math.abs(d)
            delta[axis] = d
            guide = {
              axis,
              value,
              start: Math.min(box[other], t[other]),
              end: Math.max(box[other] + box[length], t[other] + t[length]),
            }
          }
        }
      }
    }
    if (guide) guides.push(guide)
  }
  return { guides, delta }
}
