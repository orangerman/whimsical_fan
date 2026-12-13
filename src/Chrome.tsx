import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { board as b, type CardDraft } from './board.ts'
import { workspace, boardLabel, extension, type BugBoardInfo } from './workspace.ts'
import { ProjectPicker } from './ProjectPicker.tsx'
import { AppWindow, Columns3, Plus } from 'lucide-react'
import {
  cardColors,
  components,
  frames,
  languages,
  modes,
  notes,
  shapes,
  searchAliases,
  title,
  tools,
  type Kind,
} from './catalog.ts'
import { commands, copyText, pasteText, pick, run, shortcut } from './commands.ts'
import { cellBox, itemBox, sceneBox } from './geometry.ts'
import { clearGhost, follow, setLink } from './gesture.ts'
import { Btn, Glyph, IconList } from './icons.tsx'
import { ActionList, Colors, Row, TableMenu } from './Selection.tsx'
import { searchItems, type SearchResult } from './search.ts'
import { clamp, type Item } from './types.ts'

function PanelHead({ close }: { close: () => void }) {
  return (
    <div className="panel-heading">
      <Btn label="关闭" icon="close" size={16} onClick={close} />
    </div>
  )
}
function matchesTool(name: string, query: string) {
  return [title(name), name, searchAliases[name]].join(' ').toLowerCase().includes(query.toLowerCase())
}
function Library({ name }: { name: string }) {
  const [query, set] = useState('')
  const catalog =
    name === 'frames'
      ? frames
      : name === 'components'
        ? components
        : [...tools.slice(0, 4), 'Paste as', ...tools.slice(4)]
  const filtered = catalog.filter((n) => matchesTool(n, query))
  function choose(n: string) {
    if (n === 'Paste as') run(n)
    else if (name !== 'more') b.choose(n as Kind)
    else pick(n)
  }
  return (
    <>
      {name !== 'frames' && (
        <div className="find">
          <input
            autoFocus
            value={query}
            placeholder={name === 'more' ? '搜索工具' : '搜索组件'}
            onChange={(e) => set(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return
              if (e.key === 'Enter' && filtered.length) choose(filtered[0])
            }}
          />
        </div>
      )}
      <div className="scroller">
        {filtered.map((n) => (
          <Row key={n} name={n} icon={n === 'Paste as' ? 'paste' : n} onClick={() => choose(n)}>
            {['shapes', 'components', 'frames'].includes(n) && <Glyph name="right" size={14} />}
          </Row>
        ))}
        {!filtered.length && <p>没有匹配结果</p>}
      </div>
    </>
  )
}
function Pens() {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null)
  const colors = useRef<HTMLDivElement>(null)
  // Mount the palette outside the scrolling toolbar so the canvas bounds its size.
  const canvas = anchor?.closest('main')

  function toggleColors(event: React.MouseEvent<HTMLButtonElement>) {
    setAnchor(anchor ? null : event.currentTarget)
  }

  useLayoutEffect(() => {
    const popup = colors.current
    if (!popup || !anchor || !canvas) return
    const toolbar = anchor.closest<HTMLElement>('.toolbar')!
    const gap = 8
    const left = toolbar.offsetLeft + toolbar.offsetWidth + gap
    const fitsRight = left + popup.offsetWidth <= b.width - gap
    popup.style.left = (fitsRight ? left : gap) + 'px'

    const alignToButton = () => {
      const y = anchor.getBoundingClientRect().top - canvas.getBoundingClientRect().top
      const height = popup.offsetHeight
      let top = y + (anchor.offsetHeight - height) / 2
      if (!fitsRight) {
        const above = y - height - gap
        top = above >= gap ? above : y + anchor.offsetHeight + gap
      }
      popup.style.top = clamp(top, gap, b.height - height - gap) + 'px'
    }
    alignToButton()
    toolbar.addEventListener('scroll', alignToButton)
    return () => toolbar.removeEventListener('scroll', alignToButton)
  }, [anchor, canvas, b.width, b.height])

  return (
    <>
      {(['stroke', 'highlighter', 'eraser', 'select'] as const).map((k) => (
        <Btn
          key={k}
          label={k === 'select' ? '套索选择' : title(k)}
          active={b.tool === k}
          className="pen"
          onClick={() => b.choose(k, 'draw')}
        >
          {k === 'select' ? (
            <Glyph name="lasso" size={28} />
          ) : (
            <i className={'nib ' + k} style={{ color: b.penColor }} />
          )}
        </Btn>
      ))}
      <hr />
      <Btn
        label="识别图形"
        icon="shapes"
        active={b.detect}
        onClick={() => {
          b.detect = !b.detect
          b.render()
        }}
      />
      <hr />
      {[false, true].map((t) => (
        <Btn
          key={String(t)}
          label={t ? '粗笔' : '细笔'}
          active={b.thick === t}
          onClick={() => {
            b.thick = t
            b.render()
          }}
        >
          <b style={{ width: t ? 8 : 4, height: 16, background: 'currentColor', transform: 'rotate(35deg)' }} />
        </Btn>
      ))}
      <hr />
      <Btn label="马克笔配色" className="marker-grid" onClick={toggleColors}>
        {[
          '#ffffff',
          '#70aeff',
          '#ef77b0',
          '#7565e2',
          '#6be9b5',
          '#f6955b',
          '#70bd8f',
          '#9a76fc',
          '#b5b8cc',
          '#eaa5f2',
          '#55a5a5',
          '#ffe89c',
        ].map((color) => (
          <i key={color} style={{ background: color }} />
        ))}
      </Btn>
      <Btn label="画笔颜色" onClick={toggleColors}>
        <i className="swatch" style={{ background: b.penColor }} />
      </Btn>
      {canvas && createPortal(
        <div ref={colors} className="popup surface pen-colors">
          <Colors
            value={b.penColor}
            onPick={(c) => {
              b.penColor = c
              setAnchor(null)
              b.render()
            }}
          />
        </div>,
        canvas,
      )}
    </>
  )
}
export function Toolbar() {
  const name = b.palette
  const close = () => {
    b.close()
    clearGhost()
  }
  if (name) {
    const list = ['more', 'components', 'frames', 'icon'].includes(name)
    return (
      <div className={'toolbar surface palette ' + (list ? 'library ' : '') + name} key={name}>
        <PanelHead close={close} />
        {list ? (
          name === 'icon' ? (
            <IconList
              pick={(icon) => {
                b.activeIcon = icon
                b.choose('icon')
              }}
            />
          ) : (
            <Library name={name} />
          )
        ) : (
          <div className="palette-tools">
            {name === 'shapes' &&
              shapes.map((k) => (
                <Btn
                  key={k}
                  label={title(k)}
                  icon={k}
                  size={19}
                  shortcut={shortcut(k)}
                  active={k === b.tool}
                  onClick={() => b.choose(k, 'shapes')}
                />
              ))}
            {name === 'note' &&
              notes.map((c) => (
                <Btn
                  key={c}
                  label={'便签 ' + c}
                  active={b.noteColor === c}
                  onClick={() => {
                    b.noteColor = c
                    b.choose('note', 'note')
                  }}
                >
                  <i style={{ background: c }} />
                </Btn>
              ))}
            {name === 'card' &&
              cardColors.map((c) => (
                <Btn
                  key={c}
                  label={'卡片 ' + c}
                  active={b.cardColor === c}
                  onClick={() => {
                    b.cardColor = c
                    b.choose('card', 'card')
                  }}
                >
                  <i style={{ background: c }} />
                </Btn>
              ))}
            {name === 'draw' && <Pens />}
          </div>
        )}
      </div>
    )
  }
  const toolButton = (name: string) => {
    const icon = name === 'shapes' ? b.lastShape : name
    return (
      <Btn
        label={title(name)}
        key={name}
        icon={icon}
        shortcut={shortcut(name)}
        active={name === b.tool}
        size={name === 'mind' ? 22 : 20}
        onClick={() => pick(name)}
      />
    )
  }
  const specific = {
    diagram: ['shapes', 'note', 'mind'],
    wireframe: ['components', 'frames'],
    card: ['card', 'stack'],
  }
  return (
    <div className="toolbar surface" aria-label="画板工具">
      <div className="modes">
        {modes.map((m) => {
          const k = m === 'card' ? 'cardMode' : m
          return (
            <Btn
              key={m}
              label={title(k)}
              icon={k}
              size={16}
              shortcut={shortcut(k)}
              active={b.mode === m}
              onClick={() => pick(k)}
            />
          )
        })}
      </div>
      <div className="primary-tools">
        {toolButton('select')}
        {toolButton('pan')}
        <hr />
        {specific[b.mode].map(toolButton)}
        <hr />
        <div className="common">
          {['connector', 'text', 'icon', 'link', 'draw', 'section', 'table', 'more'].map(toolButton)}
        </div>
      </div>
    </div>
  )
}
function RenameInput({ cancel, ...props }: React.ComponentProps<'input'> & { cancel: () => void }) {
  return (
    <input
      autoFocus
      className="rename"
      onFocus={event => {
        if (event.target.value === event.target.defaultValue) event.target.select()
      }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return
        if (event.key === 'Escape') {
          event.preventDefault()
          cancel()
        } else if (event.key === 'Enter') {
          event.preventDefault()
          event.currentTarget.blur()
        }
      }}
      {...props}
    />
  )
}

export function BugBoardRename({ board, close }: { board: BugBoardInfo; close: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const errorId = useId()

  async function submit() {
    if (workspace.pending || !input.current) return
    const name = input.current.value.trim()
    if (name === board.name) return close()
    try {
      await workspace.renameBugBoard(board, name)
      close()
    } catch (e) {
      setError(e instanceof Error ? e.message : '重命名失败，请重试')
      input.current?.focus()
    }
  }

  return (
    <div className="bug-board-rename" onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) void submit()
    }}>
      <RenameInput
        ref={input}
        defaultValue={board.name}
        aria-label="问题看板名称"
        aria-invalid={!!error}
        aria-describedby={error ? errorId : undefined}
        maxLength={80}
        disabled={workspace.pending}
        onChange={() => setError('')}
        cancel={close}
      />
      <Btn label="取消重命名" icon="close" size={16} disabled={workspace.pending} onClick={close} />
      {error && <span className="failed" id={errorId} role="alert">{error}</span>}
    </div>
  )
}

export function BoardPath({ project, name }: { project?: string; name: string }) {
  return (
    <div className="board-path">
      {project && <span>{project}</span>}
      <strong>{name}</strong>
    </div>
  )
}

const headerActions = [
  { panel: 'slides', label: '演示', icon: 'present' },
  { panel: 'timer', label: '计时器', icon: 'timer' },
  { panel: 'search', label: '搜索', icon: 'search', primary: true },
  { panel: 'agent', label: '连接智能体', icon: 'agent', size: 18 },
]
const secondaryActions = headerActions.filter(action => !action.primary)

export function Header() {
  const rename = b.renaming
  const set = (value: boolean) => {
    b.renaming = value
    b.render()
  }
  function renameBoard(name: string) {
    set(false)
    if (name) b.commit(b.items, '重命名画板', b.selection, name)
  }
  function openPanel(panel: string) {
    if (matchMedia('(max-width: 620px)').matches) b.side = false
    b.toggle(panel)
  }
  const renameHint = workspace.active && 'folder' in workspace.active.handle ? '双击修改画板标题和文件名' : '双击修改画板标题'
  return (
    <header inert={!!workspace.opening}>
      <Btn label="切换侧边栏" icon="sidebar" size={16} onClick={() => run('Toggle sidebar')} />
      <em />
      <button
        className="location"
        onClick={() => run('Toggle sidebar')}
        title={workspace.folder?.name || '项目工作区'}
      >
        <Glyph name="folder" size={16} />
        <span>{workspace.folder?.name || '项目工作区'}</span>
      </button>
      <span className="slash">/</span>
      <button className="board-icon" aria-label="画板设置" onClick={() => openPanel('settings')}>
        <Glyph name="board" size={18} />
      </button>
      {rename ? (
        <RenameInput
          defaultValue={b.scene.name}
          aria-label="画板名称"
          cancel={() => set(false)}
          onBlur={event => renameBoard(event.target.value.trim())}
        />
      ) : (
        <button
          className="board-name"
          title={b.scene.name + '\n' + renameHint}
          onClick={() => openPanel('settings')}
          onDoubleClick={() => {
            b.close()
            set(true)
          }}
        >
          {b.scene.name}
        </button>
      )}
      <Btn label="画板菜单" icon="down" size={14} onClick={() => openPanel('settings')} />
      {workspace.folder && (
        <button
          className={'save-state' + (workspace.error ? ' failed' : '')}
          aria-label={workspace.saveLabel}
          title={workspace.error || workspace.active?.handle.name || '保存画板'}
          onClick={() => {
            if (workspace.error) {
              b.side = true
              b.render()
            } else if (workspace.active) void workspace.save()
            else void workspace.create(true)
          }}
        >
          {workspace.saveLabel}
        </button>
      )}
      <div className="spacer" />
      <div className="right-head">
        {workspace.folder && 'remote' in workspace.folder && (
          <button className="open-bugs" aria-label="问题看板" title="问题看板" onClick={() => {
            const target = workspace.recentBugBoard
            if (target) workspace.showBugs(target)
            else void workspace.createBugBoard()
          }}>
            <Columns3 size={16} />
            <span>问题看板</span>
          </button>
        )}
        {b.timerEnd > 0 && (
          <button className="countdown" onClick={() => openPanel('timer')}>{formatTimer(b.remaining)}</button>
        )}
        <em />
        {headerActions.map(({ panel, label, icon, size, primary }) => (
          <Btn
            key={panel}
            className={primary ? '' : 'header-secondary'}
            label={label}
            icon={icon}
            size={size ?? 16}
            active={b.panel === panel}
            onClick={() => openPanel(panel)}
          />
        ))}
        <button
          className="header-more"
          aria-label="更多画板操作"
          aria-expanded={b.panel === 'header-more'}
          data-tip="更多画板操作"
          onClick={() => openPanel('header-more')}
        >
          <Glyph name="options" />
        </button>
      </div>
    </header>
  )
}

const boardListLabels = { files: '画板', bugBoards: '问题看板', embeds: '测试造数', outline: '画板大纲' }

function BoardListToggle({ list }: { list: keyof typeof workspace.collapsedLists }) {
  const collapsed = workspace.collapsedLists[list]
  return (
    <button
      type="button"
      className="board-list-toggle"
      aria-controls={list}
      aria-expanded={!collapsed}
      onClick={() => workspace.toggleList(list)}
      onKeyDown={event => {
        if (event.key === ' ' || event.key === 'Enter') event.stopPropagation()
      }}
    >
      <Glyph name={collapsed ? 'right' : 'down'} size={15} />
      {boardListLabels[list]}
    </button>
  )
}

function BugBoardFiles() {
  const [renaming, setRenaming] = useState<number>()
  return (
    <>
      <strong>
        <BoardListToggle list="bugBoards" />
        <span>
          <Btn label="新建问题看板" icon="plus" size={16} onClick={() => workspace.createBugBoard()} />
          <Btn label="刷新看板" icon="rotate" size={15} onClick={() => workspace.refresh()} />
        </span>
      </strong>
      <div id="bugBoards" className="board-files" hidden={workspace.collapsedLists.bugBoards}>
        {workspace.bugBoards.map(item => {
          if (renaming === item.id) {
            return (
              <div key={item.id} className="board-file">
                <BugBoardRename board={item} close={() => setRenaming(undefined)} />
              </div>
            )
          }
          const active = workspace.bugBoard?.id === item.id
          return (
            <div key={item.id} className={'board-file' + (active ? ' chosen' : '')}>
              <button className="row" title={item.name} aria-current={active} onClick={() => workspace.showBugs(item)}>
                <Columns3 size={16} />
                <span>{item.name}</span>
              </button>
              <Btn
                label={'重命名问题看板「' + item.name + '」'}
                icon="draw"
                size={15}
                onClick={() => setRenaming(item.id)}
              />
              <Btn
                label={'删除问题看板「' + item.name + '」'}
                icon="delete"
                size={15}
                onClick={() => workspace.removeBugBoard(item)}
              />
            </div>
          )
        })}
      </div>
    </>
  )
}

function EmbedFiles() {
  return (
    <>
      <strong>
        <BoardListToggle list="embeds" />
        <Btn label="刷新嵌入页面" icon="rotate" size={15} onClick={() => workspace.refresh()} />
      </strong>
      <div id="embeds" hidden={workspace.collapsedLists.embeds}>
        <div className="board-files">
          {workspace.embeds.map(item => {
            const active = workspace.embed?.id === item.id
            return (
              <div key={item.id} className={'board-file' + (active ? ' chosen' : '')}>
                <button className="row" title={item.name} aria-current={active} onClick={() => workspace.showPage(item)}>
                  <AppWindow size={16} />
                  <span>{item.name}</span>
                </button>
                <Btn label={'编辑嵌入页面「' + item.name + '」'} icon="draw" size={15} onClick={() => workspace.editEmbed(item)} />
                <Btn label={'移除嵌入页面「' + item.name + '」'} icon="delete" size={15} onClick={() => workspace.removeEmbed(item)} />
              </div>
            )
          })}
        </div>
        <button className="row" onClick={() => workspace.editEmbed()}><Plus size={16} />嵌入页面</button>
      </div>
    </>
  )
}

export function Sidebar() {
  const folder = workspace.folder
  return (
    <aside>
      <fieldset className="workspace" disabled={workspace.pending}>
        <ProjectPicker />
        {folder && (
          <>
            <strong>
              <BoardListToggle list="files" />
              <span>
                <Btn label="新建画板" icon="plus" size={16} onClick={() => workspace.create(false)} />
                <Btn label="刷新文件列表" icon="rotate" size={15} onClick={() => workspace.refresh()} />
              </span>
            </strong>
            {workspace.error && (
              <div role="alert" className="failed">
                {workspace.error}
                <button onClick={() => workspace.save()}>重试</button>
              </div>
            )}
            <div id="files" className="board-files" hidden={workspace.collapsedLists.files}>
              {workspace.files.map(({ name, title }) => {
                const current = workspace.active?.handle.name === name
                const active = !workspace.outsideCanvas && current
                const { heading, renamed, label } = boardLabel(name, current ? b.scene.name : title)
                return (
                  <div key={name} className={'board-file' + (active ? ' chosen' : '')}>
                    <button className="row" title={renamed ? label : name} aria-current={active} onClick={() => {
                      if (!active) void workspace.open(name)
                    }}>
                      <Glyph name="board" size={17} />
                      <span>
                        {heading}
                        {renamed && <small>文件名 {name}</small>}
                      </span>
                    </button>
                    {active && renamed && 'remote' in folder && !workspace.dirty && (
                      <Btn label={'将文件名同步为「' + heading + extension + '」'} onClick={() => workspace.syncFilename()}>
                        <small>同步</small>
                      </Btn>
                    )}
                    <Btn label={'删除画板「' + label + '」'} icon="delete" size={15} onClick={() => workspace.remove(name, label)} />
                  </div>
                )
              })}
              {!workspace.files.length && <p>点击上方的 ＋ 新建画板。</p>}
            </div>
            {'remote' in folder && <BugBoardFiles key={folder.name} />}
            {'remote' in folder && <EmbedFiles />}
          </>
        )}
      </fieldset>
      {!workspace.outsideCanvas && <BoardOutline />}
    </aside>
  )
}

function BoardOutline() {
  const collapsed = workspace.collapsedLists.outline
  return (
    <>
      <strong>
        <BoardListToggle list="outline" />
      </strong>
      <div id="outline" hidden={collapsed}>
        {!collapsed && <BoardOutlineItems />}
      </div>
    </>
  )
}

function BoardOutlineItems() {
  return (
    <>
      {b.shown
        .slice()
        .reverse()
        .map((i) => (
          <Row
            key={i.id}
            name={i.text || title(i.type)}
            raw
            icon={i.type}
            hint=""
            active={b.selection.includes(i.id)}
            onClick={() => {
              b.select([i.id])
              b.reveal(i)
            }}
          >
            {i.locked && <Glyph name="lock" size={14} />}
          </Row>
        ))}
      {!b.items.length && <p>绘制后，分区和对象会显示在这里。</p>}
    </>
  )
}
export function Footer() {
  return (
    <div className="footer">
      <div className="strip">
        <Btn
          label="撤销"
          icon="undo"
          size={15}
          shortcut="⌘ Z"
          disabled={!b.history.length}
          onClick={() => b.travel()}
        />
        <Btn
          label="重做"
          icon="redo"
          size={15}
          shortcut="⌘ ⇧ Z"
          disabled={!b.future.length}
          onClick={() => b.travel(false)}
        />
      </div>
      <div className="strip">
        <Btn label="历史记录" icon="history" size={15} onClick={() => b.toggle('history')} />
      </div>
      <div className="strip">
        <Btn label="缩小" icon="minus" size={14} onClick={() => b.zoom(b.view.z / 1.25)} />
        <Btn label="放大" icon="plus" size={14} onClick={() => b.zoom(b.view.z * 1.25)} />
        <Btn label="缩放" className="percentage" active={b.panel === 'zoom'} onClick={() => b.toggle('zoom')}>
          {Math.round(b.view.z * 100)}%
        </Btn>
        <Btn
          label={b.map ? '隐藏小地图' : '显示小地图'}
          icon="minimap"
          size={16}
          active={b.map}
          onClick={() => {
            b.map = !b.map
            b.render()
          }}
        />
      </div>
      <div className="strip">
        <Btn label="命令面板" icon="commands" size={14} onClick={() => b.toggle('commands')} />
        <Btn label="帮助" icon="help" onClick={() => b.toggle('help')} />
      </div>
    </div>
  )
}
export function Minimap() {
  const v = b.view
  const area = sceneBox(b.shown, b.index)
  const screen = { ...b.world({ x: 0, y: 0 }), w: b.width / v.z, h: b.height / v.z }
  const x = Math.min(area.x, screen.x),
    y = Math.min(area.y, screen.y)
  const scale = Math.min(
    222 / (Math.max(area.x + area.w, screen.x + screen.w) - x),
    136 / (Math.max(area.y + area.h, screen.y + screen.h) - y),
  )
  function pan(e: React.PointerEvent) {
    const rect = e.currentTarget.getBoundingClientRect()
    const p = { x: (e.clientX - rect.x - 8) / scale + x, y: (e.clientY - rect.y - 8) / scale + y }
    b.focus({ ...p, w: 0, h: 0 }, 0, b.view.z)
  }
  return (
    <div
      className="minimap surface"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        pan(e)
      }}
      onPointerMove={(e) => {
        if (e.buttons) pan(e)
      }}
    >
      <svg width="222" height="136">
        {([...b.shown, screen] as (Item | typeof screen)[]).map((n, k) => {
          const box = 'id' in n ? itemBox(n, b.index) : screen
          return (
            <rect
              key={k}
              x={(box.x - x) * scale}
              y={(box.y - y) * scale}
              width={Math.max(1, box.w * scale)}
              height={Math.max(1, box.h * scale)}
              fill={'fill' in n ? n.fill : '#438be229'}
              stroke={'stroke' in n ? n.stroke : '#6faeff'}
              strokeWidth={0.9}
            />
          )
        })}
      </svg>
    </div>
  )
}
function Switch({
  label,
  name,
  icon,
}: {
  label: string
  name: 'spellcheck' | 'snapGrid' | 'snapObjects' | 'showGrid' | 'showQuick' | 'toolLock' | 'light'
  icon: string
}) {
  return (
    <Row
      name={label}
      icon={icon}
      onClick={() => {
        b[name] = !b[name]
        b.render()
      }}
    >
      <i className={'toggle ' + (b[name] ? 'on' : '')} />
    </Row>
  )
}
function Zoom() {
  return (
    <>
      <Switch label="显示网格" icon="grid" name="showGrid" />
      <hr />
      <Switch label="吸附到网格" icon="grid" name="snapGrid" />
      <Switch label="吸附到对象" icon="magnet" name="snapObjects" />
      <hr />
      <Row name="Zoom to content" icon="fit" />
      <Row name="Zoom to selection" icon="focus" />
      <hr />
      {[50, 70, 100, 150, 200].map((n, k) => (
        <Row
          key={n}
          name={n + '%'}
          active={Math.round(b.view.z * 100) === n}
          icon="circle"
          hint={['5', '7', '0'][k]}
          onClick={() => {
            b.zoom(n / 100)
            b.toggle('zoom')
          }}
        />
      ))}
    </>
  )
}
function highlight(text: string, term: string) {
  const index = term ? text.toLowerCase().indexOf(term) : -1
  if (index < 0) return text
  const end = index + term.length
  return (
    <>
      {text.slice(0, index)}
      <mark>{text.slice(index, end)}</mark>
      {text.slice(end)}
    </>
  )
}
function showClippedMatch({ item, cell, field, text }: SearchResult) {
  if (!cell && !field) return
  const target = cell ? `[data-cell="${cell}"]` : field === '标签' ? '.card' : '.card small'
  // Offscreen objects may only mount after the viewport moves.
  requestAnimationFrame(() => {
    if (b.current !== item) return
    const el = document.querySelector(`[data-id="${CSS.escape(item.id)}"] ${target}`)
    if (el && (el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight)) b.toast(text)
  })
}
function Finder({ search }: { search: boolean }) {
  const [query, set] = useState(''),
    [pos, focus] = useState(0),
    [all, show] = useState(search)
  const items = b.shown
  const term = query.trim().toLowerCase()
  const results = useMemo(
    () => (search ? searchItems(items, query) : commands.filter((k) => matchesTool(k, query))),
    [search, items, query],
  )
  useEffect(() => {
    document.querySelector('.finder .row.chosen')?.scrollIntoView({ block: 'nearest' })
  }, [pos, results])
  function choose(result: string | SearchResult) {
    if (typeof result === 'string') return run(result)
    const { item, cell } = result
    b.select([item.id])
    if (cell) {
      b.cell = cell
      b.focus(cellBox(item, cell), 120, 1.3)
    } else b.fit([item], 120, 1.3)
    b.close()
    showClippedMatch(result)
  }
  return (
    <div className="finder surface">
      <div className="find">
        <input
          autoFocus
          value={query}
          placeholder={search ? '搜索当前画板…' : '搜索命令…'}
          onChange={(e) => {
            set(e.target.value)
            focus(0)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return
            if (e.key === 'Escape') {
              b.close()
              return
            }
            if (e.key === 'Enter') {
              // Closing the finder refocuses the canvas textarea before Enter inserts a newline.
              e.preventDefault()
              if (!all && !query) show(true)
              else if (results[pos]) choose(results[pos])
            }
            if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
              e.preventDefault()
              focus(clamp(pos + (e.key === 'ArrowDown' ? 1 : -1), 0, results.length - 1))
            }
          }}
        />
        {!query && !all && (
          <button onClick={() => show(true)}>
            浏览全部 <kbd>↵</kbd>
          </button>
        )}
      </div>
      {(query || all) && (
        <div className="results scroller">
          {results.map((result, i) => {
            if (typeof result === 'string')
              return <Row key={result} name={result} icon={result} active={i === pos} onClick={() => choose(result)} />
            return (
              <button
                type="button"
                key={result.item.id}
                className={'row object-result' + (i === pos ? ' chosen' : '')}
                onClick={() => choose(result)}
              >
                <Glyph name={result.item.type} size={17} />
                <span>
                  {highlight(result.text, term)}
                  {result.context && <small>{result.context}</small>}
                </span>
              </button>
            )
          })}
          {!results.length && <p>没有匹配结果</p>}
        </div>
      )}
    </div>
  )
}
const formatTimer = (s: number) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
export function useTimer() {
  const end = b.timerEnd
  useEffect(() => {
    if (!end) return
    const interval = setInterval(() => {
      b.remaining = Math.max(0, Math.ceil((end - Date.now()) / 1000))
      if (!b.remaining) {
        b.timerEnd = 0
        b.toast('时间到')
      }
      b.render()
    }, 500)
    return () => clearInterval(interval)
  }, [end])
}
function Timer() {
  return (
    <div className="timer">
      <strong>{formatTimer(b.remaining)}</strong>
      <Btn
        label="减少一分钟"
        icon="minus"
        onClick={() => {
          b.remaining = Math.max(0, b.remaining - 60)
          if (b.timerEnd) b.timerEnd -= 60000
          b.render()
        }}
      />
      <Btn
        label={b.timerEnd ? '暂停' : '开始'}
        icon={b.timerEnd ? 'pause' : 'present'}
        onClick={() => {
          b.timerEnd = b.timerEnd ? 0 : Date.now() + b.remaining * 1000
          b.render()
        }}
      />
      <Btn
        label="增加一分钟"
        icon="plus"
        onClick={() => {
          b.remaining += 60
          if (b.timerEnd) b.timerEnd += 60000
          b.render()
        }}
      />
      <Btn
        label="重置"
        icon="rotate"
        onClick={() => {
          b.timerEnd = 0
          b.remaining = 300
          b.render()
        }}
      />
    </div>
  )
}
function PasteAs() {
  const [format, change] = useState('Sticky notes')
  const [value, set] = useState('')
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (value.trim()) pasteText(value, format)
      }}
    >
      <select aria-label="格式" value={format} onChange={(e) => change(e.target.value)}>
        {['Sticky notes', 'Mind map', 'Bulleted list', 'Table', 'Cards', 'Mermaid', 'Plain text', 'Auto'].map(
          (name) => (
            <option key={name} value={name}>{title(name)}</option>
          ),
        )}
      </select>
      <textarea
        autoFocus
        value={value}
        placeholder="在此粘贴内容"
        onChange={(e) => set(e.target.value)}
      />
      <button className="primary" disabled={!value.trim()}>
        粘贴为{title(format)}
      </button>
    </form>
  )
}
function CardDetail({ draft }: { draft: CardDraft }) {
  return (
    <form
      className="card-editor"
      onSubmit={(e) => {
        e.preventDefault()
        b.finishCard()
      }}
    >
      <input
        autoFocus
        placeholder="卡片标题"
        value={draft.text}
        onChange={(e) => b.changeCard({ text: e.target.value })}
      />
      <textarea placeholder="描述" value={draft.details} onChange={(e) => b.changeCard({ details: e.target.value })} />
      <input
        placeholder="标签，用逗号分隔"
        value={draft.tags}
        onChange={(e) => b.changeCard({ tags: e.target.value })}
      />
      <button className="primary">完成</button>
    </form>
  )
}
function LinkDialog({ attach }: { attach: boolean }) {
  const [url, change] = useState(attach ? b.current?.url || '' : '')
  function done(value: string) {
    if (attach) {
      b.patch({ url: value })
      b.close()
    } else {
      setLink(value)
      b.choose('link')
    }
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        done(url)
      }}
    >
      <input
        autoFocus
        placeholder="粘贴网址或选择对象"
        value={url}
        onChange={(e) => change(e.target.value)}
      />
      {b.shown
        .filter((i) => i.text && i.text.toLowerCase().includes(url.toLowerCase()))
        .map((i) => (
          <Row key={i.id} name={i.text} raw icon={i.type} onClick={() => done('#' + i.id)} />
        ))}
      <button className="primary" disabled={!url && !attach}>
        {attach ? '应用' : '放置链接'}
      </button>
      {attach && b.current?.url && (
        <button type="button" onClick={() => follow(b.current!.url!)}>
          打开链接
        </button>
      )}
    </form>
  )
}
function Slides() {
  const slides = b.orderedSlides
  const included = b.presentingSlides
  function reorder(id: string, at: number) {
    const ids = slides.map((i) => i.id).filter((k) => k !== id)
    ids.splice(at, 0, id)
    b.slides = ids
    b.render()
  }
  return (
    <>
      {slides.map((i, k) => (
        <div
          key={i.id}
          className="slide-row"
          draggable
          onDragStart={(e) => e.dataTransfer.setData('text/slide', i.id)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            const id = e.dataTransfer.getData('text/slide')
            if (slides.some((n) => n.id === id)) reorder(id, k)
          }}
        >
          <button
            className="slide-title"
            style={{ textDecoration: i.skipSlide ? 'line-through' : '' }}
            onClick={() => {
              b.select([i.id])
              b.fit([i])
            }}
          >
            <Glyph name="section" size={16} />
            {i.text || '分区'}
          </button>
          <Btn
            label="重命名幻灯片"
            icon="text"
            size={14}
            onClick={() => {
              b.close()
              b.reveal(i)
              b.startEdit(i)
            }}
          />
          <Btn
            label={i.skipSlide ? '加入演示' : '跳过此页'}
            icon={i.skipSlide ? 'hide' : 'show'}
            size={14}
            onClick={() => b.patch({ skipSlide: !i.skipSlide }, [i.id])}
          />
          <Btn label="上移" icon="up" size={14} disabled={!k} onClick={() => reorder(i.id, k - 1)} />
        </div>
      ))}
      {b.selection.length > 0 && <Row name="Wrap in section" icon="section" />}
      <Row name="添加分区" icon="plus" onClick={() => pick('section')} />
      <button className="primary" disabled={slides.length > 0 && !included.length} onClick={() => b.present()}>
        {slides.length ? '演示幻灯片' : '演示画板'}
      </button>
    </>
  )
}
export function Presentation() {
  const total = b.presentingSlides.length
  const full = async () => {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  }
  return (
    <div className="present-controls surface">
      <Btn label="上一页" icon="left" disabled={!b.presentation} onClick={() => b.present(b.presentation - 1)} />
      {b.presentation + 1} / {Math.max(1, total)}
      <Btn
        label="下一页"
        icon="right"
        disabled={b.presentation + 1 >= total}
        onClick={() => b.present(b.presentation + 1)}
      />
      {document.fullscreenEnabled && (
        <Btn
          label="切换全屏"
          icon="expand"
          onClick={() => void full().catch(() => b.toast('无法进入全屏'))}
        />
      )}
      <Btn
        label="退出演示"
        icon="close"
        onClick={() => {
          if (document.fullscreenElement) void document.exitFullscreen()
          b.present(-1)
        }}
      />
    </div>
  )
}
function Agent() {
  const address = 'http://127.0.0.1:' + location.port + '/mcp'
  return (
    <div className="agent">
      <strong>{b.connected ? 'MCP 已连接' : '正在连接本地 MCP…'}</strong>
      <code>{address}</code>
      <button
        className="primary"
        onClick={() => void copyText(address, '已复制 MCP 地址')}
      >
        复制连接地址
      </button>
      <p>会话</p>
      <code>{b.session}</code>
    </div>
  )
}
function History() {
  return (
    <>
      {b.future.map((h, k) => (
        <Row key={k} name={'重做 · ' + title(h.label)} onClick={() => b.travel(false, b.future.length - k)} />
      ))}
      <strong>当前画板</strong>
      {b.history
        .slice()
        .reverse()
        .map((h, k) => (
          <Row key={k} name={'撤销 · ' + title(h.label)} onClick={() => b.travel(true, k + 1)} />
        ))}
    </>
  )
}
function ComponentName() {
  const [name, rename] = useState(b.current?.componentName || '')
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const ids = b.items.filter((i) => i.symbol === b.current?.symbol && !i.instance).map((i) => i.id)
        if (name.trim()) b.patch({ componentName: name.trim() }, ids, '重命名组件')
        b.close()
      }}
    >
      <input autoFocus aria-label="组件名称" value={name} onChange={(e) => rename(e.target.value)} />
      <button className="primary">重命名</button>
    </form>
  )
}
const panelTitles: Record<string, string> = {
  component: '重命名组件',
  lang: '编程语言',
  'mind-icon': '选择图标',
  paste: 'Paste as',
  help: 'Keyboard shortcuts',
  slides: '幻灯片演示',
  history: '历史记录',
  settings: '画板设置',
  card: '卡片详情',
  link: 'Add link',
  url: '链接到对象',
  table: 'Table',
}
export function Panels() {
  const panel = b.panel
  if (b.menu)
    return (
      <div
        className="popup surface context"
        style={{ top: clamp(b.menu.y, 5, b.height - 460), left: clamp(b.menu.x, 5, b.width - 250) }}
      >
        <ActionList
          close={() => {
            b.menu = undefined
            b.render()
          }}
        />
      </div>
    )
  if (!panel) return null
  if (panel === 'commands' || panel === 'search') return <Finder key={panel} search={panel === 'search'} />
  return (
    <div className={'popup surface panel panel-' + panel} key={panel}>
      {panelTitles[panel] && (
        <div className="panel-title">
          {title(panelTitles[panel])}
          <Btn label="关闭" icon="close" onClick={() => b.close()} />
        </div>
      )}
      {panel === 'help' && (
        <>
          {commands
            .filter((k) => shortcut(k))
            .map((k) => (
              <Row key={k} name={k} />
            ))}
          <p>
            平移画布 · 按住空格键拖动
            <br />
            快速添加 · ⌥ + 方向键
            <br />
            思维导图 · Tab 添加子节点，Enter 添加同级节点
            <br />
            创建副本 · 按住 ⌥ 拖动
            <br />
            忽略网格 · 按住 `<br />
            选择组内对象 · ⌘ + 单击
          </p>
        </>
      )}
      {panel === 'component' && b.current?.symbol && <ComponentName />}
      {panel === 'lang' &&
        languages.map((language) => (
          <Row
            key={language}
            name={language}
            active={language === b.current?.language}
            onClick={() => {
              b.patch({ language })
              b.close()
            }}
          />
        ))}
      {panel === 'mind-icon' && (
        <IconList
          pick={(name) => {
            b.patch({ icon: name })
            b.close()
          }}
        />
      )}
      {panel === 'zoom' && <Zoom />}
      {panel === 'header-more' && secondaryActions.map(({ panel, label, icon }) => (
        <Row key={panel} name={label} icon={icon} onClick={() => b.toggle(panel)} />
      ))}
      {panel === 'paste' && <PasteAs />}
      {panel === 'timer' && <Timer />}
      {panel === 'agent' && <Agent />}
      {panel === 'slides' && <Slides />}
      {panel === 'history' && <History />}
      {panel === 'table' && b.current?.cells && <TableMenu i={b.current} />}
      {panel === 'card' && b.edit?.card && <CardDetail draft={b.edit.card} />}
      {(panel === 'link' || panel === 'url') && <LinkDialog attach={panel === 'url'} />}
      {panel === 'settings' && (
        <>
          <BoardPath project={workspace.folder?.name} name={b.scene.name} />
          <Row
            name="重命名…"
            icon="text"
            onClick={() => {
              b.renaming = true
              b.close()
            }}
          />
          <Switch label="拼写检查" name="spellcheck" icon="check" />
          <Switch label="浅色主题" name="light" icon="sun" />
          <Switch label="显示网格" name="showGrid" icon="grid" />
          <Switch label="快速添加" name="showQuick" icon="plus" />
          <Switch label="连续使用当前工具" name="toolLock" icon="pin" />
          <hr />
          <Row name="Toggle sidebar" icon="sidebar" />
          <Row name="Show history" icon="history" />
        </>
      )}
    </div>
  )
}
