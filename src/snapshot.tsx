import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { toPng } from 'html-to-image'
import { board } from './board.ts'
import { expand } from './model.ts'
import { sceneBox } from './geometry.ts'
import { Artwork } from './nodes.tsx'
import { loadSyntax } from './code.tsx'
import { loadIcon } from './icons.tsx'

export async function snapshot(ids?: string[]) {
  const picked = ids ? expand(board.items, ids) : undefined
  const items = board.shown.filter((i) => !picked || picked.has(i.id))
  const area = sceneBox(items, board.index)
  const width = Math.max(128, area.w + 96),
    height = Math.max(96, area.h + 96)
  const ratio = Math.min(2, 4096 / width, 4096 / height)
  const canvas = document.createElement('div')
  const holder = document.createElement('div')
  holder.style.cssText = 'position:fixed;top:0;left:0;z-index:-10;pointer-events:none'
  canvas.className = board.light ? 'light' : ''
  Object.assign(canvas.style, {
    width: width + 'px',
    height: height + 'px',
    overflow: 'hidden',
    position: 'relative',
    background: 'var(--canvas)',
  })
  document.body.append(holder)
  holder.append(canvas)
  const root = createRoot(canvas)
  try {
    if (items.some((i) => i.type === 'code')) await loadSyntax()
    await Promise.all(items.filter((i) => i.icon).map((i) => loadIcon(i.icon!)))
    flushSync(() =>
      root.render(
        <div className="world" style={{ left: 48 - area.x, top: 48 - area.y }}>
          <Artwork items={items} all={board.items} />
        </div>,
      ),
    )
    await document.fonts.ready
    await new Promise((resolve) => setTimeout(resolve, 30))
    return await toPng(canvas, { pixelRatio: ratio, filter: (el) => el.tagName !== 'BUTTON' })
  } finally {
    root.unmount()
    holder.remove()
  }
}
export async function copyImage() {
  try {
    const blob = snapshot(board.selection.length ? board.selection : undefined)
      .then((url) => fetch(url))
      .then((r) => r.blob())
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
    board.toast('Copied as image')
  } catch {
    board.toast('Clipboard unavailable')
  }
}
