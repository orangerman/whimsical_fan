import { useState, type ReactNode } from 'react'
import { board as b } from './board.ts'
import { cardColors, isShape, notes, palette, shapes, title } from './catalog.ts'
import { chooseFile, labelFor, run, shortcut } from './commands.ts'
import { convertEntity } from './er.ts'
import { commitEditor } from './editor.tsx'
import { anchor, endpoints, indexItems, itemBox, route, sides, sizes } from './geometry.ts'
import { clearGhost, ghostFor, overlay } from './gesture.ts'
import { Btn, Glyph, IconList } from './icons.tsx'
import { Edge, Node, strokePath } from './nodes.tsx'
import { updateTable, type Axis, type TableAction } from './table.ts'
import { center, clamp, intersects, type Box, type Item, type Point, type Style, type Tip } from './types.ts'

export function Row({
  name,
  icon,
  onClick,
  active,
  children,
  hint,
}: {
  name: string
  icon?: string
  onClick?: () => void
  active?: boolean
  children?: ReactNode
  hint?: string
}) {
  const key = hint ?? shortcut(name)
  return (
    <button type="button" className={'row' + (active ? ' chosen' : '')} onClick={onClick || (() => run(name))}>
      {icon && <Glyph name={icon} size={17} />}
      <span>{labelFor(name)}</span>
      {children || (key && <kbd>{key}</kbd>)}
    </button>
  )
}
export function Colors({
  value,
  onPick,
  colors = palette,
}: {
  value: string
  onPick: (s: string) => void
  colors?: string[]
}) {
  return (
    <div className="colors">
      {['transparent', ...colors].map((c) => (
        <button
          key={c}
          className={c === 'transparent' ? 'checker' : ''}
          title={c}
          aria-label={c}
          style={{ backgroundColor: c }}
          onClick={() => onPick(c)}
        >
          {value === c && <Glyph name="check" size={14} />}
        </button>
      ))}
      <input
        title="Custom color"
        aria-label="Custom color"
        type="color"
        value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#808080'}
        onChange={(e) => onPick(e.target.value)}
      />
    </div>
  )
}
function tableEdit(i: Item, axis: Axis, action: TableAction, index: number, value = 0) {
  b.commit(updateTable(b.items, i, axis, action, index, value), action + ' ' + axis)
  b.cell = undefined
  b.render()
}
function TableAdd({ item, axis, index, position }: { item: Item; axis: Axis; index: number; position: number }) {
  const col = axis === 'col'
  const [count, setCount] = useState(0)
  const [start, setStart] = useState<number>()
  const pixel = (e: React.PointerEvent) => (col ? e.clientX : e.clientY)
  const size = col ? 96 : 40
  const label = 'Insert after ' + axis + ' ' + index
  return (
    <button
      className="cell-add no-drag"
      aria-label={label}
      style={{
        ...(col ? { left: position, top: -10 } : { left: -10, top: position }),
        opacity: count ? 1 : undefined,
      }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        setStart(pixel(e))
        b.busy = true
      }}
      onPointerMove={(e) => {
        if (start !== undefined)
          setCount(clamp(Math.round((pixel(e) - start) / (size * b.view.z)), -Math.min(index, 32), 32))
      }}
      onPointerCancel={() => {
        setStart(undefined)
        setCount(0)
        b.busy = false
      }}
      onPointerUp={(e) => {
        e.preventDefault()
        setStart(undefined)
        b.busy = false
        if (!count) {
          tableEdit(item, axis, 'insert', index)
          return
        }
        let next = b.items
        for (let k = 0; k < Math.abs(count); k++) {
          const table = next.find((i) => i.id === item.id)!
          next = updateTable(next, table, axis, count > 0 ? 'insert' : 'delete', count > 0 ? index : index - k - 1)
        }
        b.cell = undefined
        b.commit(next, count > 0 ? 'Insert cells' : 'Delete cells')
        setCount(0)
      }}
      onClick={(e) => {
        if (!e.detail) tableEdit(item, axis, 'insert', index)
      }}
    >
      {count ? String(count) : '+'}
    </button>
  )
}
function TableHandles({ i }: { i: Item }) {
  const z = b.view.z
  return (
    <>
      {(['row', 'col'] as const).map((axis) => {
        const col = axis === 'col'
        if (i.erDomain && col) return null
        let pos = 0
        return sizes(i, axis).map((value, k) => {
          pos += value * z
          const label = axis + ' ' + (k + 1)
          return (
            <span key={label}>
              <button
                className="cell-grab no-drag"
                aria-label={'Select ' + label}
                draggable={!i.erDomain || k > 0}
                onDragStart={(e) => e.dataTransfer.setData('text/board-' + axis, String(k))}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.stopPropagation()
                  e.preventDefault()
                  const value = e.dataTransfer.getData('text/board-' + axis)
                  if (value) tableEdit(i, axis, 'move', +value, k)
                }}
                style={
                  col
                    ? { left: pos - value * z, top: -14, width: value * z, height: 11 }
                    : { top: pos - value * z, left: -14, width: 11, height: value * z }
                }
                onClick={() => {
                  b.cell = col ? [0, k] : [k, 0]
                  b.rangeEnd = col ? [i.cells!.length - 1, k] : [k, i.cells![0].length - 1]
                  b.panel = 'table'
                  b.render()
                }}
              />
              <span
                data-handle={'table:' + axis + ':' + k}
                className="cell-resize"
                style={
                  col
                    ? { top: 0, left: pos - 3, height: i.h * z, width: 6, cursor: 'col-resize' }
                    : { left: 0, top: pos - 3, width: i.w * z, height: 6, cursor: 'row-resize' }
                }
              />
              <TableAdd item={i} axis={axis} index={k + 1} position={pos} />
            </span>
          )
        })
      })}
    </>
  )
}
const place = (p: Point) => ({ left: p.x, top: p.y })
function Outline({ box, children, cls = '' }: { box: Box; children?: ReactNode; cls?: string }) {
  return (
    <div
      className={'outline ' + cls}
      style={{ ...place(b.screen(box)), width: box.w * b.view.z, height: box.h * b.view.z }}
    >
      {children}
    </div>
  )
}
export function Handles({ visible }: { visible: Box }) {
  const item = b.current,
    box = b.box,
    z = b.view.z,
    g = overlay.drag
  if (!item || b.presentation >= 0) return null
  const single = b.selection.length === 1
  if (item.type === 'connector' && single) {
    const { a, b: end } = endpoints(item, b.index)
    const points = route(item, b.index)
    const bend = item.bend || center(box)
    if (b.edit) return null
    return item.locked ? null : (
      <>
        {[a, end, bend].map((p, k) => (
          <span
            key={k}
            className={'port ' + (k === 2 ? 'bend' : '')}
            data-handle={['a', 'b', 'bend'][k]}
            style={place(b.screen(p))}
          />
        ))}
        {points.slice(1).map((p, k) => {
          const prev = points[k]
          return Math.hypot(p.x - prev.x, p.y - prev.y) * z > 40 ? (
            <span
              key={'s' + k}
              data-handle="bend"
              className="port segment"
              style={place(b.screen({ x: (p.x + prev.x) / 2, y: (p.y + prev.y) / 2 }))}
            />
          ) : null
        })}
      </>
    )
  }
  const handles = ['nw', 'ne', 'se', 'sw']
  const canConnect = single && !['section', 'stroke', 'table'].includes(item.type)
  return (
    <>
      {!single &&
        b.selected.map((i) => {
          const rect = itemBox(i, b.index)
          return intersects(visible, rect) ? <Outline key={i.id} box={rect} cls="multi" /> : null
        })}
      {item.symbol && (
        <button
          className="component-tag no-drag"
          style={place(b.screen(box))}
          onClick={() => {
            if (item.instance) {
              const master = b.index.get(item.instance)
              if (master) {
                b.selectItem(master)
                b.fit(b.selected)
              }
            } else b.toggle('component')
          }}
        >
          {item.instance ? '◇ ' : '❖ '}
          {item.componentName}
        </button>
      )}
      <Outline
        box={box}
        cls={item.locked ? 'locked' : item.symbol ? 'symbol' : single && item.type === 'table' ? 'table' : ''}
      >
        {!item.locked && (
          <>
            {!b.edit &&
              handles.map((h, k) => (
                <span
                  key={h}
                  className="handle"
                  data-handle={h}
                  style={{ left: k === 0 || k === 3 ? 0 : '100%', top: k < 2 ? 0 : '100%', cursor: h + '-resize' }}
                />
              ))}
            {sides.map((s, k) => (
              <span
                key={s}
                className="handle-edge"
                data-handle={s[0]}
                style={
                  k % 2
                    ? { left: k === 1 ? '100%' : 0, top: '50%', height: '90%', width: 7, cursor: 'ew-resize' }
                    : { top: k === 0 ? 0 : '100%', left: '50%', width: '90%', height: 7, cursor: 'ns-resize' }
                }
              />
            ))}
            {canConnect &&
              b.showQuick &&
              sides.map((s) => (
                <span
                  key={s}
                  className="port"
                  data-handle={'side:' + s}
                  style={place(anchor({ x: 0, y: 0, w: box.w * z, h: box.h * z }, s))}
                  onPointerEnter={(e) => ghostFor(s, e.shiftKey)}
                  onPointerLeave={clearGhost}
                />
              ))}
            {single && item.type === 'table' && !b.edit && <TableHandles i={item} />}
            {single && item.type === 'mind' && b.items.some((n) => n.parent === item.id) && (
              <button className="collapse no-drag" onClick={() => b.patch({ collapsed: !item.collapsed })}>
                {item.collapsed ? '+' : '−'}
              </button>
            )}
          </>
        )}
        {g?.action === 'resize' && (
          <small>
            {Math.round(box.w)} × {Math.round(box.h)}
          </small>
        )}
      </Outline>
    </>
  )
}
export function Feedback() {
  const { ghost, edge, box, hover, guides, measure, lasso } = overlay
  const target = hover ? b.index.get(hover) : null
  const area = b.box
  return (
    <div className="feedback">
      <div className="world" style={{ transform: `translate(${b.view.x}px,${b.view.y}px) scale(${b.view.z})` }}>
        {ghost && ghost.type !== 'connector' && <Node item={ghost} preview />}
        {edge && <Edge i={edge} index={ghost ? indexItems([...b.items, ghost]) : b.index} />}
        {lasso && (
          <svg className="edge">
            <path d={strokePath(lasso)} stroke="var(--blue)" strokeDasharray="4 4" fill="#498ad933" />
          </svg>
        )}
      </div>
      {ghost && !edge && !['stroke', 'mind', 'text'].includes(ghost.type) && (
        <Outline box={ghost} cls="dimension">
          <small>
            {ghost.cells
              ? ghost.cells.length + ' rows × ' + ghost.cells[0].length + ' columns'
              : Math.round(ghost.w) + ' × ' + Math.round(ghost.h)}
          </small>
        </Outline>
      )}
      {box && <Outline box={box} cls="marquee" />}
      {target &&
        target.type !== 'connector' &&
        (edge ||
          b.tool === 'connector' ||
          overlay.drag?.action === 'reconnect' ||
          (overlay.drag?.action === 'move' && target.type === 'mind')) && <Outline box={target} cls="attach" />}
      {guides.map((g) => (
        <div
          className="guide"
          key={g.axis}
          style={
            g.axis === 'x'
              ? { ...place(b.screen({ x: g.value, y: g.start })), width: 1, height: (g.end - g.start) * b.view.z }
              : { ...place(b.screen({ x: g.start, y: g.value })), height: 1, width: (g.end - g.start) * b.view.z }
          }
        />
      ))}
      {measure && (
        <Outline box={measure} cls="measure">
          <small>
            {Math.round(Math.max(0, measure.x - area.x - area.w, area.x - measure.x - measure.w))} ×{' '}
            {Math.round(Math.max(0, measure.y - area.y - area.h, area.y - measure.y - measure.h))} px
          </small>
        </Outline>
      )}
    </div>
  )
}

const moreActions = [
  'Wrap in section',
  'Duplicate',
  'Copy',
  'Cut',
  'Copy style',
  'Paste style',
  'Paste as',
  'Copy as Mermaid',
  'Copy as image',
  'Copy link to object',
  'Add link',
  'Bring to front',
  'Bring forward',
  'Send backward',
  'Send to back',
  'Save as default style',
  'Delete',
]
export function ActionList({ close }: { close: () => void }) {
  const componentActions = b.current?.instance
    ? ['Reset overrides', 'Detach instance']
    : b.current?.symbol
      ? ['Create instance', 'Detach instance']
      : ['Create component']
  const actions = b.current
    ? [
        b.current.locked ? 'Unlock' : 'Lock',
        ...(b.selection.length > 1 ? ['Group', 'Ungroup', 'Auto layout'] : []),
        ...componentActions,
        ...(b.current.type === 'image' || b.current.type === 'icon' || isShape(b.current.type)
          ? ['Flip horizontally']
          : []),
        ...moreActions,
      ]
    : [
        'Paste',
        'Paste as',
        'Copy as Mermaid',
        'Select all',
        'Zoom to content',
        'Toggle grid',
        'Toggle theme',
        'Keyboard shortcuts',
      ]
  return (
    <>
      {actions.map((name) => (
        <Row
          key={name}
          name={name}
          onClick={() => {
            run(name)
            close()
          }}
        />
      ))}
    </>
  )
}
const erTips: Tip[] = ['one', 'zeroOrOne', 'oneOrMany', 'zeroOrMany']
const tips: Tip[] = ['none', 'arrow', 'triangle', 'dot', 'circle', 'diamond', 'filledDiamond', 'bar', 'many']
export function FloatBar() {
  const i = b.current
  const [sub, set] = useState('')
  const [textMode, text] = useState(false)
  if (!i || b.busy || b.presentation >= 0 || b.menu || b.tool !== 'select' || b.palette) return null
  const box = b.box,
    p = b.screen(box)
  const offset = i.type === 'table' ? 90 : i.type === 'connector' && b.edit ? 64 : 80
  const top = p.y >= offset + 8 ? p.y - offset : Math.min(b.height - 50, p.y + box.h * b.view.z + 26)
  const multiple = b.selection.length > 1
  const labelMode = !!b.edit && i.type === 'connector'
  const table = !multiple && i.type === 'table' && !textMode
  const style: Style = b.cell ? { ...i, ...i.formats?.[b.cell.join(',')] } : i
  const patch = (value: Partial<Style>) => {
    const range = b.range
    if (range && i.cells) {
      const formats = { ...i.formats }
      for (let r = range.firstRow; r <= range.lastRow; r++)
        for (let c = range.firstCol; c <= range.lastCol; c++) {
          const key = r + ',' + c
          formats[key] = { ...formats[key], ...value }
        }
      b.patch({ formats })
    } else b.patch(value)
  }
  const toggle = (name: string) => set(sub === name ? '' : name)
  const small = (name: string, icon: string, fn: () => void, active = false) => (
    <Btn key={name} label={name} icon={icon} active={active} onClick={fn} />
  )
  const size = (diff: number) => patch({ fontSize: clamp(style.fontSize + diff, 6, 256) })
  const fmt = (field: 'bold' | 'italic' | 'strike' | 'underline') =>
    small(
      title(field),
      field,
      () => {
        if (b.edit && b.edit.label === undefined && getSelection()?.toString())
          document.execCommand(field === 'strike' ? 'strikeThrough' : field)
        else patch({ [field]: !style[field] })
      },
      style[field],
    )
  const chooseColor = (kind: 'fill' | 'stroke' | 'color', label: string) => (
    <Btn label={label} active={sub === kind} onClick={() => toggle(kind)}>
      <i
        className="swatch"
        style={{ backgroundColor: table && style[kind] === '#0d1114' ? undefined : style[kind] }}
      />
    </Btn>
  )
  const arrange = (action: string, icon = action) => small(title(action), icon, () => b.arrange(action))
  const fontSize = (
    <div className="strip">
      {small('Decrease font size', 'minus', () => size(-2))}
      <Btn label="Font size" onClick={() => toggle('size')}>
        {[16, 18].includes(style.fontSize) ? 'M' : style.fontSize}
      </Btn>
      {small('Increase font size', 'plus', () => size(2))}
    </div>
  )
  const width = Math.min(
    b.width - 24,
    textMode
      ? 692
      : multiple
        ? 650
        : i.type === 'connector'
          ? 592
          : i.type === 'mind' || i.type === 'annotation'
            ? 570
            : 492,
  )
  const cx = clamp(p.x + (box.w * b.view.z) / 2, width / 2 + 10, b.width - width / 2 - 10)
  const colorKey = sub as 'fill' | 'stroke' | 'color'
  const above = top > b.height * 0.52
  const colorPicker = ['fill', 'stroke', 'color'].includes(sub)
  return (
    <div
      className="float"
      style={{ top, left: cx, maxWidth: b.width - 16 }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className={'float-line surface ' + (table ? 'table-tools' : labelMode ? 'label-tools' : '')}>
        {i.locked ? (
          small('Unlock', 'unlock', () => b.patch({ locked: false }))
        ) : labelMode ? (
          <>
            {small('Back', 'left', commitEditor)}
            <em />
            {fontSize}
            <em />
            <div className="strip">
              {fmt('bold')}
              {fmt('italic')}
              {fmt('underline')}
            </div>
            <em />
            {small('Bulleted list', 'list', () => document.execCommand('insertUnorderedList'))}
            {small('Add link', 'link', () => b.toggle('url'))}
            {chooseColor('color', 'Text color')}
            <em />
            <div className="strip">
              {small('No background', 'dashed', () => patch({ fill: 'transparent' }), i.fill === 'transparent')}
              {small('Solid background', 'square', () => patch({ fill: '#2c3743' }), i.fill !== 'transparent')}
            </div>
          </>
        ) : table && i.erDomain ? (
          <>
            {small('Business domain', 'section', () => {
              const name = window.prompt('Business domain', i.erDomain)?.trim()
              if (name) b.patch({ erDomain: name })
            })}
            {small('Add field', 'plus', () => tableEdit(i, 'row', 'insert', (b.cell?.[0] ?? i.cells!.length - 1) + 1))}
            {b.cell && b.cell[0] > 0 && small('Delete field', 'trash', () => tableEdit(i, 'row', 'delete', b.cell![0]))}
            <em />
          </>
        ) : table ? (
          <>
            {i.cells![0].length === 2 && small('Convert to ER entity', 'table', () => {
              b.commit(convertEntity(b.items, i), 'Convert to ER entity')
            })}
            {fontSize}
            <em />
            {chooseColor('fill', 'Fill')}
            <em />
            <div className="strip">
              {(['header', 'column', 'stripes', 'plain', 'solid'] as const).map((v, k) =>
                small(
                  title(v),
                  ['sequence', 'columns', 'table', 'square', 'fill'][k],
                  () => b.patch({ tableStyle: v }),
                  (i.tableStyle || 'header') === v,
                ),
              )}
            </div>
            <em />
          </>
        ) : textMode ? (
          <>
            {small('Back', 'left', () => {
              text(false)
              set('')
            })}
            <em />
            {fontSize}
            <em />
            <div className="strip">
              {fmt('bold')}
              {fmt('italic')}
              {fmt('underline')}
              {fmt('strike')}
            </div>
            <em />
            {small('Bulleted list', 'list', () => document.execCommand('insertUnorderedList'))}
            {small('Numbered list', 'ordered', () => document.execCommand('insertOrderedList'))}
            {chooseColor('color', 'Text color')}
            <em />
            <div className="strip">
              {(['left', 'center', 'right'] as const).map((v) =>
                small('Align ' + v, 'align' + title(v), () => patch({ align: v }), style.align === v),
              )}
            </div>
            <em />
            <div className="strip">
              {(['top', 'center', 'bottom'] as const).map((v) =>
                small(
                  'Vertical ' + v,
                  v === 'center' ? 'middle' : v,
                  () => patch({ vertical: v }),
                  style.vertical === v,
                ),
              )}
            </div>
          </>
        ) : multiple ? (
          <>
            {small('Group', 'group', () => b.group())}
            {small('Ungroup', 'ungroup', () => b.group(true))}
            <em />
            {arrange('left', 'horizontalLeft')}
            {arrange('center', 'horizontalCenter')}
            {arrange('right', 'horizontalRight')}
            {arrange('top')}
            {arrange('middle')}
            {arrange('bottom')}
            <em />
            {arrange('distributeX')}
            {arrange('distributeY')}
            {arrange('auto')}
            {chooseColor('fill', 'Fill')}
            {small('Filter selection', 'settings', () => toggle('filter'))}
          </>
        ) : (
          <>
            {small('Text formatting', 'text', () => {
              text(true)
              set('')
              if (!b.edit) b.startEdit(i)
            })}
            <em />
            {i.type === 'connector' ? (
              <>
                {chooseColor('stroke', 'Connector color')}
                {(['straight', 'elbow', 'curve'] as const).map((route) =>
                  small(title(route), route, () => b.patch({ route, bend: undefined }), i.route === route),
                )}
                {small('Starting point', 'left', () => toggle('start'))}
                {small('Ending point', 'right', () => toggle('end'))}
                {small('Reverse', 'reverse', () => b.patch({ a: i.b, b: i.a }))}
                {small('Line hops', 'raise', () => toggle('hop'), !!i.hop && i.hop !== 'none')}
                {small('Line style', 'settings', () => toggle('line'))}
                {chooseColor('fill', 'Label background')}
              </>
            ) : (
              <>
                {isShape(i.type) && i.type !== 'table' && small('Change shape', 'shapes', () => toggle('shape'))}
                {['iphone', 'android', 'tablet', 'duo'].includes(i.type) && (
                  <>
                    {small(
                      'Status bar',
                      'panel',
                      () => b.patch({ statusBar: i.statusBar === false }),
                      i.statusBar !== false,
                    )}
                    {small('Keyboard', 'grid', () => b.patch({ keyboard: !i.keyboard }), i.keyboard)}
                  </>
                )}
                {i.type === 'annotation' &&
                  small('Number automatically', 'hash', () => b.patch({ numbered: !i.numbered }), !!i.numbered)}
                {i.type === 'mind' &&
                  small(i.src ? 'Remove image' : 'Attach image', 'image', () => {
                    if (i.src) b.patch({ src: undefined, h: i.parent ? 42 : 72 })
                    else chooseFile('image')
                  })}
                {i.type === 'card' && small('Card details', 'expand', () => b.toggle('card'))}
                {i.type === 'mind' && small('Add child', 'plus', () => b.branch(i, 'child'))}
                {[
                  'slider',
                  'progress',
                  'stars',
                  'tabs',
                  'mobileTabs',
                  'verticalTabs',
                  'checkbox',
                  'switch',
                  'radio',
                ].includes(i.type) && small('State', 'settings', () => toggle('state'))}
                {i.type === 'code' &&
                  small('Language', 'code', () => {
                    commitEditor()
                    b.toggle('lang')
                  })}
                {i.type !== 'stroke' && chooseColor('fill', 'Fill')}
                <em />
                {i.type !== 'note' && (
                  <>
                    <div className="strip">
                      {small('Solid fill', 'square', () => patch({ fill: i.stroke, weight: 0 }))}
                      {small(
                        'Outline',
                        'rectangle',
                        () => patch({ weight: 2, dash: 'solid', fill: '#0d1114' }),
                        i.weight > 0 && i.dash === 'solid',
                      )}
                      {small('Dashed', 'dashed', () => patch({ dash: 'dashed', weight: 2 }), i.dash === 'dashed')}
                    </div>
                    {chooseColor('stroke', 'Border color')}
                    {small('Line style', 'settings', () => toggle('line'))}
                  </>
                )}
                <em />
                {small('Icon', 'icon', () => toggle('icons'))}
                {(isShape(i.type) || i.type === 'image' || i.type === 'icon') &&
                  small('Rotate', 'rotate', () => b.rotate(i))}
                {i.type === 'mind' && i.parent && small('Flip branch', 'flip', () => b.patch({ flip: !i.flip }))}
              </>
            )}
          </>
        )}
        {!labelMode && !textMode && !i.locked && (
          <>
            <em />
            {small(i.symbol && !i.instance ? 'Create instance' : 'Duplicate', 'copy', () => b.duplicate())}
            {table
              ? !i.erDomain && small('Text formatting', 'text', () => text(true))
              : small('Add link', 'link', () => b.toggle('url'))}
            <em />
            {small('More options', 'options', () => toggle('more'))}
          </>
        )}
      </div>
      {sub && (
        <div
          className={'float-pop popup surface ' + (above ? 'above ' : '') + (sub === 'shape' ? 'shape-grid' : '')}
          style={{ maxHeight: above ? top - 8 : b.height - top - 56 }}
        >
          {colorPicker && (
            <Colors
              value={style[colorKey]}
              colors={i.type === 'note' ? notes : i.type === 'card' ? cardColors : palette}
              onPick={(c) => patch({ [sub]: c })}
            />
          )}
          {sub === 'shape' &&
            shapes
              .filter((s) => s !== 'table')
              .map((s) => (
                <Btn
                  key={s}
                  label={title(s)}
                  icon={s}
                  active={i.type === s}
                  onClick={() => {
                    b.patch({ type: s })
                    set('')
                  }}
                />
              ))}
          {sub === 'icons' && (
            <>
              <Row
                name="Remove icon"
                onClick={() => {
                  b.patch({ icon: undefined })
                  set('')
                }}
              />
              <IconList
                pick={(name) => {
                  b.patch({ icon: name })
                  set('')
                }}
              />
            </>
          )}
          {sub === 'size' &&
            [10, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 64, 96].map((n) => (
              <Row
                name={n + ' px'}
                active={style.fontSize === n}
                key={n}
                onClick={() => {
                  patch({ fontSize: n })
                  set('')
                }}
              />
            ))}

          {sub === 'line' && (
            <>
              {(['solid', 'dashed', 'dotted'] as const).map((d) => (
                <Row key={d} name={d} active={style.dash === d} onClick={() => patch({ dash: d })} />
              ))}
              {(['weight', 'radius', 'opacity'] as const).map((k) => (
                <label className="row" key={k}>
                  {title(k)}
                  <input
                    type="range"
                    min="0"
                    max={k === 'opacity' ? 1 : k === 'weight' ? 16 : 56}
                    step={k === 'opacity' ? 0.05 : 1}
                    value={style[k]}
                    onChange={(e) => patch({ [k]: +e.target.value })}
                  />
                </label>
              ))}
            </>
          )}
          {['start', 'end'].includes(sub) &&
            (i.erRelation ? erTips : tips).map((t) => (
              <Row
                key={t}
                name={title(t)}
                active={i[sub as 'start' | 'end'] === t}
                onClick={() => {
                  b.patch({ [sub]: t })
                  set('')
                }}
              />
            ))}
          {sub === 'hop' &&
            (['none', 'arc', 'gap'] as const).map((t) => (
              <Row key={t} name={t} active={i.hop === t} onClick={() => b.patch({ hop: t })} />
            ))}
          {sub === 'state' && (
            <>
              <Row name="Checked" active={i.checked} onClick={() => b.patch({ checked: !i.checked })} />
              <input
                type="range"
                min="0"
                max={i.type === 'stars' ? 5 : 100}
                value={i.value ?? 60}
                onChange={(e) => b.patch({ value: +e.target.value })}
              />
            </>
          )}
          {sub === 'filter' &&
            (['type', 'fill', 'stroke'] as const).map((key) => (
              <div key={key}>
                {[...new Set(b.selected.map((n) => n[key]))].map((v) => (
                  <Row
                    key={v}
                    name={title(key) + ' · ' + v}
                    onClick={() => {
                      b.select(b.selected.filter((n) => n[key] === v).map((n) => n.id))
                      set('')
                    }}
                  />
                ))}
              </div>
            ))}
          {sub === 'table' && <TableMenu i={i} />}
          {sub === 'more' && table && <Row name="Rows and columns" icon="table" onClick={() => set('table')} />}
          {sub === 'more' && (
            <ActionList
              close={() => {
                commitEditor()
                set('')
              }}
            />
          )}
        </div>
      )}
    </div>
  )
}
export function TableMenu({ i }: { i: Item }) {
  const [r, c] = b.cell || [0, 0]
  return (
    <>
      {(['row', 'col'] as const).map((axis) => {
        if (i.erDomain && axis === 'col') return null
        const pos = axis === 'row' ? r : c
        return (
          <div key={axis}>
            {(!i.erDomain || pos > 0) && <Row name={'Insert ' + axis + ' before'} onClick={() => tableEdit(i, axis, 'insert', pos)} />}
            <Row name={'Insert ' + axis + ' after'} onClick={() => tableEdit(i, axis, 'insert', pos + 1)} />
            {(!i.erDomain || pos > 0) && <Row name={'Delete ' + axis} onClick={() => tableEdit(i, axis, 'delete', pos)} />}
          </div>
        )
      })}
      <Row name="Sort ascending" onClick={() => tableEdit(i, 'row', 'asc', 0, c)} />
      <Row name="Sort descending" onClick={() => tableEdit(i, 'row', 'desc', 0, c)} />
    </>
  )
}
