import type { CSSProperties } from 'react'
import { bounds, intersects, type End, type Item } from './types.ts'
import { cardinalityLabel, field } from './er.ts'
import { sizes, sum, type Index } from './geometry.ts'
import { Glyph } from './icons.tsx'

const palette = ['#72b6ff', '#bf9aff', '#64d8bc', '#ffbc77', '#ff91ad', '#64cead', '#bc9aff']
function tint(name: string) {
  let hash = 0
  for (const char of name) hash = (hash * 33 + char.charCodeAt(0)) >>> 0
  return { '--er-color': palette[hash % palette.length] } as CSSProperties
}

export function overviewIndex(index: Index, selected?: Item) {
  const view = new Map(index)
  const keep = new Set([selected?.id, selected?.a?.id, selected?.b?.id])
  const linked = new Map<string, Set<number>>()
  for (const i of index.values()) {
    for (const end of [i.a, i.b]) {
      if (!end?.id || !end.cell) continue
      if (!linked.has(end.id)) linked.set(end.id, new Set())
      linked.get(end.id)!.add(end.cell[0])
    }
  }
  for (const i of index.values()) {
    if (!i.erDomain || keep.has(i.id)) continue
    const rowSizes = i.cells!.map(([s], r) => {
      if (!r) return 52
      const key = field(s).keys.some((k) => k === 'PK' || k === 'FK')
      return key || linked.get(i.id)?.has(r) ? 40 : 0
    })
    view.set(i.id, { ...i, h: sum(rowSizes), rowSizes })
  }
  return view
}

export function Domains({ items }: { items: Item[] }) {
  const tables = items.filter((i) => i.erDomain)
  const groups = new Map<string, Item[]>()
  for (const i of tables) {
    const name = i.erDomain!
    if (!groups.has(name)) groups.set(name, [])
    groups.get(name)!.push(i)
  }
  return [...groups].flatMap(([name, members]) => {
    const box = bounds(members)
    const split = members.length > 1 && tables.some((i) => i.erDomain !== name && intersects(box, i))
    return (split ? members : [box]).map(({ x, y, w, h }, k) => (
      <div
        key={name + ':' + k}
        className="er-domain"
        style={{ ...tint(name), left: x - 16, top: y - 36, width: w + 32, height: h + 46 }}
      >
        {name}
      </div>
    ))
  })
}

export function erFocus(items: Item[], target?: Item, row?: number) {
  if (!target?.erDomain && !target?.erRelation) return
  const rows = new Map<string, Set<number>>()
  const matches = (end?: End) => end?.id === target.id && (!row || end.cell?.[0] === row)
  const edges = items.filter((i) => i.erRelation && (i === target || matches(i.a) || matches(i.b)))
  if (!edges.length) return
  for (const i of edges) {
    for (const end of [i.a, i.b]) {
      if (!end?.id) continue
      if (!rows.has(end.id)) rows.set(end.id, new Set())
      rows.get(end.id)!.add(end.cell?.[0] || 0)
    }
  }
  return { rows, edges: new Set(edges) }
}

export function ErDetails({ edge, index }: { edge: Item; index: Index }) {
  function name(end: End) {
    const cells = index.get(end.id!)?.cells
    const value = end.cell?.[0] && cells?.[end.cell[0]]?.[0]
    return (cells?.[0][0] || '?') + (value ? '.' + field(value).name : '')
  }
  return (
    <div className="er-details">
      <span>{name(edge.a!)}</span>
      <strong>
        {cardinalityLabel(edge.start)} : {cardinalityLabel(edge.end)}
      </strong>
      <span>{name(edge.b!)}</span>
      {edge.text && <small>{edge.text}</small>}
    </div>
  )
}

export function Entity({
  i,
  hot,
  cell,
  editing,
  compact,
}: {
  i: Item
  hot?: Set<number>
  cell?: [number, number]
  editing: boolean
  compact: boolean
}) {
  const heights = sizes(i, 'row')
  const columns = sizes(i, 'col')
    .map((w) => w + 'px')
    .join(' ')
  return (
    <div
      className={'er-table' + (hot ? ' focused' : '')}
      style={{ ...tint(i.erDomain!), background: i.fill }}
    >
      {i.cells!.map((row, r) => {
        if (!heights[r]) return null
        const { name, keys, comment } = field(row[0])
        return (
          <div
            className={'er-row' + (hot?.has(r) ? ' hot' : '')}
            key={r}
            style={{ height: heights[r], gridTemplateColumns: compact ? '1fr' : columns }}
          >
            {row.map((value, c) => {
              if (compact && c) return null
              const selected = cell?.[0] === r && cell[1] === c
              return (
                <div
                  data-cell={r + ',' + c}
                  key={c}
                  className={selected ? 'picked' : ''}
                  title={comment || value}
                >
                  {!(editing && selected) &&
                    (!r ? (
                      <>
                        {!c && <Glyph name="table" size={18} />}
                        <span>{value}</span>
                      </>
                    ) : c ? (
                      <span>{value}</span>
                    ) : (
                      <>
                        {keys.map((key, k) => (
                          <b data-key={key} key={k}>
                            {key === 'NOT NULL' ? 'NN' : key}
                          </b>
                        ))}
                        <span>{name}</span>
                      </>
                    ))}
                </div>
              )
            })}
          </div>
        )
      })}
    </div>
  )
}
