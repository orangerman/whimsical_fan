import { sizes, sum } from './geometry.ts'
import type { Item } from './types.ts'
export type Axis = 'row' | 'col'
export type TableAction = 'insert' | 'delete' | 'resize' | 'move' | 'asc' | 'desc'
export function updateTable(items: Item[], item: Item, axis: Axis, action: TableAction, k: number, value = 0) {
  const col = axis === 'col',
    dim = col ? 'w' : 'h',
    key = col ? 'colSizes' : 'rowSizes'
  const cells = item.cells!,
    length = col ? cells[0].length : cells.length
  if (item.erDomain && action !== 'resize') {
    const sorting = action === 'asc' || action === 'desc'
    if (col || (!sorting && k === 0) || (action === 'move' && value === 0)) return items
  }
  const order = Array.from({ length }, (_, i) => i)
  const widths = sizes(item, axis)
  if (action === 'delete' && length === 1) return items
  if (action === 'insert') order.splice(k, 0, -1)
  if (action === 'delete') order.splice(k, 1)
  if (action === 'move') order.splice(value, 0, ...order.splice(k, 1))
  if (action === 'resize') widths[k] = Math.max(24, value)
  if (action === 'asc' || action === 'desc') {
    const read = (n: number) => (col ? cells[value][n] : cells[n][value])
    if (item.erDomain) order.shift()
    order.sort(
      (a, b) => read(a).localeCompare(read(b), undefined, { numeric: true }) * (action === 'asc' ? 1 : -1),
    )
    if (item.erDomain) order.unshift(0)
  }
  const newSizes = order.map((n) => (n < 0 ? (col ? 144 : 48) : widths[n]))
  const next = col
    ? cells.map((row) => order.map((n) => row[n] ?? ''))
    : order.map((n) => cells[n] ?? Array(cells[0].length).fill(''))
  const position = ([r, c]: [number, number]): [number, number] =>
    col ? [r, order.indexOf(c)] : [order.indexOf(r), c]
  function remap<T>(values?: Record<string, T>) {
    if (!values) return
    const next: Record<string, T> = {}
    for (const [key, value] of Object.entries(values)) {
      const cell = position(key.split(',').map(Number) as [number, number])
      if (!cell.includes(-1)) next[cell.join(',')] = value
    }
    return next
  }
  return items.map((i) => {
    if (i.id === item.id)
      return {
        ...item,
        cells: next,
        formats: remap(item.formats),
        cellImages: remap(item.cellImages),
        cellHtml: remap(item.cellHtml),
        [key]: newSizes,
        [dim]: sum(newSizes),
      }
    if (i.a?.id !== item.id && i.b?.id !== item.id) return i
    const mapped = { ...i }
    for (const side of ['a', 'b'] as const) {
      const end = i[side]
      if (end?.id === item.id && end.cell) {
        const cell = position(end.cell)
        mapped[side] = { ...end, cell: cell.includes(-1) ? undefined : cell }
      }
    }
    return mapped
  })
}

export function parseTable(text: string) {
  const lines = text.replace(/\r?\n$/, '').split(/\r?\n/)
  if (lines.length < 2 && !lines[0].includes('\t')) return
  const separator = lines[0].includes('\t') ? '\t' : lines[0].includes('|') ? '|' : ','
  const rows = lines
    .filter((line) => separator !== '|' || !/^[\s|:-]+$/.test(line))
    .map((line) => {
      if (separator === '|')
        return line
          .replace(/^\s*\||\|\s*$/g, '')
          .split('|')
          .map((s) => s.trim())
      const row = ['']
      let quoted = false
      for (let k = 0; k < line.length; k++) {
        const char = line[k]
        if (char === '"') {
          if (quoted && line[k + 1] === '"') {
            row[row.length - 1] += '"'
            k++
          } else quoted = !quoted
        } else if (!quoted && char === separator) row.push('')
        else row[row.length - 1] += char
      }
      return row
    })
  if (rows[0]?.length > 1 && rows.every((row) => row.length === rows[0].length)) return rows
}
