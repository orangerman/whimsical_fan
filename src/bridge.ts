import { mermaid, toMermaid } from './convert.ts'
import { board, type Board } from './board.ts'
import { title, type Kind } from './catalog.ts'
import { indexItems, itemBox, moved, sceneBox } from './geometry.ts'
import {
  autoLayout,
  arrange,
  connect,
  expand,
  layoutMind,
  patchItems,
  removeItems,
  stackCards,
  validate,
} from './model.ts'
import { minus, uid, type End, type Item, type Point } from './types.ts'

type InputEnd = string | End | { id: string; side?: End['side']; cell?: End['cell'] }
type Change = Partial<Item> & { from?: InputEnd; to?: InputEnd }
type Args = {
  source?: string
  at?: Point
  ids?: string[]
  revision?: number
  items?: (Partial<Item> & { type: Kind })[]
  nodes?: Args['items']
  edges?: Change[]
  updates?: { id: string; changes: Change }[]
  remove?: string[]
  name?: string
  mode?: Board['mode']
  fit?: boolean | string
  layout?: string
  direction?: string
  zoom?: number
  center?: Point
  action?: string
  count?: number
  query?: string
  compact?: boolean
}
function endpoint(e?: InputEnd): End {
  if (!e) throw Error('Missing connector endpoint')
  return { x: 0, y: 0, ...(typeof e === 'string' ? { id: e } : e) }
}
function ensure(items: Item[], ids: string[]) {
  const index = indexItems(items)
  for (const id of ids) if (!index.has(id)) throw Error('Unknown item ' + id)
}
function changeset(b: Board, tool: string, args: Args) {
  const nodes = args.nodes || args.items || []
  const focus = b.world(b.middle)
  const occupied = sceneBox(b.items, b.index)
  const below = b.items.length ? occupied.y + occupied.h + 120 : focus.y - 48
  const implicit = nodes.length > 0 && nodes.every((n) => n.x === undefined && n.y === undefined)
  const added = nodes.map((n, k) => {
    if (['image', 'video', 'file'].includes(n.type) && !n.src) throw Error('Provide src as a local data URI')
    if (n.cells && n.type !== 'table') throw Error('Only a table can contain cells')
    const p = b.snap({
      x: focus.x - 96 + ((k % 3) - 1) * 288,
      y: (implicit ? below : focus.y - 48) + Math.floor(k / 3) * 264,
    })
    return b.make(n.type, p, n)
  })
  const edges = (args.edges || []).map(({ from, to, ...init }) => connect(endpoint(from), endpoint(to), init))
  let items = [...b.items, ...added, ...edges]
  validate(items)
  for (const { id, changes } of args.updates || []) {
    const before = items.find((i) => i.id === id)
    if (!before) throw Error('Unknown item ' + id)
    const { from, to, ...patch } = changes
    if ((from || to) && before.type !== 'connector') throw Error('Only connectors have endpoints')
    if (from) patch.a = endpoint(from)
    if (to) patch.b = endpoint(to)
    if (patch.cells) {
      if (before.type !== 'table') throw Error('Only a table can contain cells')
      patch.formats = {}
      patch.cellImages = patch.cellHtml = undefined
      patch.colSizes = patch.rowSizes = undefined
    }
    if (patch.x !== undefined || patch.y !== undefined) {
      const delta = minus({ ...before, ...patch }, before)
      const affected = expand(items, [id])
      items = items.map((i) => (affected.has(i.id) ? moved(i, delta) : i))
    }
    items = patchItems(items, [id], patch)
  }
  const remove = tool === 'delete_items' ? args.ids : args.remove
  if (remove?.length) {
    ensure(items, remove)
    items = removeItems(items, remove)
  }
  validate(items)
  const created = [...added, ...edges].map((i) => i.id)
  const layout = args.layout || (tool === 'draw_diagram' && implicit ? 'LR' : undefined)
  if (layout) {
    const targets = added.length ? added.map((i) => i.id) : args.updates?.map((u) => u.id) || []
    items = autoLayout(items, targets, layout)
  }
  const touched = new Set([...created, ...(args.updates || []).map((u) => u.id)])
  const index = indexItems(items)
  const roots = new Set<string>()
  for (const old of b.items) {
    if (old.parent && index.has(old.parent) && (!index.has(old.id) || old.parent !== index.get(old.id)?.parent))
      roots.add(old.parent)
  }
  for (const i of items) {
    if (!touched.has(i.id)) continue
    if (i.type === 'mind' && !layout) {
      let root = i
      while (root.parent) root = index.get(root.parent)!
      roots.add(root.id)
    }
    if (i.type === 'stack') roots.add(i.id)
    if (i.type === 'card' && i.parent) roots.add(i.parent)
  }
  for (const id of roots) {
    const root = index.get(id)!
    items = root.type === 'stack' ? stackCards(items, id) : layoutMind(items, root)
  }
  const ids = created.filter((id) => index.has(id))
  b.commit(items, 'MCP · ' + title(tool), ids.length ? ids : b.selection, args.name)
  if (args.fit || (tool === 'draw_diagram' && args.fit !== false)) b.fit()
  return { created: ids }
}

export function execute(b: Board, tool: string, args: Args) {
  if (b.busy) throw Error('A pointer gesture is in progress. Retry after release.')
  if (args.revision !== undefined && b.revision !== args.revision)
    throw Error('Revision mismatch. Current revision ' + b.revision)
  if (args.ids) ensure(b.items, args.ids)
  const ids = args.ids ?? b.items.map((i) => i.id)
  let result: Record<string, unknown> = {}
  switch (tool) {
    case 'import_mermaid': {
      const bounds = sceneBox(b.items, b.index)
      const point = b.items.length ? { x: bounds.x, y: bounds.y + bounds.h + 100 } : b.world(b.middle)
      const items = mermaid(args.source || '', args.at || point)
      if (!items.length) throw Error('No editable diagram found')
      const created = items.map((i) => i.id)
      b.commit([...b.items, ...items], '导入 Mermaid 图表', created)
      if (args.fit !== false) b.fit(items)
      result = { created }
      break
    }
    case 'export_mermaid': {
      const selected = expand(b.items, ids)
      result = { source: toMermaid(b.items.filter((i) => selected.has(i.id))) }
      break
    }
    case 'get_board': {
      const query = args.query?.toLowerCase() || ''
      const items = ids
        .map((id) => b.index.get(id)!)
        .filter((i) =>
          [i.id, i.text, i.type, i.details, i.cells?.flat().join(' ')].join(' ').toLowerCase().includes(query),
        )
      result.items = items.map((i) => {
        const { src, html, cellImages, cellHtml, ...data } = i
        const { id, type, text, w, h, x, y, a, b: end } = data
        const rect = i.type === 'connector' ? itemBox(i, b.index) : { w, h, x, y }
        return args.compact
          ? { id, type, text, ...rect, a, b: end }
          : { ...data, ...rect, media: !!src, mediaCells: cellImages ? Object.keys(cellImages) : undefined }
      })
      break
    }
    case 'set_view':
      if (args.mode) b.changeMode(args.mode)
      if (args.ids) b.select(ids)
      if (args.fit) b.fit(args.fit === 'selection' ? b.selected : b.shown)
      if (args.zoom) b.zoom(args.zoom)
      if (args.center) b.focus({ ...args.center, w: 0, h: 0 }, 0, b.view.z)
      break
    case 'history':
      b.travel(args.action === 'undo', args.count || 1)
      break
    case 'arrange': {
      const action = args.action!
      let items: Item[]
      if (action === 'auto') items = autoLayout(b.items, ids, args.direction)
      else if (action === 'group' || action === 'ungroup')
        items = patchItems(b.items, ids, { group: action === 'group' ? uid() : undefined })
      else items = arrange(b.items, ids, action)
      b.commit(items, action, ids)
      break
    }
    default:
      result = changeset(b, tool, args)
  }
  return {
    ...result,
    revision: b.revision,
    name: b.scene.name,
    mode: b.mode,
    selection: b.selection,
    count: b.items.length,
    view: b.view,
    center: b.world(b.middle),
  }
}
export function openBridge() {
  let socket: WebSocket
  const openId = location.hash.match(/^#board=([a-f0-9-]{36})$/)?.[1]
  if (openId) history.replaceState(null, '', location.pathname + location.search)
  function announce() {
    if (socket.readyState === WebSocket.OPEN)
      socket.send(JSON.stringify({ active: document.hasFocus(), name: board.scene.name, openId }))
  }
  function open() {
    socket = new WebSocket('ws://' + location.host + '/board')
    socket.onopen = announce
    socket.onclose = () => {
      board.connected = false
      board.render()
      setTimeout(open, 1500)
    }
    socket.onmessage = async (event) => {
      const { request, tool, args, session } = JSON.parse(event.data)
      if (session) {
        board.connected = true
        board.session = session
        board.render()
        return
      }
      const client = socket
      try {
        if (
          (board.edit || board.renaming || board.panel === 'card' || board.panel === 'component') &&
          !['get_board', 'export_mermaid', 'snapshot'].includes(tool)
        )
          throw Error('Finish editing text before editing the board remotely.')
        let data
        if (tool === 'snapshot') {
          if (args.ids) ensure(board.items, args.ids)
          const { snapshot } = await import('./snapshot.tsx')
          data = { png: (await snapshot(args.ids)).split(',')[1] }
        } else data = execute(board, tool, args)
        client.send(JSON.stringify({ request, data }))
      } catch (e) {
        client.send(JSON.stringify({ request, error: String(e) }))
      }
    }
  }
  window.addEventListener('focus', announce)
  let name = board.scene.name
  board.subscribe(() => {
    if (board.scene.name !== name) {
      name = board.scene.name
      announce()
    }
  })
  open()
}
