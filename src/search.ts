import { isContainer, title } from './catalog.ts'
import { inContainer } from './model.ts'
import type { Item } from './types.ts'

type Match = { text: string; field?: '标签' | '描述'; cell?: [number, number] }
export type SearchResult = Match & { item: Item; context: string }

function matchItem(item: Item, term: string): Match | undefined {
  if (!term) return { text: item.text }
  const includes = (value: string) => value.toLowerCase().includes(term)
  for (const [r, row] of item.cells?.entries() ?? []) {
    const c = row.findIndex(includes)
    if (c >= 0) return { text: row.filter(Boolean).join(' · '), cell: [r, c] }
  }
  const tag = item.tags?.find(includes)
  if (tag) return { text: tag, field: '标签' }
  if (includes(item.text)) return { text: item.text }
  if (item.details && includes(item.details)) return { text: item.details, field: '描述' }
  if (includes(item.type) || includes(title(item.type))) return { text: item.text }
  // Keep phrase searches that span adjacent cells or fields.
  if (term.includes(' ')) {
    const text = [item.text, item.type, title(item.type), item.details, item.cells?.flat().join(' ')].join(' ')
    if (includes(text)) return { text }
  }
}

function excerpt(text: string, term = '') {
  const index = Math.max(0, text.toLowerCase().indexOf(term))
  const start = Math.max(0, index - 10)
  const end = index + term.length + 36
  return (start ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '')
}

function tableHeader(item: Item, cell?: [number, number]) {
  if (!item.cells) return
  const column = item.tableStyle === 'column'
  const headers = column ? item.cells.map((row) => row[0]) : item.cells[0]
  const heading = cell && headers[column ? cell[0] : cell[1]]
  return excerpt(headers.filter(Boolean).join(' · '), heading?.toLowerCase())
}

export function searchItems(items: Item[], query: string) {
  const term = query.trim().toLowerCase()
  const containers = items
    .filter((i) => isContainer(i.type) && i.text)
    .sort((a, b) => a.w * a.h - b.w * b.h)
  const results: SearchResult[] = []
  for (const item of items) {
    const match = matchItem(item, term)
    if (!match) continue
    const section = containers.find((c) => c !== item && inContainer(item, c))
    const header = tableHeader(item, match.cell)
    const kind = title(item.type)
    const text = match.text || header || item.details || item.tags?.join(' · ') || kind
    const context = [kind, match.field, header, item.text, section?.text]
      .filter((value) => value && value !== text)
      .join(' / ')
    results.push({ ...match, item, text: excerpt(text, term), context })
    if (results.length === 500) break
  }
  return results
}
