import { board as b } from './board.ts'
import { workspace } from './workspace.ts'
import { cardKeys, keys, wireKeys, isShape, kinds, tools, title, type Kind, type Tool } from './catalog.ts'
import { commitEditor, isSaveShortcut } from './editor.tsx'
import { fitTextHeights } from './richText.ts'
import { cancelDrag, clearGhost, cursor, held, overlay } from './gesture.ts'
import { asMind, mermaid, outlineText, toMermaid } from './convert.ts'
import { layoutMind } from './model.ts'
import { marked } from 'marked'
import DOMPurify from 'dompurify'
import { moved } from './geometry.ts'
import { create, styleOf } from './model.ts'
import { parseTable, updateTable } from './table.ts'
import { uid, type Item, type Point, type Side } from './types.ts'

export function pick(name: string) {
  commitEditor()
  clearGhost()
  if (name === 'diagram' || name === 'wireframe' || name === 'cardMode') {
    b.changeMode(name === 'cardMode' ? 'card' : name)
    return
  }
  if (['file', 'image', 'video'].includes(name)) {
    chooseFile(name)
    return
  }
  if (name === 'timer' || name === 'link') {
    b.toggle(name)
    return
  }
  if (name === 'shapes') {
    b.choose(b.lastShape, 'shapes')
    return
  }
  if (name === 'card') {
    b.choose('card', 'card')
    return
  }
  if (name === 'note') {
    b.choose('note', 'note')
    return
  }
  if (name === 'draw') {
    b.choose('stroke', 'draw')
    return
  }
  if (['frames', 'components', 'more', 'icon'].includes(name)) {
    b.choose('select', name)
    return
  }
  b.choose(name as Tool)
}
export function chooseFile(kind: string, at?: Point) {
  const input = document.createElement('input')
  input.type = 'file'
  input.multiple = true
  if (kind !== 'file') input.accept = kind + '/*'
  input.onchange = () => {
    if (input.files) void importFiles([...input.files], at)
  }
  input.click()
}
export async function importFiles(files: File[], at?: Point) {
  b.imports++
  try {
    await addFiles(files, at)
  } catch {
    b.toast('无法读取文件')
  } finally {
    b.imports--
  }
}
function readDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}
async function addFiles(files: File[], at?: Point) {
  const table = b.current?.cells && b.cell && files.length === 1 ? b.current : undefined
  const cell = b.cell
  const mind = !at && b.current?.type === 'mind' && files.length === 1 ? b.current : undefined
  for (const [k, file] of files.entries()) {
    const type = file.type.startsWith('image/') ? 'image' : file.type.startsWith('video/') ? 'video' : 'file'
    const src = await readDataUrl(file)
    const init: Partial<Item> = { text: file.name, src }
    if (type === 'image') {
      const image = new Image()
      image.src = src
      try {
        await image.decode()
      } catch {
        b.toast('无法读取图片')
        continue
      }
      const scale = Math.min(1, 560 / image.width, 440 / image.height)
      init.w = image.width * scale
      init.h = image.height * scale
      if (table && cell && b.index.has(table.id)) {
        const current = b.index.get(table.id)!
        b.patch({ cellImages: { ...current.cellImages, [cell.join(',')]: src } }, [table.id])
        return
      }
      if (mind && b.index.has(mind.id)) {
        const w = Math.min(288, Math.max(112, init.w))
        b.patch({ src, w, h: (w * image.height) / image.width + 40 }, [mind.id])
        return
      }
    }
    const item = create(type, at || b.world(b.middle), init)
    if (!at) {
      item.x -= item.w / 2
      item.y -= item.h / 2
    }
    item.x += k * 24
    item.y += k * 24
    b.add(item, false)
  }
}
export const isTyping = (el: EventTarget | null) =>
  el instanceof HTMLElement &&
  !el.classList.contains('canvas-input') &&
  (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))
const arrows: Record<string, Side> = {
  ArrowUp: 'top',
  ArrowDown: 'bottom',
  ArrowLeft: 'left',
  ArrowRight: 'right',
}
export async function copyText(text: string, success: string) {
  try {
    if (navigator.clipboard) await navigator.clipboard.writeText(text)
    else {
      const previous = document.activeElement
      const input = document.createElement('textarea')
      input.value = text
      input.style.position = 'fixed'
      document.body.append(input)
      try {
        input.select()
        if (!document.execCommand('copy')) throw Error('复制失败')
      } finally {
        input.remove()
        if (previous instanceof HTMLElement) previous.focus({ preventScroll: true })
      }
    }
    b.toast(success)
  } catch {
    b.toast('无法访问剪贴板')
  }
}
const actions: Record<string, () => void> = {
  'Flip horizontally': () => {
    if (b.current) b.patch({ flip: !b.current.flip })
  },
  'Paste as': () => b.toggle('paste'),
  'Copy as Mermaid': () => {
    const ids = b.expanded()
    const items = ids.size ? b.items.filter((i) => ids.has(i.id)) : b.items
    void copyText(toMermaid(items), '已复制 Mermaid 代码')
  },
  Undo: () => b.travel(),
  Redo: () => b.travel(false),
  Duplicate: () => b.duplicate(),
  Group: () => b.group(),
  Ungroup: () => b.group(true),
  'Select all': () => b.select(b.shown.filter((i) => !i.locked).map((i) => i.id)),
  Delete: () => b.delete(),
  Copy: () => b.copy(),
  Cut: () => {
    b.copy()
    b.delete()
  },
  Paste: () => {
    if (b.copiedStyle || b.clipboard.length) b.paste(b.pasteAt)
    else b.toggle('paste')
  },
  'Copy style': () => {
    if (b.current) b.copiedStyle = styleOf(b.current)
  },
  'Paste style': () => {
    if (b.copiedStyle) b.patch(b.copiedStyle)
  },
  Lock: () => b.patch({ locked: true }),
  Unlock: () => b.patch({ locked: false }),
  'Create component': () => b.component(),
  'Create instance': () => b.duplicate(),
  'Reset overrides': () => b.resetInstances(),
  'Detach instance': () => b.component(true),
  'Save as default style': () => b.saveStyle(),
  'Bring to front': () => b.arrange('front'),
  'Send to back': () => b.arrange('back'),
  'Bring forward': () => b.arrange('forward'),
  'Send backward': () => b.arrange('backward'),
  'Auto layout': () => b.arrange('auto'),
  'Zoom to content': () => b.fit(),
  'Zoom to selection': () => b.fit(b.selected),
  'Wrap in section': () => b.wrapSection(),
  'Show minimap': () => {
    b.map = !b.map
  },
  'Toggle grid': () => {
    b.showGrid = !b.showGrid
  },
  'Toggle theme': () => {
    b.light = !b.light
  },
  Find: () => b.toggle('search'),
  'Keyboard shortcuts': () => b.toggle('help'),
  Present: () => b.present(),
  'Copy as image': () => void import('./snapshot.tsx').then((m) => m.copyImage()),
  'Copy link to object': () => {
    if (b.current) void copyText('#' + b.current.id, '已复制对象链接')
  },
  'Edit text': () => {
    if (b.current) b.startEdit(b.current)
  },
  'Add link': () => b.toggle('url'),
  'Toggle sidebar': () => {
    b.side = !b.side
  },
  'Show history': () => b.toggle('history'),
}
export const commandNames = Object.keys(actions)
export const commandKeys: Record<string, string> = {
  Undo: '⌘ Z',
  Redo: '⌘ ⇧ Z',
  'Select all': '⌘ A',
  Copy: '⌘ C',
  Paste: '⌘ V',
  Cut: '⌘ X',
  Duplicate: '⌘ D',
  Group: '⌘ G',
  Ungroup: '⌘ ⇧ G',
  Delete: '⌫',
  Lock: '⌘ ⇧ L',
  'Create component': '⌘ ⌥ K',
  'Detach instance': '⌘ ⌥ B',
  'Save as default style': '⌘ ⇧ D',
  'Copy style': '⌘ ⌥ C',
  'Copy as image': '⌘ ⇧ C',
  'Copy link to object': '⌘ ⌥ ⇧ C',
  'Zoom to content': '1',
  'Zoom to selection': '2',
  'Bring to front': ']',
  'Send to back': '[',
  'Bring forward': '⌘ ]',
  'Send backward': '⌘ [',
  Find: '⌘ F',
  'Edit text': 'Enter',
  'Add link': '⌘ ⇧ U',
  'Toggle sidebar': '⌘ E',
}
export function run(name: string) {
  if (name === 'Paste as' || name === 'Paste') b.pasteAt = b.menu ? b.world(b.menu) : undefined
  b.menu = undefined
  b.panel = ''
  if (actions[name]) actions[name]()
  else pick(name)
  b.render()
}
export const commands = [
  ...new Set([...tools, ...kinds.filter((t) => t !== 'stroke'), 'diagram', 'wireframe', ...commandNames]),
]
export const shortcut = (name: string) =>
  (name === 'pan' && '空格键') ||
  (b.mode === 'wireframe' ? wireKeys[name] : b.mode === 'card' ? cardKeys[name] : undefined) ||
  keys[name] ||
  commandKeys[name]
let previousKey = '',
  previousTime = 0
function keydown(e: KeyboardEvent) {
  if (workspace.outsideCanvas) return
  if (isSaveShortcut(e) && (workspace.folder || b.edit?.card)) {
    e.preventDefault()
    if (e.isComposing || e.keyCode === 229) return
    commitEditor()
    if (!workspace.folder) b.toast('卡片已更新，请选择项目工作区保存画板')
    else if (workspace.active && !e.shiftKey) void workspace.save()
    else void workspace.create(true)
    return
  }
  if (workspace.opening || e.isComposing || e.keyCode === 229 || isTyping(e.target)) return
  if (b.edit?.card && e.key !== 'Escape') return
  const cmd = e.metaKey || e.ctrlKey,
    shift = e.shiftKey,
    alt = e.altKey
  // Option produces accented symbols on many Mac keyboard layouts.
  const k =
    alt && e.code.startsWith('Key')
      ? e.code.slice(3).toLowerCase()
      : alt && e.code === 'Minus'
        ? '-'
        : alt && e.code === 'Equal'
          ? '='
          : e.key.toLowerCase()
  if (k === 'escape') {
    if (b.presentation >= 0) {
      if (document.fullscreenElement) void document.exitFullscreen()
      b.present(-1)
    } else if (overlay.drag) cancelDrag()
    else if (b.panel || b.menu || b.palette || b.tool !== 'select') {
      b.close()
      clearGhost()
    } else b.select([])
    return
  }
  if (b.presentation >= 0) {
    const diff = ['arrowright', 'arrowdown', ' '].includes(k) ? 1 : ['arrowleft', 'arrowup'].includes(k) ? -1 : 0
    if (diff) b.present(Math.max(0, b.presentation + diff))
    return
  }
  if (b.busy) return
  const now = Date.now(),
    last = now - previousTime < 650 ? previousKey : ''
  previousTime = now
  previousKey = k
  const use = (action: () => void) => {
    e.preventDefault()
    action()
    b.render()
  }
  const i = b.current
  if (i?.type === 'mind' && shift && k === 'x' && !cmd) {
    use(() => b.toggle('mind-icon'))
    return
  }
  if (cmd && b.cell && i?.cells && shift && ['backspace', 'delete'].includes(k)) {
    use(() => {
      const range = b.range!
      const col = range.firstRow === 0 && range.lastRow === i.cells!.length - 1 && range.firstCol === range.lastCol
      b.commit(
        updateTable(b.items, i, col ? 'col' : 'row', 'delete', col ? range.firstCol : range.firstRow),
        col ? '删除列' : '删除行',
      )
      b.cell = undefined
    })
    return
  }
  if (i?.type === 'mind' && (k === 'enter' || k === 'tab' || (cmd && k === '/'))) {
    use(() => {
      if (k === '/') b.patch({ collapsed: !i.collapsed })
      else b.branch(i, k === 'tab' ? 'child' : cmd ? 'above' : alt ? 'parent' : 'sibling')
    })
    return
  }
  const side = arrows[e.key]
  if (side && i) {
    if (alt && i.type === 'connector') return
    use(() => {
      if (alt) {
        b.quick(i, side, shift)
        return
      }
      if (i.cells && b.cell) {
        const [r, c] = b.rangeEnd || b.cell
        const next: [number, number] = [
          Math.min(i.cells.length - 1, Math.max(0, r + Number(side === 'bottom') - Number(side === 'top'))),
          Math.min(i.cells[0].length - 1, Math.max(0, c + Number(side === 'right') - Number(side === 'left'))),
        ]
        if (shift) b.rangeEnd = next
        else b.cell = next
        return
      }
      const step = shift ? b.step : 1,
        set = b.expanded()
      const d = {
        x: step * (Number(side === 'right') - Number(side === 'left')),
        y: step * (Number(side === 'bottom') - Number(side === 'top')),
      }
      b.commit(
        b.items.map((n) => (set.has(n.id) ? moved(n, d) : n)),
        '微移',
      )
    })
    return
  }
  if (cmd) {
    if (k === 'v') {
      if (b.copiedStyle) use(() => b.paste())
      return
    }
    if (alt && ['=', '-', '+'].includes(k) && i) {
      use(() => b.patch({ fontSize: Math.max(8, i.fontSize + (k === '-' ? -2 : 2)) }))
      return
    }
    if (k === 'k' && shift && i?.type === 'code') {
      use(() => b.toggle('lang'))
      return
    }
    if (k === 'k' && !alt) {
      use(() => b.toggle('commands'))
      return
    }
    if (k === 'a' && last === 'a') {
      use(() => b.select(b.shown.map((n) => n.id)))
      return
    }
    if (k === 'enter' && i?.type === 'card') {
      use(() => b.toggle('card'))
      return
    }
    const name: Record<string, string> = {
      z: shift ? 'Redo' : 'Undo',
      y: 'Redo',
      a: 'Select all',
      g: shift ? 'Ungroup' : 'Group',
      d: shift ? 'Save as default style' : 'Duplicate',
      f: 'Find',
      e: 'Toggle sidebar',
      l: shift ? (i?.locked ? 'Unlock' : 'Lock') : '',
      b: alt ? 'Detach instance' : '',
      k: alt ? 'Create component' : '',
      c: alt && shift ? 'Copy link to object' : alt ? 'Copy style' : shift ? 'Copy as image' : '',
      u: shift ? 'Add link' : '',
      '[': 'Send backward',
      ']': 'Bring forward',
    }
    if (name[k]) use(() => run(name[k]))
    return
  }
  if (alt) return
  if (k === ' ' || k === 'z') {
    use(() => {
      if (k === ' ') held.space = true
      else held.zoom = true
    })
    return
  }
  if (k === '`') {
    held.grid = true
    return
  }
  if (k === 'delete' || k === 'backspace') {
    use(() => {
      if (b.cell && i?.cells) b.clearCells()
      else b.delete()
    })
    return
  }
  if (k === 'enter' && i) {
    use(() => b.startEdit(i))
    return
  }
  if (k === '[' || k === ']') {
    use(() => b.arrange(k === '[' ? 'back' : 'front'))
    return
  }
  if (k === '/' || k === '?') {
    use(() => b.toggle(k === '/' ? 'commands' : 'help'))
    return
  }
  if (k === 'q') {
    use(() => {
      b.showQuick = !b.showQuick
    })
    return
  }
  if (k === '-' || k === '=' || k === '+') {
    use(() => b.zoom(b.view.z * (k === '-' ? 0.8 : 1.25)))
    return
  }
  const frame = b.mode === 'wireframe' && Object.keys(wireKeys).find((n) => wireKeys[n] === k)
  if (frame) {
    use(() => pick(frame))
    return
  }
  if (['0', '1', '2', '5', '7'].includes(k)) {
    use(() => {
      if (k === '1') b.fit()
      else if (k === '2') b.fit(b.selected)
      else b.zoom(k === '0' ? 1 : Number(k) / 10)
    })
    return
  }
  if (k === 'd' && b.mode === 'wireframe') {
    use(() => pick('line'))
    return
  }
  if (k === 'w') {
    use(() => b.changeMode(b.mode === 'wireframe' ? 'diagram' : 'wireframe'))
    return
  }
  if (shift && k === 'c') {
    use(() => b.changeMode('card'))
    return
  }
  if ((b.palette === 'draw' && ['e', 'h', 's'].includes(k)) || (shift && k === 'h')) {
    use(() => b.choose(k === 's' ? 'select' : k === 'e' ? 'eraser' : shift ? 'highlighter' : 'stroke', 'draw'))
    return
  }
  const modeKeys = b.mode === 'wireframe' ? wireKeys : b.mode === 'card' ? cardKeys : {}
  const key = k.toUpperCase()
  const match = (map: Record<string, string>, key: string) => Object.keys(map).find((n) => map[n] === key)
  const action = (last === 's' && match(keys, 'S ' + key)) || match(modeKeys, key) || match(keys, key)
  if (action)
    use(() => {
      if (isShape(action as Kind) && b.mode === 'diagram') {
        b.lastShape = action as Kind
        pick('shapes')
      } else pick(action)
    })
  else if (k.length === 1 && i) use(() => b.startEdit(i, { initial: e.key }))
}
let copyId = ''
function toClipboard(e: ClipboardEvent) {
  if (workspace.outsideCanvas || workspace.opening) return
  if (b.presentation >= 0 || isTyping(e.target) || !b.selection.length || !e.clipboardData) return
  const range = b.range
  if (b.current?.cells && range) {
    const rows = b.current.cells.slice(range.firstRow, range.lastRow + 1)
    const cells = rows.map((row) => row.slice(range.firstCol, range.lastCol + 1))
    e.preventDefault()
    e.clipboardData.setData('text/plain', cells.map((row) => row.join('\t')).join('\n'))
    if (e.type === 'cut') b.clearCells()
    return
  }
  b.copy()
  copyId = uid()
  e.preventDefault()
  e.clipboardData.setData('application/x-local-board', copyId)
  e.clipboardData.setData(
    'text/plain',
    b.selected
      .map((i) =>
        i.type === 'mind'
          ? outlineText(i, b.items)
          : i.cells?.map((r) => r.join('\t')).join('\n') || i.text || i.id,
      )
      .join('\n'),
  )
  if (e.type === 'cut') b.delete()
}
function paste(e: ClipboardEvent) {
  if (workspace.outsideCanvas || workspace.opening) return
  if (b.presentation >= 0 || !e.clipboardData) return
  if (isTyping(e.target)) {
    if (b.edit && e.clipboardData.files.length && (b.cell || b.current?.type === 'mind')) {
      e.preventDefault()
      commitEditor()
      void importFiles([...e.clipboardData.files])
    }
    return
  }
  const data = e.clipboardData
  e.preventDefault()
  if (data.files.length) {
    void importFiles([...data.files])
    return
  }
  if (copyId && data.getData('application/x-local-board') === copyId) {
    b.paste()
    return
  }
  const html = data.getData('text/html')
  if (/<table[\s>]/i.test(html)) {
    const fragment = DOMPurify.sanitize(html, {
      RETURN_DOM_FRAGMENT: true,
      ALLOWED_TAGS: ['table', 'tbody', 'tr', 'td', 'th', 'thead', 'tfoot'],
    })
    const rows = fragment?.querySelector('table')?.rows
    if (rows?.length) {
      const table = Array.from(rows, (row) =>
        Array.from(row.cells, (c) => c.textContent.replace(/[\t\r\n]+/g, ' ')),
      )
      const cols = table.reduce((m, row) => Math.max(m, row.length), 0)
      if (cols) {
        const tsv = table.map((row) => Array.from({ length: cols }, (_, k) => row[k] || '').join('\t')).join('\n')
        pasteText(tsv, 'Table')
        return
      }
    }
  }
  const text = data.getData('text/plain')
  if (!text) {
    b.paste()
    return
  }
  pasteText(text)
}
export async function pasteText(text: string, format = 'Auto') {
  const p = b.snap(b.pasteAt || b.world(cursor.x ? cursor : b.middle))
  b.pasteAt = undefined
  b.close()
  const fence = text.trim().match(/^`{3}(\w*)\s*\n([\s\S]*?)\n`{3}$/)
  if (format === 'Auto' && fence && fence[1] !== 'mermaid') {
    const code = fence[2],
      lines = code.split('\n')
    const w = Math.min(880, Math.max(300, ...lines.slice(0, 5000).map((l) => l.length * 9 + 40)))
    b.add(
      create('code', p, { text: code, language: fence[1] || 'Auto', w, h: Math.max(112, lines.length * 20 + 48) }),
      false,
    )
    return
  }
  if (format === 'Sticky notes' || format === 'Cards') {
    const rows = text
      .split(/\r?\n/)
      .map((line) => line.trim().replace(/^[-+*]\s+/, ''))
      .filter(Boolean)
    const items = rows.map((s, k) =>
      b.make(
        format === 'Cards' ? 'card' : 'note',
        { x: p.x + (k % 4) * 312, y: p.y + Math.floor(k / 4) * 264 },
        { text: s },
      ),
    )
    b.commit(
      [...b.items, ...items],
      '粘贴' + title(format),
      items.map((i) => i.id),
    )
    b.fit(items)
    return
  }
  if (format === 'Mind map' || (format === 'Auto' && b.current?.type === 'mind' && text.includes('\n'))) {
    const parent = b.current?.type === 'mind' ? b.current : undefined
    const added = asMind(text, p, parent)
    const items = [...b.items, ...added]
    b.commit(
      parent ? layoutMind(items, parent) : items,
      '粘贴思维导图',
      added.map((i) => i.id),
    )
    b.fit()
    return
  }
  if (format === 'Auto' || format === 'Mermaid') {
    try {
      const items = mermaid(text, p)
      if (items.length) {
        b.commit(
          [...b.items, ...items],
          '粘贴 Mermaid 图表',
          items.map((i) => i.id),
        )
        b.fit(items)
        return
      }
    } catch {
      b.toast('无法转换图表，已按文本粘贴。')
    }
  }
  const parsed = parseTable(text)
  const cells =
    format === 'Table'
      ? parsed ||
        text
          .trim()
          .split(/\r?\n/)
          .map((s) => [s])
      : format === 'Auto'
        ? parsed || (b.cell ? [text.split('\t')] : undefined)
        : undefined
  if (cells && b.cell && b.current?.cells) {
    const [r, c] = b.cell
    const dest = b.current.cells
    const width = Math.max(dest[0].length, c + cells[0].length),
      height = Math.max(dest.length, r + cells.length)
    if (b.current.erDomain && width > 2) {
      b.toast('ER 表格需要两列，分别为字段和类型。')
      return
    }
    const next = Array.from({ length: height }, (_, y) =>
      Array.from({ length: width }, (_, x) => cells[y - r]?.[x - c] ?? dest[y]?.[x] ?? ''),
    )
    const table = b.current
    const cellImages = { ...table.cellImages },
      cellHtml = { ...table.cellHtml }
    cells.forEach((row, y) =>
      row.forEach((_, x) => {
        const key = r + y + ',' + (c + x)
        delete cellHtml[key]
        delete cellImages[key]
      }),
    )
    b.patch({
      cells: next,
      cellImages,
      cellHtml,
      w: table.w + (width - dest[0].length) * 144,
      h: table.h + (height - dest.length) * 48,
    })
  } else if (cells) b.add(create('table', p, { cells }), false)
  else if (/^https?:\/\/\S+$/.test(text) || (text.startsWith('#') && b.index.has(text.slice(1))))
    b.add(create('link', p, { text, url: text }), false)
  else {
    const source =
      format === 'Bulleted list'
        ? text
            .split('\n')
            .map((s) => '- ' + s)
            .join('\n')
        : text
    const rich = format !== 'Plain text' && /(?:^|\n)(?:#+ |[-*+] |\d+\. )|\*\*|\[[^\]]+\]\(/.test(source)
    const html = rich
      ? marked
          .parse(source, { async: false, breaks: true })
          .replace(/<input [^>]*type="checkbox"[^>]*>/gi, (input) => (input.includes('checked') ? '☑' : '☐'))
      : undefined
    const w = rich ? 480 : Math.max(100, Math.min(480, text.length * 14))
    const item = create('text', p, { text, html, w, vertical: 'top' })
    b.imports++
    try {
      await fitTextHeights([item])
    } finally {
      b.imports--
    }
    b.add(item, false)
  }
}
export function bindKeys() {
  window.addEventListener('keydown', keydown)
  window.addEventListener('keyup', (e) => {
    if (e.key === ' ') held.space = false
    if (e.key.toLowerCase() === 'z') held.zoom = false
    if (e.key === '`') held.grid = false
    if (e.key === 'Alt') overlay.measure = undefined
    b.render()
  })
  window.addEventListener('blur', () => {
    held.space = held.grid = held.zoom = false
    if (b.busy) cancelDrag()
  })
  window.addEventListener('copy', toClipboard)
  window.addEventListener('cut', toClipboard)
  window.addEventListener('paste', paste)
}
