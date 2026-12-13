import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import express from 'express'
import { WebSocketServer, WebSocket } from 'ws'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { kinds } from './src/catalog.ts'
import { workspaceRoutes, validName } from './workspaces.mjs'
import { bugTools, dispatchBug } from './bugs.mjs'
import { join } from 'node:path'
import { pluginDispatch } from './plugin.mjs'

const port = Number(process.env.BOARD_PORT || 4173)
const host = '127.0.0.1'
const base = `http://${host}:${port}`
const id = z
  .string()
  .regex(/^[a-zA-Z0-9_-]{1,100}$/)
  .refine((value) => !['__proto__', 'prototype', 'constructor'].includes(value))
const point = z.strictObject({ x: z.number(), y: z.number() })
const color = z.string().regex(/^(#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})|transparent)$/i)
const tip = z.enum(['none', 'arrow', 'triangle', 'dot', 'circle', 'diamond', 'filledDiamond', 'bar', 'many', 'one', 'zeroOrOne', 'oneOrMany', 'zeroOrMany'])
const end = z.union([
  id,
  point,
  z.object({
    id,
    offset: z.number().optional(),
    side: z.enum(['left', 'right', 'top', 'bottom']).optional(),
    cell: z.tuple([z.int().nonnegative(), z.int().nonnegative()]).optional(),
  }),
])
const fields = z
  .strictObject({
    x: z.number(),
    y: z.number(),
    w: z.number().positive(),
    h: z.number().positive(),
    text: z.string(),
    fill: color,
    stroke: color,
    color,
    weight: z.number().min(0).max(100),
    radius: z.number().nonnegative(),
    dash: z.enum(['solid', 'dashed', 'dotted']),
    fontSize: z.number().min(4).max(512),
    opacity: z.number().min(0).max(1),
    align: z.enum(['left', 'center', 'right']),
    vertical: z.enum(['top', 'center', 'bottom']),
    bold: z.boolean(),
    italic: z.boolean(),
    strike: z.boolean(),
    underline: z.boolean(),
    locked: z.boolean(),
    parent: id,
    group: id,
    collapsed: z.boolean(),
    checked: z.boolean(),
    flip: z.boolean(),
    rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
    details: z.string(),
    tags: z.array(z.string()),
    value: z.number(),
    keyboard: z.boolean(),
    statusBar: z.boolean(),
    numbered: z.boolean(),
    language: z.string(),
    tableStyle: z.enum(['header', 'column', 'stripes', 'plain', 'solid']),
    icon: z.string().regex(/^(lucide|mdi|logos|skill-icons|twemoji):[\w-]+$/),
    url: z.string().regex(/^(https?:\/\/|#)/i),
    cells: z.array(z.array(z.string()).min(1)).min(1),
    points: z.array(point).min(1).describe('Stroke points normalized to 0..1 inside its bounding box'),
    route: z.enum(['straight', 'curve', 'elbow']),
    start: tip,
    end: tip,
    hop: z.enum(['arc', 'gap', 'none']),
    bend: point,
    labels: z.array(z.object({ text: z.string(), position: z.number().min(0).max(1) })),
    src: z
      .string()
      .regex(/^data:(image\/(png|jpeg|webp|gif)|video\/(mp4|webm)|application\/pdf);base64,[\w+/=]+$/),
  })
  .partial()
const node = fields.extend({ id: id.optional(), type: z.enum(kinds.filter((k) => k !== 'connector')) })
const edge = fields.extend({ id: id.optional(), from: end, to: end })
const patch = z.object({ id, changes: fields.extend({ from: end.optional(), to: end.optional() }) })
const ids = z.array(id)
const session = z.string().optional().describe('Target from list_boards. Defaults to the active board.')
const revision = z
  .int()
  .nonnegative()
  .optional()
  .describe('Optional expected revision. A stale revision fails without applying changes.')
const common = { session, revision }
const arrangement = z.enum([
  'auto',
  'left',
  'right',
  'center',
  'top',
  'bottom',
  'middle',
  'distributeX',
  'distributeY',
  'front',
  'back',
  'forward',
  'backward',
  'group',
  'ungroup',
])
const graphOptions = { layout: z.enum(['LR', 'TB', 'RL', 'BT']).optional(), fit: z.boolean().optional() }
const packs = [
  () => import('@iconify-json/lucide'),
  () => import('@iconify-json/mdi'),
  () => import('@iconify-json/twemoji'),
  () => import('@iconify-json/logos'),
  () => import('@iconify-json/skill-icons'),
]
let library
function icons() {
  if (!library)
    library = Promise.all(
      packs.map(async (load) => {
        const { icons } = await load()
        const names = Object.keys(icons.icons)
        return { icons, names }
      }),
    ).then((packs) => {
      const names = [],
        chunks = []
      for (const { icons, names: keys } of packs) {
        for (let start = 0; start < keys.length; start += 64) {
          const slice = keys.slice(start, start + 64)
          for (const name of slice) names.push([icons.prefix + ':' + name, chunks.length])
          chunks.push({
            prefix: icons.prefix,
            width: icons.width,
            height: icons.height,
            icons: Object.fromEntries(slice.map((name) => [name, icons.icons[name]])),
          })
        }
      }
      return { names, chunks }
    })
  return library
}
const definitions = {
  ...bugTools,
  import_mermaid: [
    'Convert Mermaid source into editable board items and fit them in view. Supports flowchart, erDiagram, sequenceDiagram, mindmap, kanban and common structured diagrams.',
    { ...common, source: z.string().min(1), at: point.optional(), fit: z.boolean().optional() },
  ],
  export_mermaid: [
    'Read a Mermaid ER, flowchart or sequence representation of board objects.',
    { session, ids: ids.optional() },
  ],
  search_icons: [
    'Search the offline icon library by keyword. Use returned names in the icon field.',
    { query: z.string(), limit: z.int().positive().max(100).optional() },
  ],
  list_boards: ['List open local boards and their temporary session IDs.', {}],
  get_board: [
    'Read board, selection, viewport and revision. Coordinates are canvas pixels. Binary media are omitted.',
    { session, ids: ids.optional(), query: z.string().optional(), compact: z.boolean().optional() },
  ],
  draw_diagram: [
    'Create nodes and connectors in one undo step. Supply short node IDs, then use from/to IDs. Automatically lays out nodes when coordinates are omitted.',
    { ...common, nodes: z.array(node).min(1), edges: z.array(edge).optional(), ...graphOptions },
  ],
  create_items: [
    'Place shapes, text, notes, mind nodes, cards, tables or wireframes. Child nodes use parent ID. Returns created IDs.',
    { ...common, items: z.array(node).min(1), ...graphOptions },
  ],
  connect: [
    'Connect object IDs or points. Attachment follows objects. Optional text, route, independent start/end tips.',
    { ...common, edges: z.array(edge).min(1) },
  ],
  update_items: [
    'Edit content, move, resize, style or reattach by ID. Coordinates are absolute.',
    { ...common, updates: z.array(patch).min(1) },
  ],
  delete_items: [
    'Remove named objects, their children and attached edges. Undoable.',
    { ...common, ids: ids.min(1) },
  ],
  batch_edit: [
    'Apply creates, connects, updates and removals atomically, in that order. Optional layout and zoom to fit.',
    {
      ...common,
      items: z.array(node).optional(),
      edges: z.array(edge).optional(),
      updates: z.array(patch).optional(),
      remove: ids.optional(),
      name: z.string().optional(),
      ...graphOptions,
    },
  ],
  arrange: [
    'Align, distribute, group, reorder or auto-layout objects. Omitting IDs targets all objects.',
    { ...common, ids: ids.optional(), action: arrangement, direction: graphOptions.layout },
  ],
  set_view: [
    'Select objects, switch mode, fit all/selection or set viewport. zoom 1 means 100%.',
    {
      session,
      ids: ids.optional(),
      mode: z.enum(['diagram', 'wireframe', 'card']).optional(),
      fit: z.enum(['all', 'selection']).optional(),
      zoom: z.number().min(0.05).max(8).optional(),
      center: point.optional(),
    },
  ],
  history: [
    'Undo or redo edits from the shared local command history.',
    { ...common, action: z.enum(['undo', 'redo']), count: z.int().min(1).max(150).optional() },
  ],
  snapshot: ['Return a PNG of the board content or selected IDs, without UI.', { session, ids: ids.optional() }],
}
function makeServer(dispatch) {
  const server = new McpServer({ name: 'local-board', version: '1.0.0' })
  for (const [name, [description, schema]] of Object.entries(definitions)) {
    server.registerTool(
      name,
      {
        description,
        inputSchema: z.strictObject(schema),
        annotations: {
          readOnlyHint: ['list_boards', 'get_board', 'snapshot', 'search_icons', 'export_mermaid',
            'list_bug_boards', 'list_bugs', 'get_bug', 'wait_for_bug'].includes(name),
        },
      },
      async (args) => {
        try {
          const data = await dispatch(name, args)
          if (name === 'get_bug' && args.attachment !== undefined) {
            const [prefix, encoded] = data.data.split(',')
            const mimeType = prefix.slice(5, -7)
            if (mimeType.startsWith('image/'))
              return { content: [{ type: 'image', data: encoded, mimeType }] }
            if (/\.(txt|log|json|md|csv)$/i.test(data.name) || ['text/plain','application/json'].includes(mimeType))
              return { content: [{ type: 'text', text: Buffer.from(encoded, 'base64').toString('utf8') }] }
          }
          if (name === 'snapshot') return { content: [{ type: 'image', data: data.png, mimeType: 'image/png' }] }
          return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data }
        } catch (e) {
          return { isError: true, content: [{ type: 'text', text: e.message }] }
        }
      },
    )
  }
  return server
}
const sessions = new Map()
const requests = new Map()
function dispatch(tool, args) {
  if (Object.hasOwn(bugTools, tool)) {
    const root = process.env.BOARD_WORKSPACE_ROOT
    if (!root || !process.env.BOARD_WORKSPACE_KEY_FILE || !validName(args.project)) throw Error('请选择有效的服务器项目')
    return dispatchBug(join(root, args.project), tool, args)
  }
  if (tool === 'search_icons')
    return icons().then(({ names }) => ({
      icons: names
        .filter(([name]) => name.includes(args.query.toLowerCase()))
        .slice(0, args.limit || 20)
        .map(([name]) => name),
    }))
  const list = [...sessions.values()].sort((a, b) => b.active - a.active)
  if (tool === 'list_boards')
    return { boards: list.map(({ id, name, openId }) => ({ session: id, name, openId: openId ?? null })) }
  const target = args.session ? sessions.get(args.session) : list[0]
  if (!target || target.socket.readyState !== WebSocket.OPEN)
    throw Error('Open a board at ' + base + ' or use list_boards to choose a session.')
  const request = randomUUID()
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      requests.delete(request)
      reject(Error('Board timed out. Read get_board before retrying.'))
    }, 15000)
    requests.set(request, { target, resolve, reject, timer })
    target.socket.send(JSON.stringify({ request, tool, args }))
  })
}
async function serve() {
  const app = express()
  const lan = process.env.BOARD_LAN_HOST
  const servers = []
  const autoStarted = process.argv.includes('--auto-started')
  let idleTimer
  function resetIdleTimer() {
    if (!autoStarted) return
    clearTimeout(idleTimer)
    if (!sessions.size) idleTimer = setTimeout(() => servers.forEach((server) => server.close()), 5 * 60_000)
  }
  const origins = new Set([base, `http://localhost:${port}`])
  const isLocal = (req) => req.socket.localAddress === host
  function allowed(req) {
    const origin = 'http://' + req.headers.host
    if (isLocal(req)) return origins.has(origin) && (!req.headers.origin || origins.has(req.headers.origin))
    return origin === `http://${lan}:${port}` && (!req.headers.origin || req.headers.origin === origin)
  }
  app.use((req, res, next) => {
    if (!allowed(req)) return res.sendStatus(403)
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    next()
  })
  app.use('/api/workspaces', await workspaceRoutes(process.env.BOARD_WORKSPACE_ROOT, process.env.BOARD_WORKSPACE_KEY_FILE))
  app.use((req, res, next) => {
    if (!isLocal(req) && !['GET', 'HEAD'].includes(req.method)) return res.sendStatus(403)
    next()
  })
  app.use(express.json({ limit: '16mb' }))
  app.get('/icons/:part', async (req, res) => {
    const data = await icons()
    const part = req.params.part
    if (part === 'index') return res.json(data.names)
    if (!/^\d+$/.test(part) || !data.chunks[part]) return res.sendStatus(404)
    res.json(data.chunks[part])
  })
  app.post('/mcp', async (req, res) => {
    const mcp = makeServer(dispatch)
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    })
    res.on('close', () => {
      void transport.close()
      void mcp.close()
    })
    try {
      await mcp.connect(transport)
      await transport.handleRequest(req, res, req.body)
    } catch (error) {
      if (!res.headersSent)
        res.status(500).send({ jsonrpc: '2.0', error: { code: -32603, message: error.message }, id: null })
    }
  })
  app.all('/mcp', (_, res) => res.sendStatus(405))
  app.post('/stdio', async (req, res) => {
    if (req.headers.origin || !req.is('application/json')) return res.sendStatus(403)
    try {
      const { tool, args } = req.body
      if (!Object.hasOwn(definitions, tool)) throw Error('Unknown tool')
      res.json(await dispatch(tool, z.strictObject(definitions[tool][1]).parse(args)))
    } catch (e) {
      res.status(400).json({ error: e.message })
    }
  })
  const ws = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024 * 1024 })
  function upgrade(req, socket, head) {
    if (!isLocal(req) || req.url !== '/board') return socket.destroy()
    if (!req.headers.origin || !allowed(req)) return socket.destroy()
    ws.handleUpgrade(req, socket, head, (client) => ws.emit('connection', client))
  }
  ws.on('connection', (socket) => {
    const session = { id: randomUUID(), socket, active: Date.now(), name: 'untitled' }
    sessions.set(session.id, session)
    resetIdleTimer()
    socket.send(JSON.stringify({ session: session.id }))
    socket.on('error', () => socket.terminate())
    socket.on('close', () => {
      sessions.delete(session.id)
      resetIdleTimer()
      for (const [id, p] of requests)
        if (p.target === session) {
          clearTimeout(p.timer)
          requests.delete(id)
          p.reject(Error('Board closed'))
        }
    })
    socket.on('message', (data) => {
      try {
        const result = JSON.parse(data.toString())
        if (typeof result.openId === 'string' && /^[a-f0-9-]{36}$/.test(result.openId)) session.openId = result.openId
        if (result.active) session.active = Date.now()
        if (typeof result.name === 'string') session.name = result.name
        const pending = requests.get(result.request)
        if (pending?.target !== session) return
        clearTimeout(pending.timer)
        requests.delete(result.request)
        if (result.error) pending.reject(Error(result.error))
        else pending.resolve(result.data)
      } catch {
        socket.close(1007)
      }
    })
  })
  if (process.argv.includes('--dev')) {
    const { createServer } = await import('vite')
    const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'spa' })
    app.use(vite.middlewares)
  } else app.use(express.static(fileURLToPath(new URL('./dist', import.meta.url))))
  for (const address of new Set([host, lan].filter(Boolean))) {
    const http = createServer(app)
    servers.push(http)
    http.on('request', resetIdleTimer)
    http.on('listening', resetIdleTimer)
    http.on('upgrade', upgrade)
    http.listen(port, address, () => console.log(`Board http://${address}:${port}   MCP ${base}/mcp`))
  }
}
if (process.argv.includes('--stdio')) {
  const forward = async (tool, args) => {
    const response = await fetch(base + '/stdio', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tool, args }),
      redirect: 'error',
      signal: AbortSignal.timeout(tool === 'list_boards' ? 3000 : 20_000),
    })
    const result = await response.json()
    if (!response.ok) throw Error(result.error)
    return result
  }
  const plugin = process.argv.includes('--plugin')
  if (plugin) {
    definitions.open_board = [
      'Open a NEW blank Personal Board in the default browser. Use for new diagrams or if list_boards is empty. Pass the returned session to every edit and verify with snapshot. Refreshing or closing the tab clears it.',
      {},
    ]
    definitions.list_boards[0] =
      'List existing Personal Board tabs, most recently focused first. Use get_board before editing and pass the chosen session and revision. Use open_board for a new tab.'
  }
  const mcp = makeServer(plugin ? pluginDispatch(base, forward) : forward)
  await mcp.connect(new StdioServerTransport())
} else await serve()
