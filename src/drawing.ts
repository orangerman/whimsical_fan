import { create } from './model.ts'
import { bounds, center, distance, minus, type Point, type Item } from './types.ts'
import { project } from './geometry.ts'

function simplify(points: Point[], threshold: number): Point[] {
  const start = points[0],
    end = points.at(-1)!
  let largest = threshold,
    pos = 0
  for (let k = 1; k < points.length - 1; k++) {
    const d = project([start, end], points[k]).distance
    if (d > largest) {
      largest = d
      pos = k
    }
  }
  if (!pos) return [start, end]
  return [...simplify(points.slice(0, pos + 1), threshold).slice(0, -1), ...simplify(points.slice(pos), threshold)]
}
export function ink(points: Point[], color: string, weight: number, highlight: boolean, detect: boolean): Item {
  const box = bounds(points.map((p) => ({ ...p, w: 0, h: 0 })))
  const { x, y } = box,
    w = Math.max(1, box.w),
    h = Math.max(1, box.h)
  const paint = { stroke: color, weight, opacity: highlight ? 0.42 : 1, fill: 'transparent' }
  if (detect && Math.max(w, h) > 26) {
    const simple = simplify(points, Math.max(w, h) * 0.07)
    const a = points[0],
      b = points.at(-1)!
    if (simple.length === 2) return create('line', box, { ...paint, w, h, flip: (a.x - b.x) * (a.y - b.y) < 0 })
    if (distance(a, b) < Math.max(w, h) * 0.35) {
      const mid = center(box)
      const radial = points.map((p) => Math.hypot((2 * (p.x - mid.x)) / w, (2 * (p.y - mid.y)) / h))
      const circular = radial.reduce((v, d) => v + Math.abs(d - 1), 0) / points.length < 0.105
      const corners = points.some((p) => Math.abs(p.x - mid.x) > 0.36 * w && Math.abs(p.y - mid.y) > 0.36 * h)
      const kind = circular ? 'circle' : simple.length <= 4 ? 'triangle' : corners ? 'rectangle' : 'diamond'
      return create(kind, box, { ...paint, w, h })
    }
    const longest = simple.slice(1).map((p, k) => distance(simple[k], p))
    const k = longest.indexOf(Math.max(...longest))
    if (simple.length <= 6 && longest[k] > 0.72 * Math.max(w, h)) {
      const start = k === 0 ? simple[k] : simple[k + 1],
        end = k === 0 ? simple[k + 1] : simple[k]
      return create('connector', start, { ...paint, a: start, b: end, end: 'arrow', route: 'straight' })
    }
  }
  const path = detect ? simplify(points, 1.1) : points
  const normalized = path.map((p) => minus(p, { x, y })).map((p) => ({ x: p.x / w, y: p.y / h }))
  if (normalized.length === 1) normalized.push({ x: 1, y: 1 })
  return create('stroke', box, { ...paint, w, h, points: normalized })
}
