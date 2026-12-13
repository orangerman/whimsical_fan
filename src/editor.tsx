import { useLayoutEffect, useRef } from 'react'
import DOMPurify from 'dompurify'
import { board, hasTitle, type Edit } from './board.ts'
import { cellBox, curvePoints, route, onPath } from './geometry.ts'
import { clamp, type Item, type Style } from './types.ts'
import { appearance, cardHeight, lineHeight, textWidth } from './model.ts'
import { isFrame } from './catalog.ts'

export const clean = (html: string) =>
  DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [
      'b',
      'i',
      'u',
      's',
      'strike',
      'strong',
      'em',
      'div',
      'p',
      'ul',
      'ol',
      'li',
      'br',
      'code',
      'a',
      'font',
      'sub',
      'sup',
      'pre',
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'blockquote',
    ],
    ALLOWED_ATTR: ['href', 'color'],
  })
export const font = (i: Style) => ({
  color: i.color,
  fontSize: i.fontSize,
  fontWeight: i.bold ? 700 : 500,
  fontStyle: i.italic ? 'italic' : 'normal',
  textAlign: i.align,
  textDecoration: [i.strike ? 'line-through' : '', i.underline ? 'underline' : ''].join(' '),
  lineHeight,
})
export function plainText(i: Item, e: Edit) {
  if (e.cell) return i.cells?.[e.cell[0]]?.[e.cell[1]] || ''
  if (e.label !== undefined) return i.labels?.[e.label]?.text || ''
  return i.text
}
export function editTarget(i: Item, edit: Edit) {
  if (edit.cell) return cellBox(i, edit.cell)
  if (i.type === 'connector') {
    const pts = route(i, board.index)
    const pos = edit.label === undefined ? 0.5 : (i.labels?.[edit.label]?.position ?? 0.5)
    const point = onPath(i.route === 'curve' ? curvePoints(pts) : pts, pos)
    const width = clamp((plainText(i, edit).length + 2) * i.fontSize, 76, 320)
    return { x: point.x - width / 2, y: point.y - 12, w: width, h: 24 }
  }
  if (hasTitle(i)) return { x: i.x, y: i.y - 32, w: Math.max(150, i.w), h: 30 }
  if (i.type === 'stack') return { ...i, h: 48 }
  if (i.type === 'sequence') return { ...i, h: 50 }
  return i
}
export function finishEdit(el: HTMLDivElement, edit: Edit, cancel = false) {
  const i = board.index.get(edit.id)
  if (board.edit !== edit || !i) return
  board.edit = undefined
  const text = el.innerText.replaceAll('\u00a0', ' ').trimEnd()
  if (cancel) {
    board.render()
    return
  }
  if (edit.cell && i.cells) {
    const [r, c] = edit.cell
    const cells = i.cells.map((row) => row.slice())
    const key = r + ',' + c
    const html = el.querySelector('b,i,u,strike,s,strong,em,ol,ul,a,font,code') ? clean(el.innerHTML) : undefined
    if (cells[r] && (cells[r][c] !== text || i.cellHtml?.[key] !== html)) {
      cells[r][c] = text
      const cellHtml = { ...i.cellHtml }
      if (html) cellHtml[key] = html
      else delete cellHtml[key]
      board.patch({ cells, cellHtml, ...(i.erDomain && !r && !c ? { text } : {}) }, [i.id])
    }
  } else if (edit.label !== undefined) {
    const labels = i.labels!.map((l, k) => (k === edit.label ? { ...l, text } : l)).filter((l) => l.text)
    board.patch({ labels }, [i.id])
  } else if (!text && i.type === 'text') {
    board.commit(
      board.items.filter((n) => n.id !== i.id && n.a?.id !== i.id && n.b?.id !== i.id),
      '移除空文本',
      [],
    )
  } else {
    const html = el.querySelector('b,i,u,strike,s,strong,em,ol,ul,a,font,code,h1,h2,h3,h4,h5,h6,blockquote')
      ? clean(el.innerHTML)
      : undefined
    const patch: Partial<Item> = { text, html }
    if ((i.type === 'mind' && !i.src) || i.type === 'text') {
      const width = Math.max(...text.split('\n').map((line) => textWidth(line, i.fontSize)))
      patch.w = clamp(width + (i.type === 'mind' ? 44 : 16) + (i.icon ? 36 : 0), i.type === 'mind' ? 100 : 32, 620)
      patch.h = Math.max(
        i.type === 'mind' ? (i.parent ? 42 : 72) : 32,
        (text.split('\n').length + Math.floor(width / 620)) * i.fontSize * lineHeight + 12,
      )
    } else if (i.type === 'note') {
      const width = Math.max(12, i.w - 28)
      const fit = Math.sqrt((width * Math.max(12, i.h - 28)) / Math.max(1, text.length * 0.85))
      patch.fontSize = clamp(Math.floor(fit), 14, Math.max(26, i.fontSize))
      patch.h = Math.max(i.h, Math.ceil((text.length * patch.fontSize * 0.8) / width) * patch.fontSize * lineHeight + 28)
    } else if (i.type === 'card') patch.h = Math.max(108, cardHeight({ ...i, text }))
    if (i.text !== text || i.html !== html) board.patch(patch, [i.id], '编辑文本')
  }
  board.render()
}
export const commitEditor = () => {
  if (board.edit?.card) return board.finishCard()
  const el = document.querySelector<HTMLDivElement>('.edit-field')
  if (board.edit && el) finishEdit(el, board.edit)
}
export const isSaveShortcut = (e: KeyboardEvent) => (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's'

export function Editor({ edit, item: i }: { edit: Edit; item: Item }) {
  const ref = useRef<HTMLDivElement>(null)
  const b = editTarget(i, edit)
  const simple = !!edit.cell || edit.label !== undefined || hasTitle(i)
  const shown = appearance(i, board.light)
  const format = edit.cell ? { ...shown, ...i.formats?.[edit.cell.join(',')] } : shown
  useLayoutEffect(() => {
    const el = ref.current!
    if (edit.cell && i.cellHtml?.[edit.cell.join(',')]) el.innerHTML = clean(i.cellHtml[edit.cell.join(',')])
    else if (!simple && i.html) el.innerHTML = clean(i.html)
    else el.textContent = plainText(i, edit)
    // Browsers can leave a placeholder line break after the last character is deleted.
    const content = () => el.innerHTML.replace(/^<br>$/, '')
    const original = content()
    function trackInput() {
      const dirty = content() !== original
      if (dirty === !!edit.dirty) return
      edit.dirty = dirty
      board.render()
    }
    if (edit.initial !== undefined) {
      el.textContent = edit.initial
      trackInput()
    }
    el.addEventListener('input', trackInput)
    el.focus({ preventScroll: true })
    const range = document.createRange()
    range.selectNodeContents(el)
    if (edit.initial !== undefined) range.collapse(false)
    const sel = getSelection()!
    sel.removeAllRanges()
    sel.addRange(range)
    return () => el.removeEventListener('input', trackInput)
  }, [edit])
  const row = edit.cell?.[0] || 0,
    col = edit.cell?.[1] || 0
  return (
    <div
      className="editor"
      style={{
        left: b.x,
        top: b.y,
        width: b.w,
        minHeight: b.h,
        ...font(format),
        alignItems: { center: 'center', top: 'flex-start', bottom: 'flex-end' }[format.vertical],
        padding: i.type === 'text' ? 4 : i.type === 'note' ? 16 : 8,
        ...(hasTitle(i) ? { padding: 0, fontSize: 16, textAlign: 'left' } : {}),
        ...(i.type === 'connector'
          ? { background: 'var(--canvas)', padding: 1, border: '1px solid var(--blue)' }
          : {}),
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        ref={ref}
        className="edit-field"
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-label="编辑文本"
        data-placeholder={i.type === 'card' ? '卡片标题' : '添加文本'}
        spellCheck={board.spellcheck && i.type !== 'code'}
        style={{ fontFamily: i.type === 'code' ? 'monospace' : undefined }}
        onBlur={(e) => finishEdit(e.currentTarget, edit)}
        onPaste={(e) => {
          if (e.clipboardData.files.length) return
          e.preventDefault()
          document.execCommand('insertText', false, e.clipboardData.getData('text/plain'))
        }}
        onKeyDown={(e) => {
          if (isSaveShortcut(e.nativeEvent)) return
          e.stopPropagation()
          if (e.nativeEvent.isComposing || e.keyCode === 229) return
          const cmd = e.ctrlKey || e.metaKey
          if (e.key === 'Escape') {
            e.preventDefault()
            finishEdit(e.currentTarget, edit)
            return
          }
          if (cmd && e.ctrlKey && ['[', ']'].includes(e.key)) {
            e.preventDefault()
            document.execCommand(e.key === '[' ? 'outdent' : 'indent')
            return
          }
          if (cmd && e.key === '\\') {
            e.preventDefault()
            document.execCommand('formatBlock', false, 'p')
            document.execCommand('removeFormat')
            return
          }
          if (i.type === 'code' && e.key === 'Tab') {
            e.preventDefault()
            document.execCommand('insertText', false, '  ')
            return
          }
          if (cmd && e.shiftKey && e.key.toLowerCase() === 'k' && i.type === 'code') {
            e.preventDefault()
            finishEdit(e.currentTarget, edit)
            board.toggle('lang')
            return
          }
          if (cmd && e.shiftKey && e.key.toLowerCase() === 'u') {
            e.preventDefault()
            finishEdit(e.currentTarget, edit)
            board.toggle('url')
            return
          }
          if (cmd && e.shiftKey && ['Digit7', 'Digit8'].includes(e.code)) {
            e.preventDefault()
            document.execCommand(e.code === 'Digit7' ? 'insertOrderedList' : 'insertUnorderedList')
            return
          }
          if (e.key === ' ' && ['*', '-', '1.', '_'].includes(e.currentTarget.innerText.trim())) {
            e.preventDefault()
            const key = e.currentTarget.innerText.trim()
            document.execCommand('selectAll')
            document.execCommand('delete')
            if (key === '_') document.execCommand('insertText', false, '☐ ')
            else document.execCommand(key === '1.' ? 'insertOrderedList' : 'insertUnorderedList')
            return
          }
          if (e.key !== 'Enter' && e.key !== 'Tab') return
          if (
            e.key === 'Enter' &&
            (e.shiftKey || (i.type === 'code' && !cmd) || (e.currentTarget.querySelector('li') && !cmd))
          )
            return
          e.preventDefault()
          finishEdit(e.currentTarget, edit)
          const current = board.index.get(i.id)
          if (!current) return
          if (i.type === 'mind') {
            board.branch(current, e.key === 'Tab' ? 'child' : e.altKey ? 'parent' : cmd ? 'above' : 'sibling')
          } else if (i.type === 'table' && current.cells) {
            const cols = current.cells[0].length
            const index = Math.max(0, row * cols + col + (e.key === 'Tab' ? (e.shiftKey ? -1 : 1) : cols))
            if (index >= cols * current.cells.length)
              board.patch({ cells: [...current.cells, Array(cols).fill('')], h: current.h + 48 }, [i.id])
            board.startEdit(current, { cell: [Math.floor(index / cols), index % cols] })
          } else if (i.type === 'card' && i.parent && !cmd) board.addCard(board.index.get(i.parent)!)
          else if (isFrame(i.type)) board.select([i.id])
        }}
      />
    </div>
  )
}
