import type { PointerEvent as ReactPointer } from 'react'
import { board as b } from './board.ts'
import { isContainer, type Kind } from './catalog.ts'
import { commitEditor } from './editor.tsx'
import {
  anchor,
  attach,
  curvePoints,
  direction,
  itemBox,
  moved,
  project,
  resizeBox,
  resized,
  route,
  snapMove,
  type Guide,
} from './geometry.ts'
import { blankCells, connect, copies, dropCard, dropMind, patchItems, quickAdd, removeItems } from './model.ts'
import { ink } from './drawing.ts'
import { updateTable, type Axis } from './table.ts'
import {
  center,
  contains,
  distance,
  fromPoints,
  intersects,
  minus,
  plus,
  type Box,
  type End,
  type Item,
  type Point,
  type Side,
} from './types.ts'

type Action =
  | 'move'
  | 'resize'
  | 'box'
  | 'pan'
  | 'draw'
  | 'erase'
  | 'place'
  | 'connect'
  | 'bend'
  | 'reconnect'
  | 'label'
  | 'table'
  | 'zoom'
  | 'lasso'
  | 'cells'
type Gesture = {
  action: Action
  start: Point
  pixel: Point
  origin: Item[]
  source: Item[]
  selected: string[]
  view: typeof b.view
  moved: boolean
  selection: Set<string>
  bounds: Box
  target?: Item
  handle?: string
  point?: End
  side?: Side
  copy?: boolean
  dragLabel?: number
  path: Point[]
  axis?: Axis
  index?: number
}
const local = (e: { clientX: number; clientY: number }, rect: DOMRect) => ({
  x: e.clientX - rect.left,
  y: e.clientY - rect.top,
})
const modifiers = { space: false, grid: false, zoom: false }
export const held = modifiers
export const cursor = { x: 0, y: 0 }
export const overlay: {
  box?: Box
  ghost?: Item
  edge?: Item
  hover?: string
  erRow?: number
  guides: Guide[]
  measure?: Box
  lasso?: Point[]
  drag?: Gesture
} = { guides: [] }
const pointers = new Map<number, Point>()
let pinch: { start: number; z: number; world: Point } | undefined
let raf = 0
function refresh() {
  if (!raf)
    raf = requestAnimationFrame(() => {
      raf = 0
      b.render()
    })
}
export function cancelDrag(resetPointers = true) {
  if (resetPointers) {
    pointers.clear()
    pinch = undefined
  }
  if (overlay.drag) {
    b.scene = { ...b.scene, items: overlay.drag.origin }
    b.selection = overlay.drag.selected
    b.view = overlay.drag.view
  }
  clear()
}
function clear() {
  Object.assign(overlay, {
    drag: undefined,
    box: undefined,
    ghost: undefined,
    edge: undefined,
    hover: undefined,
    guides: [],
    measure: undefined,
    lasso: undefined,
  })
  b.busy = false
  b.render()
}
function start(action: Action, pixel: Point, extra: Partial<Gesture> = {}) {
  const g: Gesture = {
    action,
    start: b.world(pixel),
    pixel,
    origin: b.items,
    source: b.items,
    selected: b.selection,
    view: b.view,
    moved: false,
    selection: new Set(),
    bounds: b.box,
    path: [b.world(pixel)],
    ...extra,
  }
  overlay.drag = g
  overlay.ghost = undefined
  overlay.hover = undefined
  overlay.edge = undefined
  overlay.measure = undefined
  b.busy = true
  b.render()
  return g
}
const dataset = (el: Element, attr: string) =>
  el.closest<HTMLElement>('[data-' + attr + ']')?.getAttribute('data-' + attr)
export function hit(el: Element) {
  const id = dataset(el, 'id')
  return id ? b.index.get(id) : undefined
}
function placement(p: Point) {
  const kind = b.tool as Kind
  const item = b.make(kind, p)
  if (kind === 'section') item.text = '分区 ' + (b.layers.length + 1)
  if (kind === 'link' && pendingLink) {
    item.url = pendingLink
    item.text = pendingLink
  }
  return item
}
export let pendingLink = ''
export const setLink = (url: string) => {
  pendingLink = url
}
export function down(e: ReactPointer<HTMLDivElement>) {
  if (e.button === 2) return
  const el = e.target as Element
  if (el.closest('video, .edit-field, .float, .popup, .no-drag')) return
  const link = el.closest('a')
  if (link) {
    e.preventDefault()
    follow(link.getAttribute('href') || '')
    return
  }
  const pixel = local(e, e.currentTarget.getBoundingClientRect())
  pointers.set(e.pointerId, pixel)
  e.currentTarget.setPointerCapture(e.pointerId)
  if (pointers.size === 2) {
    cancelDrag(false)
    const [a, c] = [...pointers.values()]
    pinch = { start: distance(a, c), z: b.view.z, world: b.world(center(fromPoints(a, c))) }
    return
  }
  if (pinch) return
  e.preventDefault()
  commitEditor()
  const p = b.world(pixel)
  b.panel = ''
  b.menu = undefined
  if (held.space || e.button === 1 || b.tool === 'pan' || b.presentation >= 0) {
    start('pan', pixel)
    return
  }
  if (b.tool === 'zoom' || held.zoom) {
    start('zoom', pixel)
    return
  }
  const item = hit(el)
  const handle = dataset(el, 'handle')
  if (handle && b.current) {
    const current = b.current
    if (handle.startsWith('side:')) {
      const side = handle.split(':')[1] as Side
      const point = { ...anchor(current, side), side, id: current.id }
      start('connect', pixel, { point, target: current, side })
    } else if (handle === 'bend') start('bend', pixel, { target: current })
    else if (handle === 'a' || handle === 'b') start('reconnect', pixel, { handle, target: current })
    else if (handle.startsWith('table:')) {
      const [, axis, k] = handle.split(':')
      start('table', pixel, { target: current, axis: axis as Axis, index: +k })
    } else start('resize', pixel, { handle, selection: b.expanded() })
    return
  }
  if (b.tool === 'stroke' || b.tool === 'highlighter') {
    start('draw', pixel)
    return
  }
  if (b.tool === 'eraser') {
    start('erase', pixel)
    erase(p)
    return
  }
  if (b.tool === 'connector') {
    const end = attach(b.shown, p, 8 / b.view.z)
    start('connect', pixel, { point: end.id ? end : b.snap(p) })
    return
  }
  if (b.tool !== 'select') {
    const point = b.snap(p, held.grid)
    start('place', pixel, { target: placement(point), start: point })
    return
  }
  if (b.palette === 'draw') {
    start('lasso', pixel)
    return
  }
  if (b.palette) b.palette = ''
  if (!item) {
    start('box', pixel)
    if (!e.shiftKey) b.select([])
    return
  }
  if (dataset(el, 'addcard') != null && !item.locked) {
    b.addCard(item)
    return
  }
  if ((e.metaKey || e.ctrlKey) && item.type === 'connector') {
    const path = el.closest('svg')?.querySelector('path[stroke="transparent"]')
    if (path instanceof SVGPathElement) {
      const length = path.getTotalLength()
      path.animate(
        [
          { stroke: 'var(--blue)', strokeDasharray: '24 ' + length, strokeDashoffset: 24 },
          { stroke: 'var(--blue)', strokeDasharray: '24 ' + length, strokeDashoffset: -length },
        ],
        { duration: Math.max(380, length * 1.6), iterations: 2 },
      )
    }
    return
  }
  if ((e.metaKey || e.ctrlKey) && item.url) {
    follow(item.url)
    return
  }
  const already = b.selection.includes(item.id)
  const cell = dataset(el, 'cell')
  if (already && !item.locked && b.selection.length === 1 && b.cell && cell && !e.altKey) {
    const target = cell.split(',').map(Number) as [number, number]
    if (e.shiftKey) b.rangeEnd = target
    else b.cell = target
    start('cells', pixel, { target: item })
    return
  }
  if (!already || e.shiftKey || e.ctrlKey || e.metaKey) b.selectItem(item, e.shiftKey, e.metaKey || e.ctrlKey)
  if (item.locked || !b.selection.includes(item.id)) return
  if (cell && b.selection.length === 1) b.cell = cell.split(',').map(Number) as [number, number]
  const label = dataset(el, 'label')
  if (label != null) {
    start('label', pixel, { target: item, dragLabel: +label })
    return
  }
  if (dataset(el, 'toggle') != null) {
    b.patch({ checked: !item.checked }, [item.id])
    return
  }
  start('move', pixel, {
    selection: b.expanded(),
    target: item,
    copy: e.altKey,
    handle: dataset(el, 'tab') ?? dataset(el, 'star') ?? undefined,
  })
}
function erase(p: Point) {
  const ids = b.items
    .filter(
      (i) =>
        !i.locked &&
        i.type === 'stroke' &&
        contains(i, p, 24 / b.view.z) &&
        project(
          i.points!.map((q) => ({ x: q.x * i.w + i.x, y: q.y * i.h + i.y })),
          p,
        ).distance <
          18 / b.view.z + i.weight / 2,
    )
    .map((i) => i.id)
  if (ids.length) b.scene = { ...b.scene, items: removeItems(b.items, ids) }
}
function moveItems(g: Gesture, d: Point, e: ReactPointer) {
  if (g.copy && g.origin === g.source) {
    const copy = copies(g.origin, g.selected, { x: 0, y: 0 })
    g.source = g.origin.concat(copy)
    g.selection = new Set(copy.map((i) => i.id))
    b.selection = [...g.selection]
  }
  const locked = e.shiftKey ? (Math.abs(d.x) > Math.abs(d.y) ? 'y' : 'x') : undefined
  const offset = { ...d }
  if (locked) offset[locked] = 0
  const dropping = e.type === 'pointerup'
  const delta = dropping ? b.snap(offset, held.grid) : offset
  overlay.guides = []
  if (!held.grid && !e.ctrlKey && !e.metaKey && b.snapObjects && g.target?.type !== 'connector') {
    const box = { ...g.bounds, ...plus(g.bounds, offset) }
    const result = snapMove(
      box,
      g.source.filter((i) => !g.selection.has(i.id)),
      5 / b.view.z,
    )
    overlay.guides = result.guides.filter((guide) => guide.axis !== locked)
    // Keep the preview continuous. On drop, visible guides take priority over the grid.
    if (dropping) {
      for (const { axis } of overlay.guides) delta[axis] = offset[axis] + result.delta[axis]
    }
  }
  return g.source.map((i) => (g.selection.has(i.id) ? moved(i, delta) : i))
}
function previewSize(g: Gesture, p: Point, e: ReactPointer) {
  const item = g.target!
  let { x, y, w, h } = fromPoints(g.start, p)
  if (e.shiftKey && item.type !== 'line') {
    w = h = Math.max(w, h)
    x = p.x < g.start.x ? g.start.x - w : g.start.x
    y = p.y < g.start.y ? g.start.y - h : g.start.y
  }
  if (e.altKey) {
    x = g.start.x - w
    y = g.start.y - h
    w *= 2
    h *= 2
  }
  if (item.type === 'line') {
    const frame = (e.metaKey || e.ctrlKey) && g.origin.findLast((i) => isContainer(i.type) && contains(i, g.start))
    if (frame) {
      if (w >= h) {
        x = frame.x
        w = frame.w
        h = 0
      } else {
        y = frame.y
        h = frame.h
        w = 0
      }
    } else if (e.shiftKey) {
      if (w > h) h = 0
      else w = 0
    }
  }
  const min = item.type === 'line' ? 1 : 12
  const next = { ...item, x, y, w: Math.max(min, w), h: Math.max(min, h) }
  if (item.type === 'line') next.flip = (p.x - g.start.x) * (p.y - g.start.y) < 0
  if (item.type === 'table')
    next.cells = blankCells(
      Math.min(60, Math.max(1, Math.round(h / 40))),
      Math.min(30, Math.max(1, Math.round(w / 96))),
    )
  return next
}
export function move(e: ReactPointer<HTMLDivElement>) {
  const pixel = local(e, e.currentTarget.getBoundingClientRect())
  Object.assign(cursor, pixel)
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, pixel)
  if (pinch && pointers.size >= 2) {
    const [a, c] = [...pointers.values()],
      mid = center(fromPoints(a, c))
    const z = Math.max(0.05, Math.min(8, (pinch.z * distance(a, c)) / (pinch.start || 1)))
    b.view = { x: mid.x - pinch.world.x * z, y: mid.y - pinch.world.y * z, z }
    refresh()
    return
  }
  const g = overlay.drag
  const p = b.world(pixel)
  if (!g) {
    if (b.edit || b.presentation >= 0 || dataset(e.target as Element, 'handle')?.startsWith('side:')) return
    if (!['select', 'pan', 'zoom', 'connector', 'stroke', 'highlighter', 'eraser'].includes(b.tool)) {
      // Follow the pointer continuously until pointer-down applies grid snapping.
      overlay.ghost = placement(p)
      refresh()
    } else {
      const item = hit(e.target as Element)
      const hover = b.tool === 'connector' ? attach(b.shown, p, 8 / b.view.z).id : item?.id
      const cell = item?.erDomain ? dataset(e.target as Element, 'cell') : undefined
      const row = cell ? Number(cell.split(',')[0]) : undefined
      if (overlay.erRow !== row || overlay.hover !== hover || overlay.ghost || e.altKey !== !!overlay.measure) {
        overlay.ghost = undefined
        overlay.erRow = row
        overlay.hover = hover
        overlay.measure = e.altKey && item && b.current && item.id !== b.current.id ? item : undefined
        refresh()
      }
    }
    return
  }
  if (!g.moved && distance(pixel, g.pixel) < 3) return
  g.moved = true
  const delta = minus(p, g.start)
  const snapped = b.snap(p, held.grid)
  let items: Item[] | undefined
  switch (g.action) {
    case 'pan':
      b.view = { ...g.view, ...plus(g.view, minus(pixel, g.pixel)) }
      break
    case 'box':
    case 'zoom':
      overlay.box = fromPoints(g.start, p)
      break
    case 'place':
      overlay.ghost = previewSize(g, snapped, e)
      break
    case 'move':
      items = moveItems(g, delta, e)
      if (g.target?.type === 'mind' && g.selected.length === 1 && !g.copy) {
        overlay.hover = b.shown.findLast(
          (n) => n.type === 'mind' && !n.locked && !g.selection.has(n.id) && contains(n, p, 12 / b.view.z),
        )?.id
      }
      break
    case 'resize': {
      const next = resizeBox(g.bounds, snapped, g.handle!, e.shiftKey, e.altKey)
      items = g.origin.map((i) => (g.selection.has(i.id) ? resized(i, g.bounds, next) : i))
      break
    }
    case 'draw':
    case 'lasso':
      if (distance(g.path.at(-1)!, p) > 1 / b.view.z) g.path.push(p)
      if (g.action === 'lasso') overlay.lasso = g.path
      else overlay.ghost = ink(g.path, b.penColor, penWeight(), b.tool === 'highlighter', false)
      break
    case 'erase':
      erase(p)
      break
    case 'connect': {
      const a = g.point!
      const end = attach(b.shown, p, 12 / b.view.z, a.id)
      overlay.hover = end.id
      if (g.target?.type === 'mind') overlay.ghost = b.make('mind', p, { w: 120, h: 42, fontSize: 18 })
      const first = a.id && !a.side ? { ...a, side: direction(b.index.get(a.id)!, p) } : a
      overlay.edge = connect(first, end.id ? end : snapped)
      break
    }
    case 'reconnect': {
      const end = attach(b.shown, p, 12 / b.view.z, g.handle === 'a' ? g.target!.b?.id : g.target!.a?.id)
      overlay.hover = end.id
      items = patchItems(g.origin, g.selected, { [g.handle!]: end.id ? end : snapped })
      break
    }
    case 'bend':
      items = patchItems(g.origin, g.selected, { bend: snapped })
      break
    case 'label': {
      const i = g.target!
      const points = route(i, b.index)
      const { position } = project(i.route === 'curve' ? curvePoints(points) : points, p)
      const labels = i.labels?.slice() || []
      let text = i.text
      if (g.dragLabel === -1) {
        labels.push({ position, text })
        text = ''
      } else labels[g.dragLabel!] = { ...labels[g.dragLabel!], position }
      items = patchItems(g.origin, [i.id], { labels, text })
      break
    }
    case 'cells': {
      const cell = document.elementFromPoint(e.clientX, e.clientY)
      const key = cell && dataset(cell, 'cell')
      if (key && hit(cell) === g.target) b.rangeEnd = key.split(',').map(Number) as [number, number]
      break
    }
    case 'table': {
      const i = g.target!,
        col = g.axis === 'col'
      const values = col ? i.colSizes : i.rowSizes
      const size = values?.[g.index!] ?? (col ? i.w / i.cells![0].length : i.h / i.cells!.length)
      items = updateTable(g.origin, i, g.axis!, 'resize', g.index!, size + (col ? delta.x : delta.y))
      break
    }
  }
  if (items) b.scene = { ...b.scene, items }
  refresh()
}
function penWeight() {
  return b.tool === 'highlighter' ? (b.thick ? 36 : 20) : b.thick ? 9 : 4
}
function pointInside(p: Point, path: Point[]) {
  let inside = false
  for (let k = 0, j = path.length - 1; k < path.length; j = k++) {
    const a = path[k],
      c = path[j]
    if (a.y > p.y !== c.y > p.y && p.x < ((c.x - a.x) * (p.y - a.y)) / (c.y - a.y) + a.x) inside = !inside
  }
  return inside
}
export function up(e: ReactPointer<HTMLDivElement>) {
  pointers.delete(e.pointerId)
  if (pinch) {
    if (!pointers.size) pinch = undefined
    return
  }
  const g = overlay.drag
  if (!g) return
  const { edge, box, ghost, hover } = overlay
  let next = b.items
  if (g.action === 'move' && g.moved) {
    const pixel = local(e, e.currentTarget.getBoundingClientRect())
    next = moveItems(g, minus(b.world(pixel), g.start), e)
  }
  b.scene = { ...b.scene, items: g.origin }
  clear()
  const item = g.target
  switch (g.action) {
    case 'place':
      b.add(
        ghost || item!,
        item!.type !== 'stack' && !isContainer(item!.type) && item!.type !== 'link' && item!.type !== 'table',
      )
      return
    case 'connect':
      if (item && (!g.moved || item.type === 'mind')) b.quick(item, g.side!, e.shiftKey)
      else if (edge) {
        if (b.index.get(edge.a?.id || '')?.erDomain && b.index.get(edge.b?.id || '')?.erDomain)
          Object.assign(edge, { erRelation: true, start: 'one', end: 'zeroOrMany', weight: 2, fontSize: 14 })
        b.add(edge)
        b.render()
      } else b.close()
      return
    case 'box':
    case 'lasso': {
      if (!g.moved) return
      const ids = b.shown
        .filter(
          (i) =>
            !i.locked &&
            (box ? intersects(box, itemBox(i, b.index)) : pointInside(center(itemBox(i, b.index)), g.path)),
        )
        .map((i) => i.id)
      b.select(e.shiftKey ? [...g.selected, ...ids] : ids)
      return
    }
    case 'zoom':
      if (box) b.focus(box, 36, 8)
      else b.zoom(b.view.z * (e.altKey ? 0.5 : 2), g.pixel)
      return
    case 'draw':
      b.add(ink(g.path, b.penColor, penWeight(), b.tool === 'highlighter', b.detect), false)
      b.select([])
      return
    case 'move':
      if (!g.moved && item) {
        if (['switch', 'radio', 'checkbox'].includes(item.type)) b.patch({ checked: !item.checked }, [item.id])
        if (g.handle != null) b.patch({ value: +g.handle }, [item.id])
        if (['slider', 'progress'].includes(item.type))
          b.patch({ value: Math.round(((g.start.x - item.x) / item.w) * 100) }, [item.id])
        return
      }
      if (item?.type === 'card' && !g.copy) next = dropCard(next, item.id)
      if (item?.type === 'mind' && !g.copy && g.selected.length === 1) next = dropMind(next, item.id, hover)
      break
  }
  if (next !== g.origin) b.commit(next, g.action, b.selection)
}
export function doubleClick(e: React.MouseEvent<HTMLDivElement>) {
  const el = document.elementFromPoint(e.clientX, e.clientY) || (e.target as Element)
  if (b.presentation >= 0 || b.tool !== 'select' || el.closest('button, .editor, video, .no-drag, [data-handle]'))
    return
  const item = hit(el),
    point = b.world(local(e, e.currentTarget.getBoundingClientRect()))
  if (!item) {
    b.add(b.make(b.mode === 'card' ? 'card' : 'text', b.snap(point)))
    return
  }
  if (item.locked) return
  if (item.type === 'table') {
    const cell = dataset(el, 'cell')
    if (cell) b.startEdit(item, { cell: cell.split(',').map(Number) as [number, number] })
    return
  }
  if (item.type === 'connector') {
    const label = dataset(el, 'label')
    if (label != null) {
      b.startEdit(item, +label >= 0 ? { label: +label } : {})
      return
    }
    if (item.text) {
      const points = route(item, b.index)
      const { position } = project(item.route === 'curve' ? curvePoints(points) : points, point)
      const labels = [...(item.labels || []), { position, text: '' }]
      b.patch({ labels }, [item.id])
      b.startEdit(item, { label: labels.length - 1 })
      return
    }
  }
  if (item.type === 'card') {
    b.select([item.id])
    b.toggle('card')
    return
  }
  if (item.type === 'file' && item.src) {
    const a = document.createElement('a')
    a.href = item.src
    a.download = item.text
    a.click()
    return
  }
  if (item.type === 'link' && item.url) {
    follow(item.url)
    return
  }
  b.startEdit(item)
}
export function follow(url: string) {
  const id = url.split('#').at(-1)!
  const item = b.index.get(id)
  if (item) {
    b.select([id])
    b.fit([item])
    return
  }
  if (/^https?:\/\//i.test(url)) window.open(url, '_blank', 'noopener,noreferrer')
}
export function ghostFor(side: Side, reverse = false) {
  const i = b.current
  if (!i || overlay.drag || !b.showQuick || i.type === 'mind') return
  const children = quickAdd(i, side, reverse)
  overlay.ghost = children[0]
  overlay.edge = children[1]
  b.render()
}
export function clearGhost() {
  if (overlay.drag) return
  overlay.ghost = undefined
  overlay.edge = undefined
  overlay.hover = undefined
  overlay.measure = undefined
  b.render()
}
