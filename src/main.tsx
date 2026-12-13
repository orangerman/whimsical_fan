import { Component, lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/barlow/latin-500.css'
import '@fontsource/barlow/latin-600.css'
import '@fontsource/barlow/latin-700.css'
import './style.css'
import './canvas.css'
import { board as b } from './board.ts'
import { workspace, type BoardRequest } from './workspace.ts'
import { remote } from './remote.ts'
import { accent } from './catalog.ts'
import { bindKeys, importFiles } from './commands.ts'
import { openBridge } from './bridge.ts'
import { commitEditor, Editor } from './editor.tsx'
import { cancelDrag, clearGhost, doubleClick, down, held, hit, move, overlay, up } from './gesture.ts'
import { erFocus, ErDetails } from './ErView.tsx'
import { Artwork } from './nodes.tsx'
import { Feedback, FloatBar, Handles } from './Selection.tsx'
import { Footer, Header, Minimap, Panels, Presentation, Sidebar, Toolbar, useTimer } from './Chrome.tsx'
import { itemBox } from './geometry.ts'
import { bounds, intersects } from './types.ts'

const BugBoard = lazy(() => import('./BugBoard.tsx'))
const EmbeddedPage = lazy(() => import('./EmbeddedPage.tsx'))

class BugBoardBoundary extends Component<{ children: ReactNode }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="bug-load-error" role="alert">
        <p>问题看板加载失败</p>
        <button className="primary" onClick={() => location.reload()}>重新加载</button>
        <button onClick={() => workspace.showBugs()}>返回画板</button>
      </div>
    )
  }
}

function Stage() {
  const ref = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  // A real input lets the canvas receive composing text before an editor exists.
  useLayoutEffect(() => {
    if (workspace.opening || b.presentation >= 0) input.current?.blur()
    else if (
      !b.panel &&
      !b.menu &&
      !b.edit &&
      !b.palette &&
      !b.renaming &&
      document.activeElement === document.body
    )
      input.current?.focus({ preventScroll: true })
  })
  function insert(value: string) {
    if (!value || workspace.opening || b.busy || b.edit || b.presentation >= 0) return
    if (b.current) b.startEdit(b.current, { initial: value })
    else {
      const item = b.make('text', b.snap(b.world(b.middle)))
      b.add(item, false)
      b.startEdit(item, { initial: value })
    }
  }
  const { x, y, z } = b.view
  const step = 12 * z * (z < 0.16 ? 8 : z < 0.3 ? 4 : z < 0.6 ? 2 : 1)
  const showing = b.presentation >= 0
  const activeTool = showing ? undefined : b.tool
  const slide = showing ? b.presentingSlides[b.presentation] : undefined
  useLayoutEffect(() => {
    const el = ref.current!
    const resize = () => {
      b.width = el.clientWidth
      b.height = el.clientHeight
      if (b.presentation >= 0) b.present(b.presentation)
      b.render()
    }
    const observer = new ResizeObserver(resize)
    observer.observe(el)
    function wheel(e: WheelEvent) {
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      if (e.ctrlKey || e.metaKey || held.zoom) {
        b.zoom(b.view.z * Math.exp(-e.deltaY * (e.ctrlKey ? 0.009 : 0.002)), {
          x: e.clientX - rect.left,
          y: e.clientY - rect.top,
        })
      } else {
        b.view = {
          x: b.view.x - e.deltaX - (e.shiftKey ? e.deltaY : 0),
          y: b.view.y - (e.shiftKey ? 0 : e.deltaY),
          z: b.view.z,
        }
        b.render()
      }
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => {
      observer.disconnect()
      el.removeEventListener('wheel', wheel)
    }
  }, [])
  // Cache the visible artwork between tile crossings while panning.
  const tile = 384
  const left = Math.floor(-x / z / tile) - 1,
    top = Math.floor(-y / z / tile) - 1
  const right = Math.ceil((b.width - x) / z / tile) + 1,
    bottom = Math.ceil((b.height - y) / z / tile) + 1
  const visible = useMemo(
    () => ({ x: left * tile, y: top * tile, w: (right - left) * tile, h: (bottom - top) * tile }),
    [left, top, right, bottom],
  )
  const items = b.shown
  const index = b.index
  const nodes = useMemo(
    () =>
      items.length > 200
        ? items.filter((item) => {
            if (item.type === 'mind' && item.parent)
              return intersects(visible, bounds([item, index.get(item.parent)!]))
            return intersects(visible, itemBox(item, index))
          })
        : items,
    [items, index, visible],
  )
  const hovered = index.get(overlay.hover || '')
  const single = b.selection.length === 1 ? b.current : undefined
  const target = hovered?.erDomain || hovered?.erRelation ? hovered : single
  const row = target === hovered ? overlay.erRow : b.cell?.[0]
  const focus = useMemo(() => erFocus(items, target, row), [items, target, row])
  const detail = focus?.edges.size === 1 ? [...focus.edges][0] : undefined
  const hasEntities = useMemo(() => items.some((i) => i.erDomain), [items])
  const overview = hasEntities && z < 0.65 && b.tool !== 'connector' && !b.edit && !overlay.drag?.target?.erRelation
  const artwork = useMemo(
    () => <Artwork items={nodes} all={b.items} interactive focus={focus} overview={overview} />,
    [nodes, b.items, b.selection, b.light, b.edit, b.cell, b.rangeEnd, focus, overview],
  )
  const cursor =
    overlay.drag?.action === 'pan'
      ? 'grabbing'
      : held.space || b.tool === 'pan'
        ? 'grab'
        : held.zoom || b.tool === 'zoom'
          ? 'zoom-in'
          : b.tool === 'select'
            ? 'default'
            : b.tool === 'text'
              ? 'text'
              : 'crosshair'
  const clip = slide
    ? 'inset(' +
      (y + slide.y * z) +
      'px ' +
      (b.width - x - (slide.x + slide.w) * z) +
      'px ' +
      (b.height - y - (slide.y + slide.h) * z) +
      'px ' +
      (x + slide.x * z) +
      'px)'
    : undefined
  const dotStyle: CSSProperties = {
    clipPath: clip,
    backgroundSize: step + 'px ' + step + 'px',
    backgroundPosition: x - step / 2 + 'px ' + (y - step / 2) + 'px',
    cursor,
  }
  return (
    <div
      className={'stage ' + (b.showGrid && !showing ? 'dotted ' : '') + b.mode}
      data-tool={activeTool}
      ref={ref}
      style={dotStyle}
      role="application"
      aria-label="画板画布"
      onClick={(e) => {
        if ((e.target as Element).closest('a')) e.preventDefault()
      }}
      onPointerDown={(e) => {
        const target = e.target as Element
        // Native controls consume their own presses. A press on the picture returns focus to the canvas.
        if (target instanceof HTMLVideoElement && (activeTool !== 'select' || target.matches(':fullscreen'))) return
        if (!showing && !target.closest('.editor, .no-drag')) input.current?.focus({ preventScroll: true })
        down(e)
      }}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => cancelDrag()}
      onPointerLeave={clearGhost}
      onDoubleClick={doubleClick}
      onContextMenu={(e) => {
        if ((e.target as HTMLElement).closest('.editor')) return
        e.preventDefault()
        if (showing) return
        commitEditor()
        const i = hit(e.target as HTMLElement)
        if (i && !b.selection.includes(i.id)) b.selectItem(i)
        b.close()
        const rect = e.currentTarget.getBoundingClientRect()
        b.menu = { x: e.clientX - rect.left, y: e.clientY - rect.top }
        b.render()
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        const rect = e.currentTarget.getBoundingClientRect()
        if (showing) return
        void importFiles([...e.dataTransfer.files], b.world({ x: e.clientX - rect.left, y: e.clientY - rect.top }))
      }}
    >
      <textarea
        className="canvas-input"
        ref={input}
        tabIndex={-1}
        aria-label="画布键盘输入"
        spellCheck={false}
        autoComplete="off"
        onInput={(e) => {
          if ((e.nativeEvent as InputEvent).isComposing) return
          insert(e.currentTarget.value)
          e.currentTarget.value = ''
        }}
        onCompositionEnd={(e) => {
          insert(e.data)
          e.currentTarget.value = ''
        }}
      />
      <div className="world" style={{ transform: `translate(${x}px,${y}px) scale(${z})` }}>
        {artwork}
        {b.edit && !b.edit.card && b.index.has(b.edit.id) && (
          <Editor
            key={b.edit.id + ':' + b.edit.cell + ':' + b.edit.label}
            edit={b.edit}
            item={b.index.get(b.edit.id)!}
          />
        )}
      </div>
      {detail && !showing && !b.edit && !b.busy && <ErDetails edge={detail} index={index} />}
      <Feedback />
      <Handles visible={visible} />
    </div>
  )
}
function BoardDialog({ request }: { request: BoardRequest }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [value, setValue] = useState(request.name)
  const [url, setUrl] = useState(request.kind === 'embed' ? request.url : '')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const { subject } = request
  const bugBoard = subject === '问题看板'
  const name = subject === '画板' ? value.trim().replace(/\.board\.json$/i, '').trim() : value.trim()
  const deleting = request.kind === 'delete'
  const embed = subject === '嵌入页面'
  const action = {
    delete: embed ? '移除' : '永久删除',
    copy: '另存为',
    create: '新建',
    embed: request.name ? '保存' : '嵌入',
  }[request.kind]

  useLayoutEffect(() => {
    dialog.current!.showModal()
    input.current?.select()
  }, [])

  function finish(value?: string) {
    dialog.current!.close()
    request.finish(value)
  }

  function cancel() {
    if (!submitting) finish()
  }

  async function submit() {
    if (submitting) return
    if (request.kind === 'delete') return finish(request.name)
    setSubmitting(true)
    setError('')
    try {
      if (request.kind === 'embed') await request.submit(name, url.trim())
      else await request.submit(name)
    } catch (e) {
      setSubmitting(false)
      setError(e instanceof Error ? e.message : '保存' + subject + '失败，请重试')
      input.current?.focus()
      return
    }
    finish(name)
  }

  return (
    <dialog
      ref={dialog}
      className="board-dialog"
      aria-labelledby="board-dialog-title"
      aria-describedby={deleting ? 'board-delete-description' : undefined}
      onCopy={event => event.stopPropagation()}
      onCut={event => event.stopPropagation()}
      onPaste={event => event.stopPropagation()}
      onCancel={event => {
        event.preventDefault()
        cancel()
      }}
      onClick={event => {
        if (event.target === event.currentTarget) cancel()
      }}
      onKeyDown={event => {
        event.stopPropagation()
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') event.preventDefault()
      }}
    >
      <form onSubmit={event => {
        event.preventDefault()
        void submit()
      }}>
        <h2 id="board-dialog-title">
          {embed ? (deleting ? '移除嵌入页面？' : request.name ? '编辑嵌入页面' : '嵌入页面')
            : deleting ? '删除' + subject + '？' : request.kind === 'copy' ? '画板另存为' : action + subject}
        </h2>
        {request.kind === 'embed' ? (
          <>
            <label>页面名称
              <input ref={input} value={value} readOnly={submitting} maxLength={80}
                placeholder="例如：订单造数" required onChange={event => {
                  setValue(event.target.value)
                  setError('')
                }} />
            </label>
            <label>页面地址
              <input type="url" value={url} readOnly={submitting} maxLength={4096} required
                placeholder="https://example.com/tools/orders" onChange={event => {
                  setUrl(event.target.value)
                  setError('')
                }} />
            </label>
            <p>请使用允许嵌入的 HTTP 或 HTTPS 页面。项目成员都能看到此入口。</p>
          </>
        ) : deleting && embed ? (
          <p id="board-delete-description">从「{request.folder}」移除<strong>「{request.name}」</strong>的入口？</p>
        ) : deleting ? (
          <p id="board-delete-description">
            将永久删除「{request.folder}」中的{subject}<strong>「{request.name}」</strong>
            {bugBoard && '及全部问题、附件和修复记录'}
            {subject === '问题' && '及其附件和修复记录'}。此操作无法撤销。
          </p>
        ) : (
          <input
            ref={input}
            value={value}
            readOnly={submitting}
            onChange={event => {
              setValue(event.target.value)
              setError('')
            }}
            aria-invalid={!!error}
            aria-describedby={error ? 'board-name-error' : undefined}
            aria-label={subject === '画板' ? '画板文件名' : subject + '名称'}
            placeholder={'输入' + subject + '名称'}
            maxLength={bugBoard ? 80 : undefined}
          />
        )}
        {error && <p className="failed" id="board-name-error" role="alert">{error}</p>}
        <div className="board-dialog-actions">
          <button type="button" onClick={cancel} disabled={submitting}>取消</button>
          <button className={deleting ? 'primary danger' : 'primary'}
            disabled={submitting || (bugBoard && !deleting && !name) || (request.kind === 'embed' && (!name || !url.trim()))}>
            {submitting ? '保存中…' : action}
          </button>
        </div>
      </form>
    </dialog>
  )
}

function App() {
  useSyncExternalStore(b.subscribe, b.snapshot)
  useTimer()
  const showing = b.presentation >= 0
  const bugs = workspace.bugBoard
  const embed = workspace.embed
  const outsideCanvas = workspace.outsideCanvas
  useEffect(() => {
    document.title = embed ? embed.name + ' · 测试造数' : bugs ? bugs.name + ' · 问题看板' : b.scene.name + ' · 画板'
  }, [b.scene.name, bugs, embed])
  useEffect(() => {
    function close(e: KeyboardEvent) {
      if (e.key === 'Escape' && (e.target as HTMLElement).closest('input,textarea:not(.canvas-input)')) b.close()
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [])
  return (
    <div
      className={'app ' + (b.light ? 'light ' : '') + (outsideCanvas ? 'bug-workspace' : showing ? 'presenting' : '')}
      style={{ '--accent': outsideCanvas ? undefined : accent[b.mode] } as CSSProperties}
    >
      {!showing && !outsideCanvas && <Header />}
      <div className="layout" inert={!!workspace.opening}>
        {b.side && !showing && <Sidebar />}
        {b.side && outsideCanvas && <button className="bug-shade" aria-label="收起侧边栏" onClick={() => {
          b.side = false
          b.render()
        }} />}
        <main>
          {embed ? (
            <Suspense fallback={<p>加载页面…</p>}>
              <EmbeddedPage project={workspace.folder!.name} page={embed} />
            </Suspense>
          ) : bugs ? (
            <BugBoardBoundary key={workspace.folder!.name + '/' + bugs.id}>
              <Suspense fallback={<p>加载看板…</p>}>
                <BugBoard project={workspace.folder!.name} board={bugs} />
              </Suspense>
            </BugBoardBoundary>
          ) : (
            <>
              <Stage />
              {showing ? (
                <Presentation />
              ) : (
                <>
                  <Toolbar />
                  <Footer />
                  {b.map && <Minimap />}
                  {!b.panel && <FloatBar key={b.selection.join(',')} />}
                  <Panels />
                </>
              )}
            </>
          )}
          {b.message && (
            <div role="status" className="toast">
              {b.message}
            </div>
          )}
        </main>
      </div>
      {workspace.request && <BoardDialog request={workspace.request} />}
      {workspace.opening && (
        <div
          className="board-loading"
          role="status"
          onDragOver={event => event.preventDefault()}
          onDrop={event => event.preventDefault()}
        >
          <div className="surface">正在加载画板「{workspace.opening}」…</div>
        </div>
      )}
      <div role="tooltip" id="tip" />
    </div>
  )
}
b.watchTheme()
document.getElementById('startup')?.remove()
const root = createRoot(document.getElementById('root')!)
root.render(<App />)
workspace.watch()
bindKeys()
const local = location.hostname === '127.0.0.1' || location.hostname === 'localhost'
if (local) openBridge()
if (!local || new URLSearchParams(location.search).has('bugs')) {
  b.side = true
  b.render()
}
if (remote.key) void workspace.connect(remote.key)
let timeout = 0
function hideTip() {
  window.clearTimeout(timeout)
  const tip = document.getElementById('tip')
  if (tip) tip.style.display = 'none'
}
document.addEventListener('pointerover', (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-tip]')
  if (!el || el.contains(e.relatedTarget as Node)) return
  hideTip()
  timeout = window.setTimeout(() => {
    if (!el.isConnected || !el.matches(':hover') || b.busy) return
    const tip = document.getElementById('tip')!
    const r = el.getBoundingClientRect()
    tip.textContent = el.dataset.tip!
    tip.style.display = 'block'
    const toolbar = el.closest('.toolbar')
    const x = toolbar ? r.right + 14 : r.left + r.width / 2 - tip.offsetWidth / 2
    const y = toolbar
      ? r.top + r.height / 2 - tip.offsetHeight / 2
      : r.top > 64
        ? r.top - tip.offsetHeight - 8
        : r.bottom + 6
    tip.style.left = Math.min(innerWidth - tip.offsetWidth - 6, Math.max(6, x)) + 'px'
    tip.style.top = Math.max(5, y) + 'px'
  }, 500)
})
document.addEventListener('pointerout', (e) => {
  if (!(e.target as HTMLElement).closest('[data-tip]')?.contains(e.relatedTarget as Node)) hideTip()
})
document.addEventListener(
  'pointerdown',
  (e) => {
    hideTip()
    const el = e.target as HTMLElement
    if (b.edit && !el.closest('.editor,.float,.panel-card')) commitEditor()
    if (!el.closest('.toolbar,.stage,.float')) clearGhost()
  },
  true,
)
