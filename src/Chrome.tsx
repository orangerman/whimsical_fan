import { useEffect, useState } from 'react'
import { board as b } from './board.ts'
import { workspace, extension } from './workspace.ts'
import {
  cardColors,
  components,
  frames,
  languages,
  modes,
  notes,
  shapes,
  title,
  tools,
  type Kind,
} from './catalog.ts'
import { commands, copyText, labelFor, pasteText, pick, run, shortcut } from './commands.ts'
import { itemBox, sceneBox } from './geometry.ts'
import { clearGhost, follow, setLink } from './gesture.ts'
import { Btn, Glyph, IconList } from './icons.tsx'
import { ActionList, Colors, Row, TableMenu } from './Selection.tsx'
import { clamp, type Item } from './types.ts'

function PanelHead({ close }: { close: () => void }) {
  return (
    <div className="panel-heading">
      <Btn label="Close" icon="close" size={16} onClick={close} />
    </div>
  )
}
function Library({ name }: { name: string }) {
  const [query, set] = useState('')
  const catalog =
    name === 'frames'
      ? frames
      : name === 'components'
        ? components
        : [...tools.slice(0, 4), 'Paste as', ...tools.slice(4)]
  const filtered = catalog.filter((n) => title(n).toLowerCase().includes(query.toLowerCase()))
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
            placeholder={name === 'more' ? 'Search tools' : 'Search components'}
            onChange={(e) => set(e.target.value)}
            onKeyDown={(e) => {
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
        {!filtered.length && <p>No matches</p>}
      </div>
    </>
  )
}
function Pens() {
  const [color, set] = useState(false)
  return (
    <>
      {(['stroke', 'highlighter', 'eraser', 'select'] as const).map((k) => (
        <Btn
          key={k}
          label={k === 'select' ? 'Lasso' : title(k)}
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
        label="Detect shapes"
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
          label={t ? 'Thick' : 'Thin'}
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
      <Btn label="Marker colors" className="marker-grid" onClick={() => set(!color)}>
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
      <Btn label="Pen color" onClick={() => set(!color)}>
        <i className="swatch" style={{ background: b.penColor }} />
      </Btn>
      {color && (
        <div className="popup surface pen-colors">
          <Colors
            value={b.penColor}
            onPick={(c) => {
              b.penColor = c
              set(false)
              b.render()
            }}
          />
        </div>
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
                  label={'Sticky note ' + c}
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
                  label={'Card ' + c}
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
    <div className="toolbar surface" aria-label="Board tools">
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
export function Header() {
  const rename = b.renaming
  const set = (value: boolean) => {
    b.renaming = value
    b.render()
  }
  function renameBoard(name: string) {
    set(false)
    if (name.trim()) b.commit(b.items, 'Rename board', b.selection, name.trim())
  }
  return (
    <header>
      <Btn label="Toggle sidebar" icon="sidebar" size={16} onClick={() => run('Toggle sidebar')} />
      <em />
      <button
        className="location"
        onClick={() => workspace.folder ? run('Toggle sidebar') : workspace.openFolder()}
        title={workspace.folder?.name || 'Open folder'}
      >
        <Glyph name="folder" size={16} />
        <span>{workspace.folder?.name || 'Open folder'}</span>
      </button>
      <span className="slash">/</span>
      <button className="board-icon" aria-label="Board settings" onClick={() => b.toggle('settings')}>
        <Glyph name="board" size={18} />
      </button>
      {rename ? (
        <input
          autoFocus
          className="rename"
          defaultValue={b.scene.name}
          onFocus={(e) => e.target.select()}
          onBlur={(e) => renameBoard(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
            if (e.key === 'Escape') {
              e.currentTarget.value = b.scene.name
              e.currentTarget.blur()
            }
          }}
        />
      ) : (
        <button
          className="board-name"
          onClick={() => b.toggle('settings')}
          onDoubleClick={() => {
            b.close()
            set(true)
          }}
        >
          {b.scene.name}
        </button>
      )}
      <Btn label="Board menu" icon="down" size={14} onClick={() => b.toggle('settings')} />
      {workspace.folder && (
        <button
          className={'save-state' + (workspace.error ? ' failed' : '')}
          title={workspace.error || workspace.active?.handle.name || 'Save draft to folder'}
          onClick={() => {
            if (workspace.error) {
              b.side = true
              b.render()
            } else if (workspace.active) void workspace.save()
            else void workspace.create(true)
          }}
        >
          {workspace.error ? 'Save failed' : !workspace.active ? 'Save draft' : workspace.dirty ? 'Saving…' : 'Saved'}
        </button>
      )}
      <div className="spacer" />
      <div className="right-head">
        {b.timerEnd > 0 && <button onClick={() => b.toggle('timer')}>{formatTimer(b.remaining)}</button>}
        <em />
        <Btn
          label="Present"
          icon="present"
          size={16}
          active={b.panel === 'slides'}
          onClick={() => b.toggle('slides')}
        />
        <Btn label="Timer" icon="timer" size={16} active={b.panel === 'timer'} onClick={() => b.toggle('timer')} />
        <Btn
          label="Search"
          icon="search"
          size={16}
          active={b.panel === 'search'}
          onClick={() => b.toggle('search')}
        />
        <Btn
          label="Connect an agent"
          icon="agent"
          size={18}
          active={b.panel === 'agent'}
          onClick={() => b.toggle('agent')}
        />
      </div>
    </header>
  )
}
export function Sidebar() {
  return (
    <aside>
      <fieldset className="workspace" disabled={workspace.pending}>
        <Row name={workspace.folder ? 'Switch folder' : 'Open folder'} icon="folder" onClick={() => workspace.openFolder()} />
        {workspace.folder && (
          <>
            <strong>
              Boards
              <Btn label="Refresh files" icon="rotate" size={15} onClick={() => workspace.refresh()} />
            </strong>
            <Row name="New board" icon="plus" onClick={() => workspace.create(false)} />
            <Row name={workspace.active ? 'Save a copy' : 'Save draft to folder'} icon="copy" onClick={() => workspace.create(true)} />
            {workspace.error && (
              <div role="alert" className="failed">
                {workspace.error}
                <button onClick={() => workspace.save()}>Retry</button>
              </div>
            )}
            <Row name="Local draft" icon="document" active={!workspace.active} onClick={() => {
              if (workspace.active) void workspace.open()
            }} />
            <div className="board-files">
              {workspace.names.map((name) => (
                <button
                  key={name}
                  title={name}
                  className={'row' + (workspace.active?.handle.name === name ? ' chosen' : '')}
                  onClick={() => {
                    if (workspace.active?.handle.name !== name) void workspace.open(name)
                  }}
                >
                  <Glyph name="board" size={17} />
                  <span>{name.slice(0, -extension.length)}</span>
                </button>
              ))}
              {!workspace.names.length && <p>No .board.json files in this folder.</p>}
            </div>
          </>
        )}
      </fieldset>
      <strong>Board outline</strong>
      {b.shown
        .slice()
        .reverse()
        .map((i) => (
          <Row
            key={i.id}
            name={i.text || title(i.type)}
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
      {!b.items.length && <p>Sections and objects appear here as you draw.</p>}
    </aside>
  )
}
export function Footer() {
  return (
    <div className="footer">
      <div className="strip">
        <Btn
          label="Undo"
          icon="undo"
          size={15}
          shortcut="⌘ Z"
          disabled={!b.history.length}
          onClick={() => b.travel()}
        />
        <Btn
          label="Redo"
          icon="redo"
          size={15}
          shortcut="⌘ ⇧ Z"
          disabled={!b.future.length}
          onClick={() => b.travel(false)}
        />
      </div>
      <div className="strip">
        <Btn label="Time machine" icon="history" size={15} onClick={() => b.toggle('history')} />
      </div>
      <div className="strip">
        <Btn label="Zoom out" icon="minus" size={14} onClick={() => b.zoom(b.view.z / 1.25)} />
        <Btn label="Zoom in" icon="plus" size={14} onClick={() => b.zoom(b.view.z * 1.25)} />
        <Btn label="Zoom" className="percentage" active={b.panel === 'zoom'} onClick={() => b.toggle('zoom')}>
          {Math.round(b.view.z * 100)}%
        </Btn>
        <Btn
          label={b.map ? 'Hide minimap' : 'Show minimap'}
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
        <Btn label="Commands" icon="commands" size={14} onClick={() => b.toggle('commands')} />
        <Btn label="Help" icon="help" onClick={() => b.toggle('help')} />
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
      <Switch label="Show grid" icon="grid" name="showGrid" />
      <hr />
      <Switch label="Snap to grid" icon="grid" name="snapGrid" />
      <Switch label="Snap to objects" icon="magnet" name="snapObjects" />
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
function Finder({ search }: { search: boolean }) {
  const [query, set] = useState(''),
    [pos, focus] = useState(0),
    [all, show] = useState(search)
  const q = query.toLowerCase()
  const results = search
    ? b.shown
        .filter((n) => [n.text, n.type, n.details, n.cells?.flat().join(' ')].join(' ').toLowerCase().includes(q))
        .map((n) => n.id)
    : commands.filter((k) => labelFor(k).toLowerCase().includes(q))
  function choose(k: string) {
    if (search) {
      const i = b.index.get(k)!
      b.select([k])
      b.fit([i], 120, 1.3)
      b.toggle('search')
    } else run(k)
  }
  return (
    <div className="finder surface">
      <div className="find">
        <input
          autoFocus
          value={query}
          placeholder={search ? 'Search this board…' : 'Search commands…'}
          onChange={(e) => {
            set(e.target.value)
            focus(0)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              b.close()
              return
            }
            if (e.key === 'Enter') {
              if (!all && !query) show(true)
              else if (results[pos]) choose(results[pos])
            }
            if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
              e.preventDefault()
              const k = clamp(pos + (e.key === 'ArrowDown' ? 1 : -1), 0, results.length - 1)
              focus(k)
              document.querySelectorAll('.finder .row')[k]?.scrollIntoView({ block: 'nearest' })
            }
          }}
        />
        {!query && !all && (
          <button onClick={() => show(true)}>
            Browse all <kbd>↵</kbd>
          </button>
        )}
      </div>
      {(query || all) && (
        <div className="results scroller">
          {results.slice(0, 500).map((k, i) => {
            const node = search ? b.index.get(k) : undefined
            return (
              <Row
                key={k}
                name={node?.text || node?.type || k}
                active={i === pos}
                icon={node?.type || k}
                onClick={() => choose(k)}
              />
            )
          })}
          {!results.length && <p>No matches</p>}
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
        b.toast('Time’s up')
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
        label="Subtract one minute"
        icon="minus"
        onClick={() => {
          b.remaining = Math.max(0, b.remaining - 60)
          if (b.timerEnd) b.timerEnd -= 60000
          b.render()
        }}
      />
      <Btn
        label={b.timerEnd ? 'Pause' : 'Start'}
        icon={b.timerEnd ? 'pause' : 'present'}
        onClick={() => {
          b.timerEnd = b.timerEnd ? 0 : Date.now() + b.remaining * 1000
          b.render()
        }}
      />
      <Btn
        label="Add one minute"
        icon="plus"
        onClick={() => {
          b.remaining += 60
          if (b.timerEnd) b.timerEnd += 60000
          b.render()
        }}
      />
      <Btn
        label="Reset"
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
      <select aria-label="Format" value={format} onChange={(e) => change(e.target.value)}>
        {['Sticky notes', 'Mind map', 'Bulleted list', 'Table', 'Cards', 'Mermaid', 'Plain text', 'Auto'].map(
          (name) => (
            <option key={name}>{name}</option>
          ),
        )}
      </select>
      <textarea
        autoFocus
        value={value}
        placeholder="Paste your content here"
        onChange={(e) => set(e.target.value)}
      />
      <button className="primary" disabled={!value.trim()}>
        Paste as {format.toLowerCase()}
      </button>
    </form>
  )
}
function CardDetail({ i }: { i: Item }) {
  const [name, rename] = useState(i.text),
    [info, change] = useState(i.details || ''),
    [tags, set] = useState(i.tags?.join(', ') || '')
  return (
    <form
      className="card-editor"
      onSubmit={(e) => {
        e.preventDefault()
        b.patch({
          text: name,
          details: info,
          tags: tags
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
          h: Math.max(84, 64 + (info ? 24 : 0) + (tags ? 24 : 0)),
        })
        b.close()
      }}
    >
      <input autoFocus value={name} onChange={(e) => rename(e.target.value)} placeholder="Card title" />
      <textarea placeholder="Description" value={info} onChange={(e) => change(e.target.value)} />
      <input placeholder="Tags, separated by commas" value={tags} onChange={(e) => set(e.target.value)} />
      <button className="primary">Done</button>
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
        placeholder="Paste URL or choose an object"
        value={url}
        onChange={(e) => change(e.target.value)}
      />
      {b.shown
        .filter((i) => i.text && i.text.toLowerCase().includes(url.toLowerCase()))
        .map((i) => (
          <Row key={i.id} name={i.text} icon={i.type} onClick={() => done('#' + i.id)} />
        ))}
      <button className="primary" disabled={!url && !attach}>
        {attach ? 'Apply' : 'Place link'}
      </button>
      {attach && b.current?.url && (
        <button type="button" onClick={() => follow(b.current!.url!)}>
          Open link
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
            {i.text || 'Section'}
          </button>
          <Btn
            label="Rename slide"
            icon="text"
            size={14}
            onClick={() => {
              b.close()
              b.reveal(i)
              b.startEdit(i)
            }}
          />
          <Btn
            label={i.skipSlide ? 'Include slide' : 'Skip slide'}
            icon={i.skipSlide ? 'hide' : 'show'}
            size={14}
            onClick={() => b.patch({ skipSlide: !i.skipSlide }, [i.id])}
          />
          <Btn label="Move up" icon="up" size={14} disabled={!k} onClick={() => reorder(i.id, k - 1)} />
        </div>
      ))}
      {b.selection.length > 0 && <Row name="Wrap in section" icon="section" />}
      <Row name="Add section" icon="plus" onClick={() => pick('section')} />
      <button className="primary" disabled={slides.length > 0 && !included.length} onClick={() => b.present()}>
        Present {slides.length ? 'slides' : 'board'}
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
      <Btn label="Previous" icon="left" disabled={!b.presentation} onClick={() => b.present(b.presentation - 1)} />
      {b.presentation + 1} / {Math.max(1, total)}
      <Btn
        label="Next"
        icon="right"
        disabled={b.presentation + 1 >= total}
        onClick={() => b.present(b.presentation + 1)}
      />
      {document.fullscreenEnabled && (
        <Btn
          label="Toggle fullscreen"
          icon="expand"
          onClick={() => void full().catch(() => b.toast('Fullscreen unavailable'))}
        />
      )}
      <Btn
        label="Exit presentation"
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
      <strong>{b.connected ? 'MCP connected' : 'Connecting to local MCP…'}</strong>
      <code>{address}</code>
      <button
        className="primary"
        onClick={() => void copyText(address, 'MCP address copied')}
      >
        Copy endpoint
      </button>
      <p>Session</p>
      <code>{b.session}</code>
    </div>
  )
}
function History() {
  return (
    <>
      {b.future.map((h, k) => (
        <Row key={k} name={'Redo · ' + h.label} onClick={() => b.travel(false, b.future.length - k)} />
      ))}
      <strong>Current board</strong>
      {b.history
        .slice()
        .reverse()
        .map((h, k) => (
          <Row key={k} name={'Undo · ' + h.label} onClick={() => b.travel(true, k + 1)} />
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
        if (name.trim()) b.patch({ componentName: name.trim() }, ids, 'Rename component')
        b.close()
      }}
    >
      <input autoFocus aria-label="Component name" value={name} onChange={(e) => rename(e.target.value)} />
      <button className="primary">Rename</button>
    </form>
  )
}
const panelTitles: Record<string, string> = {
  component: 'Rename component',
  lang: 'Code language',
  'mind-icon': 'Choose icon',
  paste: 'Paste as',
  help: 'Keyboard shortcuts',
  slides: 'Presentation',
  history: 'Time machine',
  settings: 'Board settings',
  card: 'Card details',
  link: 'Add link',
  url: 'Link to object',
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
          {panelTitles[panel]}
          <Btn label="Close" icon="close" onClick={() => b.close()} />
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
            Pan · Space + drag
            <br />
            Quick add · ⌥ + arrow
            <br />
            Mind map · Tab / Enter
            <br />
            Duplicate · ⌥ + drag
            <br />
            Ignore grid · hold `<br />
            Select in group · ⌘ + click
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
      {panel === 'paste' && <PasteAs />}
      {panel === 'timer' && <Timer />}
      {panel === 'agent' && <Agent />}
      {panel === 'slides' && <Slides />}
      {panel === 'history' && <History />}
      {panel === 'table' && b.current?.cells && <TableMenu i={b.current} />}
      {panel === 'card' && b.current && <CardDetail i={b.current} />}
      {(panel === 'link' || panel === 'url') && <LinkDialog attach={panel === 'url'} />}
      {panel === 'settings' && (
        <>
          <Row
            name="Rename…"
            icon="text"
            onClick={() => {
              b.renaming = true
              b.close()
            }}
          />
          <Switch label="Spellcheck" name="spellcheck" icon="check" />
          <Switch label="Light theme" name="light" icon="sun" />
          <Switch label="Show grid" name="showGrid" icon="grid" />
          <Switch label="Quick add" name="showQuick" icon="plus" />
          <Switch label="Keep tool active" name="toolLock" icon="pin" />
          <hr />
          <Row name="Toggle sidebar" icon="sidebar" />
          <Row name="Show history" icon="history" />
        </>
      )}
    </div>
  )
}
