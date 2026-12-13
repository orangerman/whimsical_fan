import { autoLayout, connect, create } from './model.ts'
import { center, type Cardinality, type End, type Item, type Point, type Tip } from './types.ts'

export const cardinalities: Record<Cardinality, string> = {
  one: '||',
  zeroOrOne: 'o|',
  oneOrMany: '|{',
  zeroOrMany: 'o{',
}
export function cardinalityLabel(tip?: Tip) {
  switch (tip) {
    case 'one':
      return '1'
    case 'zeroOrOne':
      return '0..1'
    case 'oneOrMany':
      return '1..N'
    case 'zeroOrMany':
      return '0..N'
  }
}
function symbol(tip?: Tip) {
  return cardinalities[tip as Cardinality] || (tip === 'many' ? 'o{' : '||')
}
function reverse(value: string) {
  return value.split('').reverse().join('').replace('{', '}')
}
function cardinality(value: string) {
  return (Object.keys(cardinalities) as Cardinality[]).find((key) => cardinalities[key] === value)
}

export function field(value: string) {
  const [definition, comment] = value.split('"')
  const [name, ...rest] = definition.trim().split(/\s+/)
  const keys: string[] =
    rest
      .join(' ')
      .toUpperCase()
      .match(/\b(?:PK|FK|UK|NOT NULL)\b/g) || []
  if (/^NOT NULL\b/i.test(comment || '') && !keys.includes('NOT NULL')) keys.push('NOT NULL')
  if (name.startsWith('*') && !keys.includes('PK')) keys.unshift('PK')
  return { name: name.replace(/^\*/, ''), keys, comment }
}

const stem = (name: string) => name.toLowerCase().replace(/ies$/, 'y').replace(/s$/, '').replace(/[_-]/g, '')
function anchorFor(table: Item, other: Item, tip: Cardinality, opposite: Cardinality): End {
  const rows = table.cells!.map(([value], row) => ({ ...field(value), row })).slice(1)
  const foreign = rows.filter((f) => f.keys.includes('FK'))
  const named = rows.filter((f) => stem(f.name) === stem(other.cells![0][0]) + 'id')
  const primary = rows.filter((f) => f.keys.includes('PK'))
  const many = tip.endsWith('Many')
  let candidates = primary.length ? primary : rows.filter((f) => f.name.toLowerCase() === 'id')
  if (many || (!opposite.endsWith('Many') && named.length)) {
    candidates = named.length ? named : foreign
  }
  const row = candidates.length === 1 ? candidates[0].row : 0
  return { ...center(table), id: table.id, cell: [row, 0] }
}

const entity = String.raw`("[^"]+"|[\p{L}\p{N}_.-]+)(?:\s*\[\s*"?([^\]"]+)"?\s*\])?`
const relation = new RegExp(
  '^' + entity + String.raw`\s*([|o}]{2})(--|\.\.)([|o{]{2})\s*` + entity + String.raw`(?:\s*:\s*(.*))?$`,
  'u',
)
const declaration = new RegExp('^' + entity + String.raw`\s*(?:\{(.*))?$`, 'u')
const unquote = (s: string) => s.trim().replace(/^"|"$/g, '').replaceAll('#quot;', '"')

export function parseEr(lines: string[], at: Point, direction = 'LR') {
  const nodes = new Map<string, Item>()
  const links: { a: Item; b: Item; start: Cardinality; end: Cardinality; text: string; dashed: boolean }[] =
    []
  function table(raw: string, alias?: string) {
    const name = unquote(raw)
    let item = nodes.get(name)
    if (!item) {
      item = create('table', at, { text: name, cells: [[name, '']], erDomain: name, fill: '#1b242f' })
      nodes.set(name, item)
    }
    if (alias) item.cells![0][1] = unquote(alias)
    return item
  }
  let current: Item | undefined
  for (const raw of lines) {
    let line = raw.trim()
    if (!current) {
      const dir = line.match(/^direction\s+(LR|RL|TB|BT)$/i)
      if (dir) {
        direction = dir[1].toUpperCase()
        continue
      }
      const link = line.match(relation)
      if (link) {
        const [, left, alias, from, op, to, right, otherAlias, label] = link
        const start = cardinality(from.split('').reverse().join('').replace('}', '{'))
        const end = cardinality(to)
        if (start && end)
          links.push({
            a: table(left, alias),
            b: table(right, otherAlias),
            start,
            end,
            text: unquote(label || ''),
            dashed: op === '..',
          })
        continue
      }
      const match = line.match(declaration)
      if (!match) continue
      const item = table(match[1], match[2])
      if (match[3] === undefined) continue
      current = item
      line = match[3].trim()
    }
    const closed = line.endsWith('}')
    if (closed) line = line.slice(0, -1).trim()
    const attributes =
      /(\S+)\s+(\*?[\p{L}\p{N}_.-]+)((?:\s*,?\s*(?:PK|UK|FK|NOT NULL)\b)*)(?:\s+"([^"]*)")?/giu
    for (const [, type, name, keys, comment] of line.matchAll(attributes)) {
      current.cells!.push([
        name + (keys ? ' ' + keys.trim() : '') + (comment ? ' "' + comment + '"' : ''),
        type,
      ])
    }
    if (closed) current = undefined
  }
  const names = new Map([...nodes.keys()].map((name) => [stem(name), name]))
  for (const item of nodes.values()) {
    const cells = item.cells!
    const prefix = stem(item.text.split(/[_-]/)[0])
    item.erDomain = names.get(prefix) || item.text.split(/[_-]/)[0] || item.text
    const width = (s: string) => Array.from(s).reduce((w, ch) => w + (ch.charCodeAt(0) > 255 ? 18 : 10), 0)
    const left = Math.max(184, ...cells.map(([s]) => width(s.split('"')[0]) + 58))
    const right = Math.max(114, ...cells.map(([, s]) => width(s) + 32))
    item.colSizes = [left, right]
    item.w = left + right
    item.rowSizes = cells.map((_, k) => (k ? 40 : 52))
    item.h = 52 + (cells.length - 1) * 40
  }
  const edges = links.map(({ a, b, start, end, text, dashed }) =>
    connect(anchorFor(a, b, start, end), anchorFor(b, a, end, start), {
      erRelation: true,
      start,
      end,
      text,
      dash: dashed ? 'dashed' : 'solid',
      weight: 2,
      fontSize: 14,
    }),
  )
  return layoutDomains([...nodes.values()], edges, direction)
}

// Lay out each domain as one Dagre node, then expand its members in place.
function layoutDomains(tables: Item[], edges: Item[], direction: string) {
  const groups = new Map<string, Item[]>()
  const owner = new Map<string, Item>()
  const horizontal = direction === 'LR' || direction === 'RL'
  const axis = horizontal ? 'y' : 'x'
  const size = horizontal ? 'h' : 'w'
  const cross = horizontal ? 'w' : 'h'
  const gap = horizontal ? 64 : 160
  for (const table of tables) {
    const domain = table.erDomain!
    if (!groups.has(domain)) groups.set(domain, [])
    groups.get(domain)!.push(table)
  }
  const blocks = [...groups.values()].map((members) => {
    const block = { ...members[0], [size]: -gap }
    for (const table of members) {
      owner.set(table.id, block)
      block[size] += table[size] + gap
      block[cross] = Math.max(block[cross], table[cross])
    }
    return block
  })
  const links = edges.flatMap((edge) => {
    const a = owner.get(edge.a!.id!)!,
      b = owner.get(edge.b!.id!)!
    return a === b ? [] : [connect({ ...center(a), id: a.id }, { ...center(b), id: b.id })]
  })
  const placed = autoLayout([...blocks, ...links], [], direction)
  // Order members by their external neighbours to avoid crossing incoming links.
  const positions = new Map(placed.map((i) => [i.id, i[axis] + i[size] / 2]))
  const adjacent = new Map<string, number[]>()
  function neighbour(id: string, peer: string) {
    if (owner.get(id) === owner.get(peer)) return
    if (!adjacent.has(id)) adjacent.set(id, [])
    adjacent.get(id)!.push(positions.get(owner.get(peer)!.id)!)
  }
  for (const edge of edges) {
    neighbour(edge.a!.id!, edge.b!.id!)
    neighbour(edge.b!.id!, edge.a!.id!)
  }
  function average(i: Item) {
    const values = adjacent.get(i.id)
    return values ? values.reduce((a, b) => a + b) / values.length : positions.get(owner.get(i.id)!.id)!
  }
  for (const block of placed) {
    if (!block.erDomain) continue
    let pos = block[axis]
    for (const table of groups.get(block.erDomain)!.sort((a, b) => average(a) - average(b))) {
      table.x = block.x
      table.y = block.y
      table[axis] = pos
      pos += table[size] + gap
    }
  }
  return [...tables, ...edges]
}

export function convertEntity(items: Item[], table: Item) {
  const name = table.cells![0][0] || 'Entity'
  const cells = table.cells!.map((row, i) => (i ? row : [name, row[1]]))
  const entity = {
    ...table,
    cells,
    erDomain: name,
    text: name,
    fill: '#1b242f',
    colSizes: [184, 114],
    w: Math.max(table.w, 298),
  }
  const index = new Map(items.map((item) => [item.id, item]))
  index.set(entity.id, entity)
  return items.map((item) => {
    if (item === table) return entity
    if (item.a?.id !== table.id && item.b?.id !== table.id) return item
    const a = index.get(item.a!.id!),
      b = index.get(item.b!.id!)
    if (!a?.erDomain || !b?.erDomain) return item
    const start = item.start === 'many' ? 'zeroOrMany' : 'one'
    const end = item.end === 'many' ? 'zeroOrMany' : 'one'
    return {
      ...item,
      erRelation: true,
      start,
      end,
      weight: 2,
      a: item.a!.cell ? item.a : anchorFor(a, b, start, end),
      b: item.b!.cell ? item.b : anchorFor(b, a, end, start),
    } satisfies Item
  })
}

export function exportEr(items: Item[]) {
  const lines = ['erDiagram']
  const names = new Map<string, string>()
  const quote = (s: string) => '"' + s.replaceAll('"', '#quot;').replaceAll('\n', ' ') + '"'
  for (const item of items) {
    if (!item.erDomain) continue
    const [[raw, alias], ...rows] = item.cells!
    const name = /^[\p{L}\p{N}_.-]+$/u.test(raw) ? raw : quote(raw || item.id)
    names.set(item.id, name)
    const title = '  ' + name + (alias ? '[' + quote(alias) + ']' : '')
    lines.push(title + (rows.length ? ' {' : ''))
    for (const [value, type] of rows) {
      if (!value.trim()) continue
      const { name, keys, comment } = field(value)
      const constraints = keys.filter((key) => key !== 'NOT NULL').join(', ')
      // Mermaid only accepts PK, FK and UK. Carry nullability in the attribute comment.
      const note =
        keys.includes('NOT NULL') && !/^NOT NULL\b/i.test(comment || '')
          ? ('NOT NULL ' + (comment || '')).trim()
          : comment
      lines.push(
        '    ' + [type || 'string', name, constraints, note && quote(note)].filter(Boolean).join(' '),
      )
    }
    if (rows.length) lines.push('  }')
  }
  for (const edge of items) {
    const a = names.get(edge.a?.id || ''),
      b = names.get(edge.b?.id || '')
    if (!a || !b) continue
    const op = reverse(symbol(edge.start)) + (edge.dash === 'dashed' ? '..' : '--') + symbol(edge.end)
    lines.push('  ' + a + ' ' + op + ' ' + b + ' : ' + quote(edge.text))
  }
  return lines.join('\n')
}
