import type { Kind } from './catalog.ts'

export type Point = { x: number; y: number }
export type Box = Point & { w: number; h: number }
export type Side = 'left' | 'top' | 'right' | 'bottom'
export type End = Point & { id?: string; offset?: number; side?: Side; cell?: [number, number] }
export type Cardinality = 'one' | 'zeroOrOne' | 'oneOrMany' | 'zeroOrMany'
export type Tip = Cardinality | 'none' | 'arrow' | 'triangle' | 'circle' | 'dot' | 'diamond' | 'filledDiamond' | 'bar' | 'many'
export type Label = { text: string; position: number }
export type Style = {
  fill: string
  stroke: string
  color: string
  weight: number
  dash: 'solid' | 'dashed' | 'dotted'
  radius: number
  fontSize: number
  bold: boolean
  italic: boolean
  underline: boolean
  strike: boolean
  align: 'left' | 'center' | 'right'
  vertical: 'top' | 'center' | 'bottom'
  opacity: number
}
export type Item = Box &
  Style & {
    id: string
    type: Kind
    text: string
    html?: string
    group?: string
    symbol?: string
    componentName?: string
    skipSlide?: boolean
    instance?: string
    locked?: boolean
    parent?: string
    collapsed?: boolean
    icon?: string
    url?: string
    src?: string
    a?: End
    b?: End
    bend?: Point
    route?: 'elbow' | 'curve' | 'straight'
    start?: Tip
    end?: Tip
    hop?: 'arc' | 'gap' | 'none'
    labels?: Label[]
    points?: Point[]
    erDomain?: string
    erRelation?: boolean
    tableStyle?: 'header' | 'column' | 'stripes' | 'plain' | 'solid'
    cells?: string[][]
    formats?: Record<string, Partial<Style>>
    cellHtml?: Record<string, string>
    cellImages?: Record<string, string>
    activations?: { top: number; height: number; depth: number }[]
    colSizes?: number[]
    rowSizes?: number[]
    details?: string
    tags?: string[]
    checked?: boolean
    value?: number
    flip?: boolean
    rotation?: number
    language?: string
    statusBar?: boolean
    keyboard?: boolean
    numbered?: boolean
    overrides?: string[]
  }
export type Scene = { items: Item[]; name: string }
export type View = Point & { z: number }
export function uid() {
  if (crypto.randomUUID) return crypto.randomUUID().slice(0, 12)
  // LAN HTTP pages can use getRandomValues outside a secure context.
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), (byte) => byte.toString(16).padStart(2, '0')).join('')
}
export const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n))
export const grid = (n: number, step = 12) => Math.round(n / step) * step
export const center = (b: Box): Point => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 })
export const contains = (b: Box, p: Point, margin = 0) =>
  p.x >= b.x - margin && p.y >= b.y - margin && p.x <= b.x + b.w + margin && p.y <= b.y + b.h + margin
export const intersects = (a: Box, b: Box) =>
  a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y
export function bounds(boxes: Box[]): Box {
  let x = Infinity,
    y = Infinity,
    right = -Infinity,
    bottom = -Infinity
  for (const b of boxes) {
    x = Math.min(x, b.x)
    y = Math.min(y, b.y)
    right = Math.max(right, b.x + b.w)
    bottom = Math.max(bottom, b.y + b.h)
  }
  return boxes.length ? { x, y, w: right - x, h: bottom - y } : { x: 0, y: 0, w: 0, h: 0 }
}
export function fromPoints(a: Point, b: Point): Box {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) }
}
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
export const plus = (a: Point, b: Point) => ({ x: a.x + b.x, y: a.y + b.y })
export const minus = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y })
