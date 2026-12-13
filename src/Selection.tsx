import { useState, type ReactNode } from 'react'
import { board as b } from './board.ts'
import { cardColors, isShape, notes, palette, shapes, title } from './catalog.ts'
import { chooseFile, run, shortcut } from './commands.ts'
import { convertEntity } from './er.ts'
import { commitEditor } from './editor.tsx'
import { anchor, indexItems, itemBox, onPath, route, sides, sizes } from './geometry.ts'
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
  raw,
}: {
  name: string
  icon?: string
  onClick?: () => void
  active?: boolean
  children?: ReactNode
  hint?: string
  raw?: boolean
}) {
  const key = hint ?? (raw ? '' : shortcut(name))
  return (
    <button type="button" className={'row' + (active ? ' chosen' : '')} onClick={onClick || (() => run(name))}>
      {icon && <Glyph name={icon} size={17} />}
      <span>{raw ? name : title(name)}</span>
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
        title="自定义颜色"
        aria-label="自定义颜色"
        type="color"
        value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#808080'}
        onChange={(e) => onPick(e.target.value)}
      />
    </div>
  )
}
function tableEdit(i: Item, axis: Axis, action: TableAction, index: number, value = 0) {
  b.commit(updateTable(b.items, i, axis, action, index, value), title(action) + title(axis))
  b.cell = undefined
  b.render()
}
function TableAdd({ item, axis, index, position }: { item: Item; axis: Axis; index: number; position: number }) {
  const col = axis === 'col'
  const [count, setCount] = useState(0)
  const [start, setStart] = useState<number>()
  const pixel = (e: React.PointerEvent) => (col ? e.clientX : e.clientY)
  const size = col ? 96 : 40
  const label = '在第 ' + index + ' ' + title(axis) + '后插入'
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
        b.commit(next, count > 0 ? '插入单元格' : '删除单元格')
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
          const label = '第 ' + (k + 1) + ' ' + title(axis)
          return (
            <span key={label}>
              <button
                className="cell-grab no-drag"
                aria-label={'选择' + label}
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
    const points = route(item, b.index)
    const bend = item.bend || (item.route === 'elbow' ? onPath(points, 0.5) : center(box))
    if (b.edit) return null
    return item.locked ? null : (
      <>
        {[points[0], points.at(-1)!, bend].map((p, k) => (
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
  const formatting = labelMode || textMode
  // Use the available canvas width here, since an open sidebar can narrow it on tablets.
  const fullWidth = textMode || multiple ? 640 : i.type === 'note' ? 250 : 540
  const width = Math.min(b.width - 24, fullWidth)
  const compact = width < fullWidth
  const showMore = !i.locked && (!formatting || compact)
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
    <Btn key={name} label={title(name)} icon={icon} active={active} onClick={fn} />
  )
  const overflow: ReactNode[] = []
  function secondary(name: string, icon: string, fn: () => void, active = false) {
    if (!compact) return small(name, icon, fn, active)
    if (sub !== 'more') return null
    overflow.push(
      <Row
        key={name}
        name={name}
        icon={icon}
        active={active}
        onClick={() => {
          set('')
          fn()
        }}
      />,
    )
    return null
  }
  const size = (diff: number) => patch({ fontSize: clamp(style.fontSize + diff, 6, 256) })
  const fmt = (field: 'bold' | 'italic' | 'strike' | 'underline') => {
    const button = field === 'bold' || field === 'italic' ? small : secondary
    return button(
      title(field),
      field,
      () => {
        if (b.edit && b.edit.label === undefined && getSelection()?.toString())
          document.execCommand(field === 'strike' ? 'strikeThrough' : field)
        else patch({ [field]: !style[field] })
      },
      style[field],
    )
  }
  const chooseColor = (kind: 'fill' | 'stroke' | 'color', label: string) => (
    <Btn label={label} active={sub === kind} onClick={() => toggle(kind)}>
      <i
        className="swatch"
        style={{ backgroundColor: table && style[kind] === '#0d1114' ? undefined : style[kind] }}
      />
    </Btn>
  )
  const arrange = (action: string, icon = action) => secondary(title(action), icon, () => b.arrange(action))
  const fontSize = (
    <div className="strip">
      {small('减小字号', 'minus', () => size(-2))}
      <Btn label="字号" onClick={() => toggle('size')}>
        {[16, 18].includes(style.fontSize) ? 'M' : style.fontSize}
      </Btn>
      {small('增大字号', 'plus', () => size(2))}
    </div>
  )
  const cx = clamp(p.x + (box.w * b.view.z) / 2, width / 2 + 10, b.width - width / 2 - 10)
  const colorKey = sub as 'fill' | 'stroke' | 'color'
  const above = top > b.height * 0.52
  const colorPicker = ['fill', 'stroke', 'color'].includes(sub)
  return (
    <div
      className={'float' + (compact ? ' compact' : '')}
      style={{ top, left: cx, maxWidth: b.width - 16 }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className={'float-line surface ' + (table ? 'table-tools' : labelMode ? 'label-tools' : '')}>
        {i.locked ? (
          small('Unlock', 'unlock', () => b.patch({ locked: false }))
        ) : labelMode ? (
          <>
            {small('返回', 'left', commitEditor)}
            <em />
            {fontSize}
            <em />
            <div className="strip">
              {fmt('bold')}
              {fmt('italic')}
              {fmt('underline')}
            </div>
            <em />
            {secondary('Bulleted list', 'list', () => document.execCommand('insertUnorderedList'))}
            {secondary('Add link', 'link', () => b.toggle('url'))}
            {chooseColor('color', '文字颜色')}
            <em />
            <div className="strip">
              {secondary('无背景', 'dashed', () => patch({ fill: 'transparent' }), i.fill === 'transparent')}
              {secondary('纯色背景', 'square', () => patch({ fill: '#2c3743' }), i.fill !== 'transparent')}
            </div>
          </>
        ) : table && i.erDomain ? (
          <>
            {small('业务域', 'section', () => {
              const name = window.prompt('业务域', i.erDomain)?.trim()
              if (name) b.patch({ erDomain: name })
            })}
            {small('添加字段', 'plus', () => tableEdit(i, 'row', 'insert', (b.cell?.[0] ?? i.cells!.length - 1) + 1))}
            {b.cell && b.cell[0] > 0 && small('删除字段', 'trash', () => tableEdit(i, 'row', 'delete', b.cell![0]))}
            <em />
          </>
        ) : table ? (
          <>
            {i.cells![0].length === 2 && small('转换为 ER 实体', 'table', () => {
              b.commit(convertEntity(b.items, i), '转换为 ER 实体')
            })}
            {fontSize}
            <em />
            {chooseColor('fill', '填充色')}
            <em />
            <div className="strip">
              {(['header', 'column', 'stripes', 'plain', 'solid'] as const).map((v, k) =>
                secondary(
                  ['首行突出显示', '首列突出显示', '隔行底色', '简洁表格', '纯色表格'][k],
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
            {small('返回', 'left', () => {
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
            {secondary('Bulleted list', 'list', () => document.execCommand('insertUnorderedList'))}
            {secondary('有序列表', 'ordered', () => document.execCommand('insertOrderedList'))}
            {chooseColor('color', '文字颜色')}
            <em />
            <div className="strip">
              {(['left', 'center', 'right'] as const).map((v) =>
                secondary(title(v), 'align' + v[0].toUpperCase() + v.slice(1), () => patch({ align: v }), style.align === v),
              )}
            </div>
            <em />
            <div className="strip">
              {(['top', 'center', 'bottom'] as const).map((v) =>
                secondary(
                  title(v === 'center' ? 'middle' : v),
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
            {small('auto', 'auto', () => b.arrange('auto'))}
            {chooseColor('fill', '填充色')}
            {small('筛选选中对象', 'settings', () => toggle('filter'))}
          </>
        ) : (
          <>
            {small('文本格式', 'text', () => {
              text(true)
              set('')
              if (!b.edit) b.startEdit(i)
            })}
            <em />
            {i.type === 'connector' ? (
              <>
                {chooseColor('stroke', '连接线颜色')}
                {(['straight', 'elbow', 'curve'] as const).map((route) =>
                  secondary(title(route), route, () => b.patch({ route, bend: undefined }), i.route === route),
                )}
                {small('起点', 'left', () => toggle('start'))}
                {small('终点', 'right', () => toggle('end'))}
                {secondary('反转方向', 'reverse', () => b.patch({ a: i.b, b: i.a }))}
                {secondary('跨线样式', 'raise', () => toggle('hop'), !!i.hop && i.hop !== 'none')}
                {small('线条样式', 'settings', () => toggle('line'))}
                {chooseColor('fill', '标签背景')}
              </>
            ) : (
              <>
                {isShape(i.type) && i.type !== 'table' && small('更改形状', 'shapes', () => toggle('shape'))}
                {['iphone', 'android', 'tablet', 'duo'].includes(i.type) && (
                  <>
                    {small(
                      '状态栏',
                      'panel',
                      () => b.patch({ statusBar: i.statusBar === false }),
                      i.statusBar !== false,
                    )}
                    {small('键盘', 'grid', () => b.patch({ keyboard: !i.keyboard }), i.keyboard)}
                  </>
                )}
                {i.type === 'annotation' &&
                  small('自动编号', 'hash', () => b.patch({ numbered: !i.numbered }), !!i.numbered)}
                {i.type === 'mind' &&
                  small(i.src ? '移除图片' : '添加图片', 'image', () => {
                    if (i.src) b.patch({ src: undefined, h: i.parent ? 42 : 72 })
                    else chooseFile('image')
                  })}
                {i.type === 'card' && small('卡片详情', 'expand', () => b.toggle('card'))}
                {i.type === 'mind' && small('添加子节点', 'plus', () => b.branch(i, 'child'))}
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
                ].includes(i.type) && small('状态', 'settings', () => toggle('state'))}
                {i.type === 'code' &&
                  small('编程语言', 'code', () => {
                    commitEditor()
                    b.toggle('lang')
                  })}
                {i.type !== 'stroke' && chooseColor('fill', '填充色')}
                <em />
                {i.type !== 'note' && (
                  <>
                    <div className="strip">
                      {secondary('纯色填充', 'square', () => patch({ fill: i.stroke, weight: 0 }))}
                      {secondary(
                        '轮廓',
                        'rectangle',
                        () => patch({ weight: 2, dash: 'solid', fill: '#0d1114' }),
                        i.weight > 0 && i.dash === 'solid',
                      )}
                      {secondary('虚线', 'dashed', () => patch({ dash: 'dashed', weight: 2 }), i.dash === 'dashed')}
                    </div>
                    {chooseColor('stroke', '边框颜色')}
                    {small('线条样式', 'settings', () => toggle('line'))}
                  </>
                )}
                <em />
                {secondary('图标', 'icon', () => toggle('icons'))}
                {(isShape(i.type) || i.type === 'image' || i.type === 'icon') &&
                  secondary('旋转', 'rotate', () => b.rotate(i))}
                {i.type === 'mind' && i.parent && secondary('翻转分支', 'flip', () => b.patch({ flip: !i.flip }))}
              </>
            )}
          </>
        )}
        {!formatting && !i.locked && (
          <>
            <em />
            {small(i.symbol && !i.instance ? 'Create instance' : 'Duplicate', 'copy', () => b.duplicate())}
            {table
              ? !i.erDomain && small('文本格式', 'text', () => text(true))
              : !compact && small('Add link', 'link', () => b.toggle('url'))}
            <em />
          </>
        )}
        {showMore && small('更多选项', 'options', () => toggle('more'), sub === 'more')}
      </div>
      {sub && (sub !== 'more' || showMore) && (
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
                name="移除图标"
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
              <Row name="已选中" active={i.checked} onClick={() => b.patch({ checked: !i.checked })} />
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
                    name={(key === 'stroke' ? '边框色' : title(key)) + ' · ' + title(v)}
                    onClick={() => {
                      b.select(b.selected.filter((n) => n[key] === v).map((n) => n.id))
                      set('')
                    }}
                  />
                ))}
              </div>
            ))}
          {sub === 'table' && <TableMenu i={i} />}
          {sub === 'more' && overflow.length > 0 && (
            <div onMouseDown={event => event.preventDefault()}>
              {overflow}
              {!formatting && <hr />}
            </div>
          )}
          {sub === 'more' && table && <Row name="行和列" icon="table" onClick={() => set('table')} />}
          {sub === 'more' && !formatting && (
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
            {(!i.erDomain || pos > 0) && <Row name={axis === 'row' ? '在上方插入行' : '在左侧插入列'} onClick={() => tableEdit(i, axis, 'insert', pos)} />}
            <Row name={axis === 'row' ? '在下方插入行' : '在右侧插入列'} onClick={() => tableEdit(i, axis, 'insert', pos + 1)} />
            {(!i.erDomain || pos > 0) && <Row name={'删除' + title(axis)} onClick={() => tableEdit(i, axis, 'delete', pos)} />}
          </div>
        )
      })}
      <Row name="升序排列" onClick={() => tableEdit(i, 'row', 'asc', 0, c)} />
      <Row name="降序排列" onClick={() => tableEdit(i, 'row', 'desc', 0, c)} />
    </>
  )
}
