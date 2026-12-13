import { parseEr, exportEr } from './er.ts'
import { autoLayout, connect, create, layoutMind, stackCards } from './model.ts'
import { sceneBox } from './geometry.ts'
import { uid, type Item, type Point, type Tip } from './types.ts'
import type { Kind } from './catalog.ts'

const label = (s: string) =>
  s
    .trim()
    .replace(/^["'`]|["'`]$/g, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/#quot;/g, '"')
const quote = (s: string) => '"' + s.replaceAll('"', '#quot;').replaceAll('\n', '<br/>') + '"'
function lineInfo(raw: string) {
  const line = raw.replace(/\t/g, '    ')
  const text = line
    .trim()
    .replace(/^(?:[-+*]|\d+[.)])\s+/, '')
    .replace(/^\[[ xX]\]\s*/, '')
  return { text, indent: line.length - line.trimStart().length }
}
export function outlineText(root: Item, items: Item[], level = 0): string {
  const title = '  '.repeat(level) + '- ' + root.text
  const children = items.filter((n) => n.parent === root.id)
  return [title, ...children.map((n) => outlineText(n, items, level + 1))].join('\n')
}
export function asMind(text: string, p: Point, parent?: Item, mermaid = false) {
  const rows = text
    .split(/\r?\n/)
    .filter((line) => line.trim() && !/^\s*(?:class |::icon)/.test(line))
    .map(lineInfo)
  if (!rows.length) return []
  const name = (s: string) => (mermaid ? s.replace(/^[\w-]*(?:\(+|\[+|\{+)(.*?)[\])}]+$/, '$1') : s)
  const single = rows.slice(1).every((r) => r.indent > rows[0].indent)
  const root = parent || create('mind', p, { text: single ? name(rows.shift()!.text) : 'Mind map' })
  const result: Item[] = parent ? [] : [root]
  const stack = [{ node: root, indent: -1 }]
  for (const { text, indent } of rows) {
    while (stack.length > 1 && stack.at(-1)!.indent >= indent) stack.pop()
    const anchor = stack.at(-1)!.node
    const n = create('mind', p, {
      text: name(text),
      parent: anchor.id,
      w: Math.max(96, Math.min(460, text.length * 12 + 30)),
      h: 42,
      fontSize: 20,
      stroke: '#ad65ed',
      fill: 'transparent',
    })
    result.push(n)
    stack.push({ node: n, indent })
  }
  return parent ? result : layoutMind(result, root)
}
const wrappers: Record<string, [string, string]> = {
  rectangle: ['[', ']'],
  pill: ['([', '])'],
  circle: ['((', '))'],
  diamond: ['{', '}'],
  hexagon: ['{{', '}}'],
  cylinder: ['[(', ')]'],
  parallelogram: ['[/', '/]'],
  parallelogramLeft: ['[\\', '\\]'],
  trapezoid: ['[/', '\\]'],
}
function shape(raw: string) {
  const expression = raw.trim().replace(/:::[\w-]+$/, '')
  const id = expression.match(/^(?:[\p{L}\p{N}_.$-]+|\[\*\])/u)?.[0] || expression
  const rest = expression.slice(id.length).trim()
  let type: Kind = 'rectangle',
    text = id
  if (id === '[*]') return { id: 'initial', type: 'circle' as const, text: '' }
  if (rest.startsWith('@{')) {
    const names: Record<string, Kind> = {
      stadium: 'pill',
      circle: 'circle',
      diam: 'diamond',
      diamond: 'diamond',
      cyl: 'cylinder',
      hex: 'hexagon',
      tri: 'triangle',
      cloud: 'cloud',
      trap: 'trapezoid',
      doc: 'annotation',
    }
    type = names[rest.match(/shape:\s*([\w-]+)/)?.[1] || ''] || 'rectangle'
    text = rest.match(/label:\s*"([^"]+)"/)?.[1] || id
  } else if (rest) {
    const key = Object.keys(wrappers)
      .reverse()
      .find((k) => rest.startsWith(wrappers[k][0]) && rest.endsWith(wrappers[k][1]))
    type = (key || 'rectangle') as Kind
    const [a, b] = wrappers[type]
    text = label(rest.slice(a.length, -b.length).replace(/^\[(.*)\]$/, '$1'))
  }
  return { id, type, text }
}
function sequence(lines: string[], p: Point) {
  const actors = new Map<string, Item>(),
    result: Item[] = []
  const actor = (id: string, text = id) => {
    if (!actors.has(id)) {
      const item = create('sequence', { x: p.x + actors.size * 264, y: p.y }, { text, w: 156 })
      actors.set(id, item)
      result.push(item)
    }
    return actors.get(id)!
  }
  const active = new Map<string, number[]>()
  const frames: Item[] = []
  function activate(name: string, on: boolean, at: number) {
    const node = actor(name)
    const starts = active.get(name) || []
    if (on) starts.push(at)
    else if (starts.length) {
      const start = starts.pop()!
      node.activations = [
        ...(node.activations || []),
        { top: start - p.y, height: Math.max(24, at - start), depth: starts.length },
      ]
    }
    active.set(name, starts)
  }
  let y = p.y + 110
  for (const line of lines) {
    const declaration = line.match(/^(?:participant|actor)\s+(\S+)(?:\s+as\s+(.+))?$/i)
    if (declaration) {
      actor(declaration[1], declaration[2])
      continue
    }
    const activation = line.match(/^(activate|deactivate)\s+(\S+)/)
    if (activation) {
      activate(activation[2], activation[1] === 'activate', y - 36)
      continue
    }
    if (line === 'end' && frames.length) {
      const frame = frames.pop()!
      frame.h = Math.max(96, y - frame.y)
      y += 32
      continue
    }
    const message = line.match(/^([^:<>-]+?)\s*(<?-{1,2}(?:>>?|x|\))?)\s*([-+]?)(.+?)\s*:\s*(.*)$/)
    if (message) {
      const left = actor(message[1]),
        right = actor(message[4])
      if (message[3] === '+') activate(message[4], true, y)
      if (message[3] === '-') activate(message[1], false, y)
      const a = { id: left.id, x: left.x + left.w / 2, y, offset: y - p.y },
        b = { id: right.id, x: right.x + right.w / 2, y, offset: y - p.y }
      result.push(
        connect(a, b, {
          text: message[5],
          route: 'straight',
          dash: message[2].includes('--') ? 'dashed' : 'solid',
          weight: 2,
          end: message[2].includes('>>') ? 'triangle' : 'arrow',
        }),
      )
      y += 72
      continue
    }
    const note = line.match(/^Note\s+(?:over|left of|right of)\s+([^,:]+).*?:\s*(.*)$/i)
    if (note) {
      const node = actor(note[1])
      result.push(create('annotation', { x: node.x + 100, y: y - 36 }, { text: note[2], h: 72 }))
      y += 100
    } else if (/^(loop|alt|opt|par|else|critical|break|rect)\s/i.test(line)) {
      if (/^else\b/.test(line)) {
        result.push(create('text', { x: p.x - 20, y: y - 32 }, { text: line, fontSize: 16 }))
      } else {
        const frame = create(
          'section',
          { x: p.x - 32, y: y - 22 },
          { text: line, w: Math.max(1, actors.size) * 264, h: 72 },
        )
        result.push(frame)
        frames.push(frame)
      }
      y += 36
    }
  }
  for (const [name, starts] of active) while (starts.length) activate(name, false, y - 24)
  for (const frame of frames) frame.h = Math.max(96, y - frame.y)
  for (const i of actors.values()) i.h = y - p.y
  return result
}
function kanban(lines: string[], p: Point) {
  const result: Item[] = []
  let stack: Item | undefined,
    column = 0,
    indent = Infinity
  for (const raw of lines) {
    const { text, indent: depth } = lineInfo(raw)
    const info = shape(text.replace(/\s*@\{.*$/, ''))
    if (!stack || depth <= indent) {
      stack = create('stack', { x: p.x + column * 300, y: p.y }, { text: info.text, w: 276 })
      result.push(stack)
      column++
      indent = depth
    } else result.push(create('card', p, { text: info.text, parent: stack.id }))
  }
  return result.filter((i) => i.type === 'stack').reduce((items, i) => stackCards(items, i.id), result)
}
function styleRule(s: string): Partial<Item> {
  const patch: Partial<Item> = {}
  for (const pair of s.split(',')) {
    const [key, color] = pair.trim().split(':')
    if (!/^#[0-9a-f]{3,8}$/i.test(color)) continue
    if (key === 'fill' || key === 'stroke' || key === 'color') patch[key] = color
  }
  return patch
}
function diagram(lines: string[], p: Point, direction: string, kind: string) {
  const nodes = new Map<string, Item>(),
    edges: Item[] = []
  const groups: { name: string; id: string; members: Set<string> }[] = []
  const stack: typeof groups = []
  const classes = new Map<string, Partial<Item>>(),
    styled = new Map<string, string>()
  let table: Item | undefined
  const entity = /classdiagram|requirementdiagram/.test(kind)
  function node(raw: string, patch?: Partial<Item>) {
    const info = shape(raw),
      key = info.id
    if (!nodes.has(key)) {
      const type = entity ? 'table' : info.type
      const item = create(type, p, { text: info.text })
      if (entity) Object.assign(item, { cells: [[info.text, '']], h: 40, w: 240 })
      if (raw === '[*]') Object.assign(item, { w: 28, h: 28, fill: '#758498' })
      nodes.set(key, item)
    }
    const n = nodes.get(key)!
    if (info.text !== info.id && !entity) Object.assign(n, { type: info.type, text: info.text })
    if (raw.includes(':::')) styled.set(key, raw.split(':::')[1])
    if (patch) Object.assign(n, patch)
    if (stack.length) n.group = stack.at(-1)!.id
    for (const group of stack) group.members.add(n.id)
    return n
  }
  function edge(from: Item, to: Item, op: string, text = '') {
    const end: Tip = op.endsWith('o')
      ? 'circle'
      : op.endsWith('x')
        ? 'bar'
        : op.endsWith('>')
          ? 'triangle'
          : /[{}]/.test(op)
            ? 'many'
            : 'none'
    const start: Tip = op.startsWith('<')
      ? 'triangle'
      : op.startsWith('o')
        ? 'circle'
        : op.startsWith('||')
          ? 'bar'
          : 'none'
    edges.push(
      connect(
        { id: from.id, ...p },
        { id: to.id, ...p },
        {
          text: label(text),
          start,
          end,
          dash: op.includes('.') ? 'dashed' : 'solid',
          opacity: op === '~~~' ? 0 : 1,
        },
      ),
    )
  }
  for (let line of lines) {
    if (!line || /^(?:%%|direction |autonumber|click |columns |title |accTitle|accDescr)/i.test(line)) continue
    if (table) {
      if (line === '}') {
        table = undefined
        continue
      }
      const [type, ...rest] = line.split(/\s+/)
      table.cells!.push([rest.join(' '), type])
      table.h += 40
      continue
    }
    if (line === 'end' || line === '}') {
      stack.pop()
      continue
    }
    const group = line.match(/^(?:subgraph|group|[a-z]*_?boundary)\s*[(\s]\s*(.+)/i)
    if (group) {
      const entry = { name: label(group[1].replace(/.*\[(.+)\].*/, '$1')), id: uid(), members: new Set<string>() }
      groups.push(entry)
      stack.push(entry)
      continue
    }
    const styledLine = line.match(/^(classDef|style|class|linkStyle)\s+(\S+)\s+(.+)$/)
    if (styledLine) {
      const [, action, key, data] = styledLine
      if (action === 'classDef') classes.set(key, styleRule(data))
      else if (action === 'linkStyle') {
        if (edges[+key]) Object.assign(edges[+key], styleRule(data))
      } else if (action === 'style') Object.assign(node(key), styleRule(data))
      else for (const target of key.split(',')) styled.set(target, data)
      continue
    }
    const definition = line.match(/^(?:class |requirement |element )?([\w.-]+)\s*\{$/)
    if (entity && definition) {
      table = node(definition[1])
      continue
    }
    const c4 = line.match(/^(\w+)\(\s*([^,]+),\s*("[^"]*"|[^,]+)(?:,\s*"([^"]*)")?/)
    if (kind.startsWith('c4') && c4) {
      if (c4[1].startsWith('Rel')) edge(node(c4[2]), node(c4[3]), '-->', c4[4])
      else node(c4[2], { text: label(c4[3]), type: c4[1].startsWith('Person') ? 'pill' : 'rectangle' })
      continue
    }
    const declaration = line.match(/^(?:service|actor|usecase|state|junction)\s+(.+?)(?:\s+in\s+\S+)?$/)
    if (declaration) {
      const [, spec] = declaration
      const alias = spec.match(/^"(.+)" as (.+)$/)
      const id = alias?.[2] || spec.split(/[([]/)[0]
      node(id, {
        text: alias?.[1] || spec.match(/\[(.+?)\]/)?.[1] || id,
        type: line.startsWith('usecase') ? 'pill' : 'rectangle',
      })
      continue
    }
    if (kind === 'timeline' || kind === 'eventmodeling') {
      const [period, ...events] = line.split(/\s*:\s*/)
      const prev = [...nodes.values()].at(-1)
      const n = node('period' + nodes.size, {
        text: [period, ...events].join('\n'),
        h: Math.max(96, 36 * (events.length + 1)),
      })
      if (prev) edge(prev, n, '-->')
      continue
    }
    if (entity) {
      const relation = line.match(/^(\S+)\s+([|{}o.<>*:-]+)\s+(\S+)(?:\s*:\s*(.+))?$/)
      if (relation) {
        edge(node(relation[1]), node(relation[3]), relation[2], relation[4])
        continue
      }
      const attr = line.match(/^(\w+)\s*:\s*(.*)$/)
      if (attr) {
        const n = node(attr[1])
        n.cells!.push([attr[2], ''])
        n.h += 40
        continue
      }
    }
    if (kind === 'architecture-beta') line = line.replace(/:[LRTB]\s*<?--+>?\s*[LRTB]:/g, ' --> ')
    if (kind.startsWith('state')) line = line.replace(/\s*-->\s*([^:]+):\s*(.+)$/, ' -->|$2| $1')
    line = line.replace(/\s+(--|==|-\.)\s+([^|]*?)\s+(-->|==>|\.-?>)/g, ' $3|$2| ')
    const parts = line.split(/\s*((?:<?(?:--+|==+|-\.+-)[>xo]?|~~~)(?:\|[^|]*\|)?)\s*/)
    if (parts.length === 1 && kind === 'block-beta') {
      for (const token of line.match(/\w+(?:\[[^\]]*\])?/g) || []) node(token)
      continue
    }
    if (!parts[0]) continue
    let from = parts[0].split(/\s+&\s+/).map((n) => node(n))
    for (let k = 1; k < parts.length - 1; k += 2) {
      if (!parts[k + 1]) continue
      const [op, text] = parts[k].split('|')
      const to = parts[k + 1].split(/\s+&\s+/).map((n) => node(n))
      for (const a of from) for (const b of to) edge(a, b, op, text)
      from = to
    }
  }
  for (const [key, name] of styled) if (nodes.has(key)) Object.assign(nodes.get(key)!, classes.get(name))
  const items = autoLayout([...nodes.values(), ...edges], [], direction)
  for (const group of groups.reverse()) {
    const members = items.filter((i) => group.members.has(i.id))
    if (!members.length) continue
    const box = sceneBox(members)
    items.unshift(
      create(
        'section',
        { x: box.x - 28, y: box.y - 28 },
        { text: group.name, w: box.w + 56, h: box.h + 56, dash: 'dashed' },
      ),
    )
  }
  return items
}
function statements(text: string) {
  const lines: string[] = []
  let quoted = false,
    start = 0
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '"' && text[i - 1] !== '\\') quoted = !quoted
    if (text[i] === '\n' || (text[i] === ';' && !quoted && text.slice(i - 5, i) !== '#quot')) {
      lines.push(text.slice(start, i))
      start = i + 1
      quoted = false
    }
  }
  lines.push(text.slice(start))
  return lines
}
export function mermaid(source: string, at: Point) {
  const text = source
    .trim()
    .replace(/^```(?:mermaid)?\s*/i, '')
    .replace(/```$/, '')
    .replace(/^---[\s\S]*?\n---\s*/, '')
  const header = text.match(
    /^(graph|flowchart|sequenceDiagram|stateDiagram(?:-v2)?|erDiagram|classDiagram|requirementDiagram|C4\w+|architecture-beta|block-beta|usecase-beta|swimlane-beta|eventmodeling|timeline|mindmap|kanban)\b(?:[ \t]+(LR|RL|TB|BT|TD))?/i,
  )
  if (!header) return []
  const kind = header[1].toLowerCase()
  const raw = statements(text.slice(header[0].length)).filter((l) => l.trim() && !l.trim().startsWith('%%'))
  if (!raw.length || raw.length > 1400) return []
  if (kind === 'erdiagram') return parseEr(raw, at, header[2]?.toUpperCase())
  if (kind === 'mindmap') return asMind(raw.join('\n'), at, undefined, true)
  if (kind === 'kanban') return kanban(raw, at)
  if (kind === 'sequencediagram')
    return sequence(
      raw.map((s) => s.trim()),
      at,
    )
  const direction =
    header[2]?.toUpperCase() || (['timeline', 'eventmodeling', 'block-beta'].includes(kind) ? 'LR' : 'TB')
  return diagram(
    raw.map((s) => s.trim()),
    at,
    direction === 'TD' ? 'TB' : direction,
    kind,
  )
}
export function toMermaid(items: Item[]) {
  if (items.some((i) => i.erDomain) && items.every((i) => i.erDomain || i.type === 'connector'))
    return exportEr(items)
  const ids = new Map(items.filter((i) => i.type !== 'connector').map((i, k) => [i.id, 'n' + k]))
  const actor = items.some((i) => i.type === 'sequence')
  const lines = [actor ? 'sequenceDiagram' : 'flowchart LR']
  for (const i of items) {
    if (i.type === 'connector') continue
    const [left, right] = wrappers[i.type] || wrappers.rectangle
    const caption = i.text || i.cells?.flat().join(' ') || i.type
    if (actor) lines.push('  participant ' + ids.get(i.id) + ' as ' + caption)
    else lines.push('  ' + ids.get(i.id) + left + quote(caption) + right)
  }
  for (const i of items) {
    const a = ids.get(i.a?.id || i.parent || ''),
      b = ids.get(i.b?.id || i.id)
    if (!a || !b) continue
    const op = i.dash === 'dashed' ? '-.->' : i.end === 'none' ? '---' : '-->'
    const caption = i.type === 'connector' ? i.text : ''
    if (actor) lines.push('  ' + a + (i.dash === 'dashed' ? '-->>' : '->>') + b + ': ' + caption)
    else lines.push('  ' + a + ' ' + op + (caption ? '|' + quote(caption) + '|' : '') + ' ' + b)
  }
  return lines.join('\n')
}
