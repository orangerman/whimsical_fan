import { Graph, layout } from '@dagrejs/dagre'
import { isContainer, isFrame, isWire, kinds, notes, preset, type Kind } from './catalog.ts'
import { anchor, endpoints, indexItems, mindColumnGap, moved, opposite, sceneBox } from './geometry.ts'
import { bounds, center, contains, grid, minus, plus, uid } from './types.ts'
import type { Box, End, Item, Point, Side, Style } from './types.ts'

export const lineHeight = 1.32
export function textWidth(text: string, fontSize: number) {
  let units = 0
  for (const char of text) units += char.charCodeAt(0) > 255 ? 1 : 0.54
  return units * fontSize
}

export const style: Style = {
  fill: '#0d1114',
  stroke: '#596574',
  color: '#f8fafc',
  weight: 2,
  dash: 'solid',
  radius: 3,
  fontSize: 18,
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  align: 'center',
  vertical: 'center',
  opacity: 1,
}
export const styleOf = (i: Item) =>
  Object.fromEntries(Object.keys(style).map((k) => [k, i[k as keyof Style]])) as Style
export const blankCells = (r: number, c: number) => Array.from({ length: r }, () => Array<string>(c).fill(''))
export function create(type: Kind, p: Point, init: Partial<Item> = {}): Item {
  if (!kinds.includes(type)) throw Error('Unknown type ' + type)
  const [w, h, text = ''] = preset(type)
  const base: Item = { ...style, id: uid(), type, x: p.x, y: p.y, w, h, text }
  if (isWire(type) || isFrame(type))
    Object.assign(base, { fontSize: 16, fill: '#202a36', stroke: '#8593a3', weight: 1.5, radius: 5 })
  switch (type) {
    case 'note':
      Object.assign(base, {
        w: 240,
        h: 240,
        fill: '#a272d5',
        weight: 0,
        radius: 0,
        fontSize: 26,
        color: '#2c3743',
        align: 'left',
        vertical: 'top',
      })
      break
    case 'mind':
      Object.assign(base, { w: 152, h: 72, text: '思维导图', fill: '#2c3743', weight: 0, radius: 6, fontSize: 26 })
      break
    case 'button':
      Object.assign(base, { fill: '#505d6b', weight: 0, fontSize: 18, radius: 4 })
      break
    case 'tag':
      Object.assign(base, { fill: '#526ed2', weight: 0 })
      break
    case 'table':
      Object.assign(base, { cells: blankCells(2, 2), fontSize: 16, weight: 1, align: 'left' })
      break
    case 'connector':
      Object.assign(base, {
        a: p,
        b: { x: p.x + 192, y: p.y },
        w: 192,
        h: 1,
        route: 'elbow',
        weight: 4,
        stroke: '#a4b0be',
        fontSize: 16,
        start: 'none',
        end: 'triangle',
        fill: 'transparent',
      })
      break
    case 'section':
      Object.assign(base, { fill: '#ffffff06', weight: 1 })
      break
    case 'text':
      Object.assign(base, { fill: 'transparent', weight: 0, fontSize: 24, align: 'left' })
      break
    case 'code':
      Object.assign(base, { align: 'left', fontSize: 15, vertical: 'top', language: 'Auto' })
      break
    case 'card':
      Object.assign(base, { fill: '#4685d1', weight: 0, radius: 2, fontSize: 18, align: 'left', vertical: 'top' })
      break
    case 'stack':
    case 'file':
    case 'link':
      Object.assign(base, {
        fill: type === 'stack' ? '#1b242f' : '#303c4b',
        weight: 0,
        radius: 8,
        fontSize: 17,
        align: 'left',
      })
      break
    case 'stroke':
      Object.assign(base, { stroke: '#70acff', weight: 4 })
      break
    case 'line':
    case 'cross':
    case 'bracket':
      base.stroke = '#a2afc1'
      break
    case 'overlay':
      Object.assign(base, { fill: '#02070b', opacity: 0.55, weight: 0 })
      break
    case 'lorem':
    case 'input':
    case 'textarea':
    case 'checkbox':
    case 'radio':
      base.align = 'left'
      break
  }
  if (init.cells) Object.assign(base, { w: init.cells[0]?.length * 144, h: init.cells.length * 48 })
  return { ...base, ...init }
}
export function connect(a: End, b: End, init: Partial<Item> = {}) {
  return create('connector', a, { a, b, ...init })
}
export function validate(items: Item[]) {
  const index = indexItems(items)
  if (index.size !== items.length) throw Error('Duplicate id')
  for (const i of items) {
    if (!i.id || !kinds.includes(i.type) || ![i.x, i.y, i.w, i.h].every(Number.isFinite) || i.w <= 0 || i.h <= 0)
      throw Error('Invalid item ' + i.id)
    if (i.type === 'connector') {
      for (const end of [i.a, i.b]) {
        if (!end || (end.id && (!index.has(end.id) || index.get(end.id)?.type === 'connector')))
          throw Error('Invalid connector endpoint ' + end?.id)
      }
    }
    if (i.type === 'stroke' && !i.points?.length) throw Error('Stroke needs points')
    if (i.erDomain && (i.type !== 'table' || i.cells?.[0]?.length !== 2)) throw Error('ER entities require two columns')
    if (i.type === 'table' && (!i.cells?.[0]?.length || i.cells.some((row) => row.length !== i.cells![0].length)))
      throw Error('Provide rectangular cells')
    if (i.parent) {
      const parent = index.get(i.parent)
      if (
        !parent ||
        !((i.type === 'mind' && parent.type === 'mind') || (i.type === 'card' && parent.type === 'stack'))
      )
        throw Error('Invalid parent ' + i.parent)
      let next: Item | undefined = parent
      for (let depth = 0; next; depth++) {
        if (next === i || depth > 500) throw Error('Cyclic or excessively deep hierarchy')
        next = next.parent ? index.get(next.parent) : undefined
      }
    }
  }
}
export function inContainer(item: Item, container: Item) {
  return item.type !== 'connector' && item.w <= container.w && item.h <= container.h && contains(container, center(item))
}
export function expand(items: Item[], ids: string[], includeContainers = true) {
  const set = new Set(ids)
  const children = new Map<string, string[]>()
  for (const i of items) {
    if (!i.parent) continue
    if (!children.has(i.parent)) children.set(i.parent, [])
    children.get(i.parent)!.push(i.id)
  }
  if (includeContainers) {
    const containers = items.filter((i) => isContainer(i.type) && set.has(i.id))
    for (const c of containers)
      for (const i of items)
        if (inContainer(i, c)) set.add(i.id)
  }
  for (const id of set) for (const child of children.get(id) || []) set.add(child)
  for (const i of items) if (i.a?.id && i.b?.id && set.has(i.a.id) && set.has(i.b.id)) set.add(i.id)
  return set
}
export function visibleItems(items: Item[]) {
  const collapsed = items.filter((i) => i.collapsed).map((i) => i.id)
  if (!collapsed.length) return items
  const family = expand(items, collapsed, false)
  const hidden = new Set(items.filter((i) => i.parent && family.has(i.parent)).map((i) => i.id))
  return items.filter(
    (i) =>
      !hidden.has(i.id) && !(i.type === 'connector' && (hidden.has(i.a?.id || '') || hidden.has(i.b?.id || ''))),
  )
}
export function removeItems(items: Item[], ids: string[]) {
  const set = expand(items, ids, false)
  return items.filter((i) => !set.has(i.id) && !set.has(i.a?.id || '') && !set.has(i.b?.id || ''))
}
export function copies(items: Item[], ids: string[], delta: Point) {
  const set = expand(items, ids),
    index = indexItems(items)
  const map = new Map([...set].map((id) => [id, uid()]))
  const groups = new Map<string, string>()
  return items
    .filter((i) => set.has(i.id))
    .map((i) => {
      if (i.group && !groups.has(i.group)) groups.set(i.group, uid())
      const copy = {
        ...i,
        id: map.get(i.id)!,
        parent: map.get(i.parent || ''),
        group: groups.get(i.group || ''),
        locked: false,
      }
      if (i.symbol && !i.instance) copy.instance = i.id
      if (i.type === 'connector') {
        const { a, b } = endpoints(i, index)
        const fix = (e: End, p: Point) =>
          e.id && map.has(e.id) ? { ...e, id: map.get(e.id) } : { x: p.x, y: p.y }
        copy.a = fix(i.a!, a)
        copy.b = fix(i.b!, b)
      }
      return moved(copy, delta)
    })
}
export function quickAdd(i: Item, side: Side, reverse = false) {
  const gap = i.type === 'note' ? 24 : 96
  const n = anchor(i, side, gap)
  const offset = anchor({ ...i, x: 0, y: 0 }, opposite(side))
  const child = {
    ...i,
    id: uid(),
    x: n.x - offset.x,
    y: n.y - offset.y,
    text: '',
    html: undefined,
    locked: false,
    group: undefined,
    instance: undefined,
    symbol: undefined,
    overrides: undefined,
  }
  if (i.type === 'note' || i.type === 'card') return [child]
  const a = { ...anchor(i, side), id: i.id, side },
    b = { ...n, id: child.id, side: opposite(side) }
  return [child, reverse ? connect(b, a) : connect(a, b)]
}
export function patchItems(items: Item[], ids: string[], patch: Partial<Item>) {
  const set = new Set(ids)
  const shared = { ...patch }
  if ('text' in shared && !('html' in shared)) shared.html = undefined
  return items.map((i) => (set.has(i.id) ? { ...i, ...shared } : i))
}

// Positions, local connections and structural IDs belong to each occurrence.
const localProperties = new Set([
  'id',
  'x',
  'y',
  'group',
  'instance',
  'symbol',
  'parent',
  'locked',
  'a',
  'b',
  'bend',
  'overrides',
])
export function syncInstances(before: Map<string, Item>, items: Item[]) {
  if (!items.some((i) => i.instance)) return items
  const index = indexItems(items)
  return items.map((item) => {
    if (!item.instance) return item
    const master = index.get(item.instance)
    if (!master?.symbol || master.symbol !== item.symbol)
      return { ...item, instance: undefined, symbol: undefined, componentName: undefined, overrides: undefined }
    const old = before.get(item.id)
    if (item === old && before.get(master.id) === master) return item
    const overridden = new Set(item.overrides)
    const fields = new Set([...Object.keys(item), ...Object.keys(master)] as (keyof Item)[])
    const synced = { ...item }
    for (const key of fields) {
      if (localProperties.has(key)) continue
      if (old?.instance === master.id && old[key] !== item[key]) {
        if (item[key] === master[key]) overridden.delete(key)
        else overridden.add(key)
      }
      if (!overridden.has(key)) Object.assign(synced, { [key]: master[key] })
    }
    if (overridden.has('text')) synced.html = item.html
    synced.overrides = [...overridden]
    return synced
  })
}
export function arrange(items: Item[], ids: string[], action: string) {
  const set = new Set(ids)
  const selected = items.filter((i) => set.has(i.id) && !i.locked)
  if (!selected.length) return items
  const others = items.filter((i) => !set.has(i.id) || i.locked)
  if (action === 'front') return [...others, ...selected]
  if (action === 'back') return [...selected, ...others]
  if (action === 'forward' || action === 'backward') {
    const result = [...items],
      step = action === 'forward' ? 1 : -1
    for (const i of step === 1 ? selected.reverse() : selected) {
      const k = result.indexOf(i),
        next = result[k + step]
      if (next && !set.has(next.id)) {
        result[k] = next
        result[k + step] = i
      }
    }
    return result
  }
  const nodes = selected.filter((i) => i.type !== 'connector')
  if (nodes.length < 2) return items
  const b = sceneBox(nodes)
  const vertical = ['top', 'middle', 'bottom', 'distributeY'].includes(action)
  const axis = vertical ? 'y' : 'x',
    size = vertical ? 'h' : 'w'
  const gap = (b[size] - nodes.reduce((n, i) => n + i[size], 0)) / (nodes.length - 1)
  let pos = b[axis]
  const moves = new Map<string, Point>()
  for (const i of nodes.sort((a, b) => a[axis] - b[axis])) {
    const factor = ['center', 'middle'].includes(action) ? 0.5 : ['right', 'bottom'].includes(action) ? 1 : 0
    const target = action.startsWith('distribute') ? pos : b[axis] + (b[size] - i[size]) * factor
    pos += gap + i[size]
    const delta = { x: 0, y: 0, [axis]: target - i[axis] }
    moves.set(i.id, delta)
    if (i.type === 'stack' || isContainer(i.type))
      for (const child of expand(items, [i.id])) if (!set.has(child)) moves.set(child, delta)
  }
  return items.map((i) => (moves.has(i.id) ? moved(i, moves.get(i.id)!) : i))
}
export function autoLayout(items: Item[], ids: string[], direction = 'LR') {
  const chosen = new Set(ids)
  const nodes = items.filter(
    (i) =>
      (!ids.length || chosen.has(i.id)) &&
      !i.locked &&
      i.type !== 'connector' &&
      !isContainer(i.type) &&
      i.type !== 'card',
  )
  if (!nodes.length) return items
  const area = sceneBox(nodes)
  const graph = new Graph({ multigraph: false })
    .setGraph({ rankdir: direction, nodesep: 48, ranksep: nodes.some((i) => i.erDomain) ? 200 : 96 })
    .setDefaultEdgeLabel(() => ({}))
  for (const i of nodes) graph.setNode(i.id, { width: i.w, height: i.h })
  for (const i of items) {
    const a = i.a?.id || i.parent,
      b = i.b?.id || i.id
    if (a && graph.hasNode(a) && graph.hasNode(b)) graph.setEdge(a, b)
  }
  layout(graph)
  const shifts = new Map<string, Point>()
  for (const i of nodes) {
    const p = graph.node(i.id)
    const delta = { x: grid(area.x + p.x! - i.w / 2) - i.x, y: grid(area.y + p.y! - i.h / 2) - i.y }
    shifts.set(i.id, delta)
    if (i.type === 'stack') for (const child of expand(items, [i.id])) shifts.set(child, delta)
  }
  return items.map((i) => (shifts.has(i.id) ? moved(i, shifts.get(i.id)!) : i))
}
export function layoutMind(items: Item[], node: Item) {
  const index = indexItems(items)
  let root = node
  while (root.parent && index.has(root.parent)) root = index.get(root.parent)!
  const children = new Map<string, Item[]>()
  for (const i of items)
    if (i.parent && i.type === 'mind') {
      if (!children.has(i.parent)) children.set(i.parent, [])
      children.get(i.parent)!.push(i)
    }
  const rowGap = 18
  const offsets = new Map<string, Point>()
  const visibleChildren = (i: Item) => (i.collapsed ? [] : children.get(i.id) || [])
  function measure(i: Item): Box {
    // Subtree bounds are relative to the node, including any descendants that turn back.
    const boxes = [{ x: 0, y: 0, w: i.w, h: i.h }]
    const kids = visibleChildren(i).map((child) => ({ child, box: measure(child) }))
    for (const left of [true, false]) {
      const side = kids.filter(({ child }) => !!child.flip === left)
      const height = side.reduce((sum, { box }) => sum + box.h + rowGap, -rowGap)
      // Keep the incoming line clear when children grow back towards the parent.
      let y = i.parent && left !== !!i.flip ? i.h + rowGap : (i.h - height) / 2
      for (const { child, box } of side) {
        const x = left ? -mindColumnGap - box.w : i.w + mindColumnGap
        offsets.set(child.id, minus({ x, y }, box))
        boxes.push({ ...box, x, y })
        y += box.h + rowGap
      }
    }
    return bounds(boxes)
  }
  function position(i: Item) {
    for (const item of visibleChildren(i)) {
      const child = { ...item, ...plus(i, offsets.get(item.id)!) }
      index.set(child.id, child)
      position(child)
    }
  }
  measure(root)
  position(root)
  return [...index.values()]
}
export function dropMind(items: Item[], id: string, targetId?: string) {
  const index = indexItems(items)
  const node = index.get(id)!
  const parent = index.get(targetId || node.parent || '')
  if (!parent || parent.type !== 'mind') return items
  const branch = expand(items, [id], false)
  if (branch.has(parent.id)) return items
  const flip = parent.parent ? !!parent.flip : center(node).x < center(parent).x
  const updated = { ...node, flip, parent: parent.id }
  const reordered = items
    .filter((i) => i !== node)
    .map((i) => {
      if (i === parent) return { ...i, collapsed: false }
      return branch.has(i.id) && i.type === 'mind' ? { ...i, flip } : i
    })
  const at = reordered.findIndex(
    (i) => i.parent === parent.id && !!i.flip === flip && center(i).y > center(updated).y,
  )
  reordered.splice(at < 0 ? reordered.length : at, 0, updated)
  let result = layoutMind(reordered, updated)
  if (node.parent && node.parent !== parent.id) {
    const old = result.find((i) => i.id === node.parent)
    if (old) result = layoutMind(result, old)
  }
  return result
}

export function mindAdd(items: Item[], node: Item, how: 'child' | 'sibling' | 'above' | 'parent', left = false) {
  const sibling = how === 'sibling' || how === 'above'
  const parent = sibling || how === 'parent' ? node.parent : node.id
  const child = create('mind', node, {
    parent,
    text: '',
    w: 120,
    h: 42,
    fontSize: 20,
    fill: 'transparent',
    stroke: node.stroke === '#596574' ? '#ae78ff' : node.stroke,
    flip: left || node.flip,
  })
  const result = items.map((i) =>
    i.id === node.id ? { ...i, parent: how === 'parent' ? child.id : i.parent, collapsed: false } : i,
  )
  result.splice(items.indexOf(node) + (how === 'above' ? 0 : 1), 0, child)
  return { items: layoutMind(result, child), child }
}

// Match the card's vertical padding and the optional 20px rows with their 8px gaps.
function cardInsets(i: Item) {
  return 24 + (i.tags?.length ? 28 : 0) + (i.details ? 28 : 0)
}
export function cardHeight(i: Item) {
  const width = Math.max(i.fontSize, i.w - 28 - 17 - 8) // padding, checkbox and gap
  let lines = 0
  for (const line of i.text.split('\n')) {
    lines += Math.max(1, Math.ceil(textWidth(line, i.fontSize) / width))
    if (lines >= 5) break
  }
  const title = Math.min(5, lines) * i.fontSize * lineHeight
  return Math.max(84, cardInsets(i) + Math.max(17, Math.ceil(title)))
}
export function cardTitleLines(i: Item) {
  // Existing or manually resized cards may have less room than a new card.
  return Math.max(1, Math.floor((i.h - cardInsets(i)) / (i.fontSize * lineHeight)))
}
export function stackCards(items: Item[], stackId: string) {
  const stack = items.find((i) => i.id === stackId)
  if (!stack) return items
  let y = stack.y + (stack.text ? 48 : 12)
  const result = items.map((i) => {
    if (i.parent !== stackId) return i
    const card = { ...i, x: stack.x + 12, y, w: stack.w - 24 }
    y += i.h + 12
    return card
  })
  const height = Math.max(stack.h, y - stack.y + 40)
  return result.map((i) => (i.id === stackId ? { ...i, h: height } : i))
}
export function dropCard(items: Item[], id: string) {
  const card = items.find((i) => i.id === id)!
  const stack = items.findLast((i) => i.type === 'stack' && contains(i, center(card)))
  const next = items.filter((i) => i.id !== id)
  const k = stack ? next.findIndex((i) => i.parent === stack.id && center(i).y > center(card).y) : -1
  next.splice(k < 0 ? next.length : k, 0, { ...card, parent: stack?.id })
  const result = card.parent ? stackCards(next, card.parent) : next
  return stack ? stackCards(result, stack.id) : result
}

const lightNotes = [
  '#ffffff',
  '#e7ebef',
  '#d1d5db',
  '#c3c9cf',
  '#b3d0ef',
  '#bdbaf7',
  '#c1a1e2',
  '#dfaeea',
  '#b3dfdb',
  '#a6cbc8',
  '#cfcac0',
  '#d5c1c1',
  '#e6b7be',
  '#f0cfb0',
  '#f7e9bf',
]
export function appearance(item: Item, light: boolean) {
  if (item.type === 'note') {
    const index = notes.indexOf(item.fill)
    return {
      ...item,
      fill: light ? lightNotes[index] || item.fill : item.fill,
      color: light ? item.color : index > 1 ? '#11171e' : item.color,
    }
  }
  if (!light) return item
  const { fill, color, stroke, type } = item
  const white = ['#0d1114', '#2c3743', '#1b242f', '#202a36', '#303c4b'].includes(fill)
  const darkText = white || fill === 'transparent' || ['section', 'text', 'connector', 'icon'].includes(type)
  return {
    ...item,
    fill: white ? '#ffffff' : type === 'section' ? '#e3e8ee80' : fill,
    color: darkText && color === '#f8fafc' ? '#2c3743' : color,
    stroke: stroke === '#596574' ? '#c6cfd9' : stroke === '#a4b0be' ? '#8c99a9' : stroke,
  }
}
