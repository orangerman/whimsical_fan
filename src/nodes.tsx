import { Domains, Entity, overviewIndex, type erFocus } from './ErView.tsx'
import { cardinalityLabel } from './er.ts'
import { memo, type CSSProperties } from 'react'
import { board, hasTitle } from './board.ts'
import { isFrame, isWire, title } from './catalog.ts'
import { Glyph, OfflineIcon } from './icons.tsx'
import { CodeText } from './code.tsx'
import { appearance, cardTitleLines } from './model.ts'
import { clean, font } from './editor.tsx'
import { connectorPath, curvePoints, indexItems, onPath, route, sizes, type Index } from './geometry.ts'
import { center, type Item, type Point, type Tip } from './types.ts'

const dashes = (i: Item) => (i.dash === 'dashed' ? '8 6' : i.dash === 'dotted' ? '1 5' : undefined)
const align = { center: 'center', top: 'flex-start', bottom: 'flex-end' }
const coords = (p: Point) => p.x + ' ' + p.y
export function strokePath(points: Point[]) {
  if (!points.length) return ''
  let d = 'M' + coords(points[0])
  for (let k = 1; k < points.length - 1; k++) {
    const p = points[k],
      next = points[k + 1]
    d += ' Q' + coords(p) + ' ' + coords({ x: (p.x + next.x) / 2, y: (p.y + next.y) / 2 })
  }
  return d + ' L' + coords(points.at(-1)!)
}
export const strokePoints = (item: Item) => item.points!.map((p) => ({ x: p.x * item.w, y: p.y * item.h }))

function Shape({ i }: { i: Item }) {
  const { w, h } = i
  const x = w / 2,
    y = h / 2,
    d = Math.min(w * 0.22, h * 0.45)
  const paths: Record<string, string> = {
    diamond: `M${x} 0 L${w} ${y} ${x} ${h} 0 ${y}Z`,
    triangle: `M${x} 0 L${w} ${h} 0 ${h}Z`,
    hexagon: `M0 ${y} L${d} 0 H${w - d} L${w} ${y} ${w - d} ${h} H${d}Z`,
    trapezoid: `M${d} 0 H${w - d} L${w} ${h} H0Z`,
    parallelogram: `M${d} 0 H${w} L${w - d} ${h} H0Z`,
    parallelogramLeft: `M0 0 H${w - d} L${w} ${h} H${d}Z`,
    cylinder: `M0 ${h * 0.12} A${x} ${h * 0.12} 0 0 1 ${w} ${h * 0.12} V${h * 0.88} A${x} ${h * 0.12} 0 0 1 0 ${h * 0.88}Z M0 ${h * 0.12} A${x} ${h * 0.12} 0 0 0 ${w} ${h * 0.12}`,
    annotation: `M0 0 H${w} V${h * 0.8} H${w * 0.74} L${w * 0.86} ${h} ${w * 0.54} ${h * 0.8} H0Z`,
    line: `M0 ${i.flip ? h : 0} L${w} ${i.flip ? 0 : h}`,
    cross: `M0 0L${w} ${h} M0 ${h}L${w} 0`,
    bracket: `M${w} 0 Q${x} 0 ${x} ${y / 2}T0 ${y}Q${x} ${y} ${x} ${1.5 * y}T${w} ${h}`,
  }
  const stroke = ['line', 'cross', 'bracket', 'stroke'].includes(i.type)
  let body
  if (i.type === 'stroke') body = <path d={strokePath(strokePoints(i))} />
  else if (i.type === 'circle') body = <ellipse cx={x} cy={y} rx={x} ry={y} />
  else if (i.type === 'star')
    body = (
      <polygon
        points={Array.from({ length: 18 }, (_, k) => {
          const r = k % 2 ? 0.65 : 1,
            t = (k * Math.PI) / 9
          return x + x * r * Math.sin(t) + ',' + (y - y * r * Math.cos(t))
        }).join(' ')}
      />
    )
  else if (i.type === 'cloud')
    body = (
      <path
        transform={`scale(${w / 100} ${h / 100})`}
        vectorEffect="non-scaling-stroke"
        d="M18 77C-3 85-5 46 8 43C1 21 19 10 28 16C36-8 62-1 67 13C83 1 96 24 91 35C105 40 101 67 92 69C95 89 79 98 69 91C58 104 38 102 34 91C22 99 10 89 18 77Z"
      />
    )
  else if (i.type === 'sequence')
    body = (
      <>
        <rect width={w} height={50} rx={i.radius} />
        <path strokeDasharray="6 4" d={`M${x} 50V${h}`} />
        {i.activations?.map(({ top, height, depth }, k) => (
          <rect key={k} x={x - 7 + depth * 7} y={top} width={14} height={height} rx={2} />
        ))}
      </>
    )
  else if (paths[i.type]) body = <path d={paths[i.type]} />
  else body = <rect width={w} height={h} rx={i.type === 'pill' ? y : i.radius} />
  return (
    <svg
      width={w}
      height={h}
      className="shape"
      fill={stroke ? 'none' : i.fill}
      stroke={i.stroke}
      strokeWidth={i.weight}
      strokeLinejoin="round"
      strokeLinecap="round"
      strokeDasharray={dashes(i)}
      style={{ transform: i.flip && i.type !== 'line' ? 'scaleX(-1)' : undefined }}
    >
      {stroke && (
        <g stroke="transparent" strokeWidth={14}>
          {body}
        </g>
      )}
      {body}
    </svg>
  )
}
function Wire({ i, editing }: { i: Item; editing: boolean }) {
  const t = editing ? '' : i.text
  const border = `${i.weight}px ${i.dash} ${i.stroke}`
  const regular: CSSProperties = { background: i.fill, border, borderRadius: i.radius }
  const value = i.value ?? 60
  const tint = i.stroke
  switch (i.type) {
    case 'wireLink':
      return <u style={{ color: '#79b6ff' }}>{t}</u>
    case 'switch':
      return (
        <div className="switch" style={{ background: i.checked ? '#498ad9' : tint }}>
          <b style={{ marginLeft: i.checked ? i.w - i.h : 0 }} />
        </div>
      )
    case 'radio':
    case 'checkbox':
      return (
        <div className="wire-label">
          <span className="boxmark" style={{ border, borderRadius: i.type === 'radio' ? '50%' : 4 }}>
            {i.checked && <Glyph name={i.type === 'radio' ? 'circle' : 'check'} size={14} />}
          </span>
          {t}
        </div>
      )
    case 'progress':
    case 'slider':
      return (
        <div className="progress" style={{ background: i.fill, height: i.type === 'slider' ? 5 : '100%' }}>
          <b style={{ width: value + '%', background: tint }}>
            {i.type === 'slider' && <i style={{ background: tint }} />}
          </b>
        </div>
      )
    case 'avatar':
      return (
        <div className="full mid" style={{ ...regular, borderRadius: '50%' }}>
          <Glyph name="avatar" size={Math.min(i.h, i.w) * 0.8} />
        </div>
      )
    case 'placeholder':
    case 'player':
      return (
        <div className="full mid" style={regular}>
          <Glyph name={i.type === 'player' ? 'present' : 'image'} size={Math.min(i.w, i.h) * 0.35} />
        </div>
      )
    case 'tabs':
    case 'verticalTabs':
    case 'mobileTabs':
      return (
        <div className={'full mid tabs ' + i.type} style={regular}>
          {t.split('\n').map((tab, k) => (
            <div data-tab={k} key={k} style={k === (i.value ?? 0) ? { background: tint, color: '#10151c' } : {}}>
              {i.type === 'mobileTabs' && <Glyph name={['board', 'search', 'avatar'][k % 3]} />}
              {tab}
            </div>
          ))}
        </div>
      )
    case 'block':
      return (
        <div className="lines">
          {Array.from({ length: Math.max(1, Math.floor(i.h / 18)) }, (_, k) => (
            <b key={k} style={{ background: tint }} />
          ))}
        </div>
      )
    case 'map':
      return (
        <div className="full mid map-fill" style={{ border, backgroundColor: i.fill }}>
          <Glyph name="pin" size={36} />
        </div>
      )
    case 'stars':
      return (
        <div className="full mid">
          {[0, 1, 2, 3, 4].map((k) => (
            <span key={k} data-star={k + 1} style={{ color: k < (i.value ?? 4) ? '#edc46b' : tint }}>
              <Glyph name="star" size={Math.min(i.w / 5, i.h)} />
            </span>
          ))}
        </div>
      )
    case 'tooltip':
      return (
        <div
          className="full mid"
          style={{
            ...regular,
            clipPath: 'polygon(0 0,100% 0,100% 80%,55% 80%,50% 100%,45% 80%,0 80%)',
            paddingBottom: 8,
          }}
        >
          {t}
        </div>
      )
    case 'lorem':
      return (
        <div className="full" style={{ whiteSpace: 'pre-wrap' }}>
          {t}
        </div>
      )
    default:
      return (
        <div
          className="full wire-label"
          style={{
            ...regular,
            padding: 10,
            justifyContent: i.type === 'dropdown' ? 'space-between' : i.align,
            alignItems: i.type === 'textarea' ? 'flex-start' : 'center',
            whiteSpace: 'pre-wrap',
          }}
        >
          {t}
          {i.type === 'dropdown' && <Glyph name="down" />}
        </div>
      )
  }
}
function Frame({ i }: { i: Item }) {
  const style = { background: i.fill, border: `${i.weight}px ${i.dash} ${i.stroke}` }
  if (i.type === 'section' || i.type === 'plain')
    return <div className="full" style={{ ...style, borderRadius: i.radius }} />
  if (i.type === 'window')
    return (
      <div className="full" style={{ ...style, borderRadius: 8 }}>
        <div className="window-top">
          <i />
          <i />
          <i />
          <span />
        </div>
      </div>
    )
  return (
    <div className="full mid" style={{ gap: 12 }}>
      {Array.from({ length: i.type === 'duo' ? 2 : 1 }, (_, k) => (
        <div
          className={'full device ' + i.type}
          style={{ ...style, borderWidth: Math.max(4, i.weight * 4) }}
          key={k}
        >
          <b />
          {i.statusBar !== false && (
            <div>
              9:41<span>▴ ▰</span>
            </div>
          )}
          {i.keyboard && (
            <section className="device-keys">
              {['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM', '123   Space   ↵'].map((row) => (
                <p key={row}>{row}</p>
              ))}
            </section>
          )}
          <i />
        </div>
      ))}
    </div>
  )
}
function Table({ i, editing, cell }: { i: Item; editing: boolean; cell?: [number, number] }) {
  const range = cell && board.range
  return (
    <div
      className="full sheet"
      style={{
        gridTemplateColumns: sizes(i, 'col')
          .map((n) => n + 'px')
          .join(' '),
        gridTemplateRows: sizes(i, 'row')
          .map((n) => n + 'px')
          .join(' '),
        outline: `${i.weight}px ${i.dash} ${i.stroke}`,
      }}
    >
      {i.cells!.flatMap((row, r) =>
        row.map((val, c) => {
          const header = { header: r === 0, column: c === 0, stripes: r % 2 === 0, plain: false, solid: true }[
            i.tableStyle || 'header'
          ]
          const key = r + ',' + c,
            selected =
              range && r >= range.firstRow && r <= range.lastRow && c >= range.firstCol && c <= range.lastCol,
            f = { ...i, ...i.formats?.[key] }
          return (
            <div
              key={key}
              data-cell={key}
              style={{
                ...font(f),
                background:
                  header && !i.formats?.[key]?.fill
                    ? f.fill === '#ffffff'
                      ? '#dce2e9'
                      : '#2c3743'
                    : f.fill === '#ffffff'
                      ? '#f9fbfd'
                      : f.fill,
                boxShadow: `inset 0 0 0 ${i.weight / 2}px ${i.stroke}`,
                outline: selected ? '2px solid var(--blue)' : '',
                zIndex: selected ? 1 : 0,
                justifyContent: f.align,
                alignItems: align[f.vertical],
              }}
            >
              {!(selected && editing) && (
                <>
                  {i.cellImages?.[key] && (
                    <img
                      src={i.cellImages[key]}
                      style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
                      draggable={false}
                    />
                  )}
                  {i.cellHtml?.[key] ? <span dangerouslySetInnerHTML={{ __html: clean(i.cellHtml[key]) }} /> : val}
                </>
              )}
            </div>
          )
        }),
      )}
    </div>
  )
}
export const Node = memo(function Node({
  item,
  editing = false,
  cell,
  preview = false,
  hot,
  compact = false,
  light = board.light,
}: {
  item: Item
  editing?: boolean
  cell?: [number, number]
  rangeEnd?: [number, number]
  preview?: boolean
  hot?: Set<number>
  compact?: boolean
  light?: boolean
}) {
  const i = appearance(item, light)
  let content
  const { type, w, h } = i
  const swapped = i.rotation === 90 || i.rotation === 270
  const transform = i.rotation ? 'rotate(' + i.rotation + 'deg)' : undefined
  const rotated: CSSProperties = {
    position: 'absolute',
    width: swapped ? h : w,
    height: swapped ? w : h,
    transform,
  }
  const text = editing ? '' : i.text
  const base = { background: i.fill, borderRadius: i.radius }
  const icon = i.icon && <OfflineIcon name={i.icon} size={type === 'icon' ? Math.min(w, h) : i.fontSize * 1.3} />
  if (hasTitle(i))
    content = (
      <>
        <div className="frame-title">{text}</div>
        <Frame i={i} />
      </>
    )
  else if (isWire(type)) content = <Wire i={i} editing={editing} />
  else if (type === 'table' && i.erDomain)
    content = <Entity i={i} hot={hot} compact={compact} cell={cell} editing={editing} />
  else if (type === 'table') content = <Table i={i} editing={editing} cell={cell} />
  else if (type === 'icon')
    content = (
      <div className="mid" style={{ ...rotated, scale: i.flip ? '-1 1' : undefined }}>
        {icon}
      </div>
    )
  else if (type === 'image')
    content = (
      <img
        className="full"
        style={{ ...rotated, scale: i.flip ? '-1 1' : undefined }}
        draggable={false}
        src={i.src}
        alt={text}
      />
    )
  else if (type === 'video') content = <video className="full" src={i.src} controls />
  else if (type === 'file' || type === 'link')
    content = (
      <div className="full wire-label file" style={base}>
        <Glyph name={type} />
        <span>{text || (!editing && i.url)}</span>
      </div>
    )
  else if (type === 'stack')
    content = (
      <div className="full stack" style={base}>
        <strong>{text}</strong>
        {!preview && (
          <button
            data-addcard=""
            aria-label="添加卡片"
            style={{
              top: Math.max(
                i.text ? 48 : 12,
                ...board.items.filter((card) => card.parent === i.id).map((c) => c.y + c.h - i.y + 12),
              ),
            }}
          >
            <Glyph name="plus" />
          </button>
        )}
      </div>
    )
  else if (type === 'card') {
    const tags = i.tags || []
    content = (
      <div className="full card" style={base}>
        {!editing && tags.length > 0 && (
          <div className="card-tags" title={tags.join(', ')}>
            {tags.slice(0, 3).map((tag, index) => (
              <span className="tag" key={index}>{tag}</span>
            ))}
            {tags.length > 3 && <span>+{tags.length - 3}</span>}
          </div>
        )}
        <div className="wire-label">
          {!preview && !editing && (
            <button
              aria-label={i.checked ? '标记卡片为未完成' : '标记卡片为已完成'}
              data-toggle=""
              className={i.checked ? 'done' : ''}
            >
              {i.checked && <Glyph name="check" size={13} />}
            </button>
          )}
          <span
            title={text}
            style={{ WebkitLineClamp: cardTitleLines(i), textDecoration: i.checked ? 'line-through' : 'none' }}
          >
            {text}
          </span>
        </div>
        {!editing && i.details && <small title={i.details}>{i.details}</small>}
      </div>
    )
  } else
    content = (
      <>
        {type !== 'text' &&
          (i.rotation ? (
            <div style={rotated}>
              <Shape i={swapped ? { ...i, h: w, w: h } : i} />
            </div>
          ) : (
            <Shape i={i} />
          ))}
        {i.type === 'mind' && i.src && (
          <img className="mind-image" style={{ height: h - 40 }} src={i.src} draggable={false} />
        )}
        {i.numbered && <span className="number">{board.items.filter((i) => i.numbered).indexOf(item) + 1}</span>}
        {!editing && (text || icon) && (
          <div
            className={'body ' + type}
            style={{
              height: type === 'sequence' ? 50 : type === 'annotation' ? '80%' : '100%',
              alignItems: i.src ? 'flex-end' : align[i.vertical],
              justifyContent: i.align,
            }}
          >
            {icon}
            {type === 'code' ? (
              <CodeText text={text} language={i.language && title(i.language)} />
            ) : i.html ? (
              <div dangerouslySetInnerHTML={{ __html: clean(i.html) }} />
            ) : (
              <span>{text}</span>
            )}
          </div>
        )}
        {type === 'code' && (
          <button
            className="code-label no-drag"
            onClick={() => {
              board.select([i.id])
              board.toggle('lang')
            }}
          >
            {i.language && title(i.language)}
          </button>
        )}
      </>
    )
  return (
    <div
      className={'node node-' + type + (preview ? ' ghost' : '')}
      data-id={i.id}
      style={{
        ...font(i),
        left: i.x,
        top: i.y,
        width: w,
        height: h,
        opacity: i.opacity,
        overflow: isFrame(type) ? 'visible' : undefined,
      }}
    >
      {content}
    </div>
  )
})
function marker(tip: Tip, stroke: string, id: string) {
  const fill = tip === 'dot' || tip === 'filledDiamond' || tip === 'triangle' ? stroke : 'var(--canvas)'
  let shape
  if (cardinalityLabel(tip)) {
    const many = tip === 'oneOrMany' || tip === 'zeroOrMany'
    const optional = tip === 'zeroOrMany' || tip === 'zeroOrOne'
    return (
      <marker id={id} refX="25" refY="10" markerWidth="26" markerHeight="20"
        markerUnits="userSpaceOnUse" orient="auto-start-reverse" stroke={stroke} strokeWidth="2" fill="none">
        <path d={many ? 'M25 2L13 10L25 18' : 'M19 2V18'} />
        {optional ? <circle cx="7" cy="10" r="5" fill="var(--canvas)" /> : <path d="M8 2V18" />}
      </marker>
    )
  }
  switch (tip) {
    case 'none':
      return null
    case 'dot':
    case 'circle':
      shape = <circle cx={8} cy={8} r={5} />
      break
    case 'diamond':
    case 'filledDiamond':
      shape = <path d="M1 8L8 2L15 8L8 14Z" />
      break
    case 'bar':
      shape = <path d="M14 1V15" />
      break
    case 'many':
      shape = <path d="M15 1L3 8L15 15M3 8H15" fill="none" />
      break
    default:
      shape = (
        <path d={tip === 'arrow' ? 'M5 2L14 8L5 14' : 'M6 2L14 8L6 14Z'} fill={tip === 'arrow' ? 'none' : fill} />
      )
  }
  return (
    <marker
      key={id}
      id={id}
      refX="14"
      refY="8"
      markerWidth={16}
      markerHeight={16}
      markerUnits="userSpaceOnUse"
      orient="auto-start-reverse"
      stroke={stroke}
      strokeLinejoin="round"
      strokeWidth="2"
      fill={fill}
    >
      {shape}
    </marker>
  )
}
export function Edge({
  i,
  index,
  selected = false,
  editing,
  prior = [],
}: {
  i: Item
  index: Index
  selected?: boolean
  editing?: number | null
  prior?: Point[][]
}) {
  i = appearance(i, board.light)
  const points = route(i, index, i.erRelation ? 2 : 8)
  const d = connectorPath(points, i, prior)
  const labelPath = i.route === 'curve' ? curvePoints(points) : points
  return (
    <>
      <svg className="edge" width="1" height="1" data-id={i.id} opacity={i.opacity}>
        <defs>
          {marker(i.start || 'none', i.stroke, 'a' + i.id)}
          {marker(i.end || 'triangle', i.stroke, 'b' + i.id)}
        </defs>
        <path
          d={d}
          stroke="transparent"
          strokeWidth={Math.max(15, i.weight + 10)}
          pointerEvents="stroke"
          fill="none"
        />
        {selected && <path d={d} stroke="var(--blue)" fill="none" strokeWidth={i.weight + 2} />}
        <path
          d={d}
          stroke={i.stroke}
          strokeWidth={i.weight}
          strokeLinecap="round"
          strokeDasharray={dashes(i)}
          fill="none"
          markerStart={i.start && i.start !== 'none' ? 'url(#a' + i.id + ')' : undefined}
          markerEnd={i.end !== 'none' ? 'url(#b' + i.id + ')' : undefined}
        />
      </svg>
      {[{ position: 0.5, text: i.text }, ...(i.labels || [])].map((l, k) => {
        const p = onPath(labelPath, l.position)
        const from = cardinalityLabel(i.start), to = cardinalityLabel(i.end)
        const ratio = !k && i.erRelation && from && to ? from + ' : ' + to : ''
        if ((!l.text && !ratio) || editing === k - 1) return null
        return (
          <div
            key={k}
            className={ratio ? 'edge-label er-label' : 'edge-label'}
            data-id={i.id}
            data-label={k - 1}
            style={{
              ...font(i),
              left: p.x,
              top: p.y,
              opacity: i.erRelation ? i.opacity : undefined,
              borderColor: i.stroke,
              background: i.fill === 'transparent' ? 'var(--canvas)' : i.fill,
            }}
          >
            {ratio && <strong>{ratio}</strong>}
            {l.text}
          </div>
        )
      })}
    </>
  )
}
export function Branch({ parent, i }: { parent: Item; i: Item }) {
  const left = center(i).x < center(parent).x
  const a = { x: left ? parent.x : parent.x + parent.w, y: center(parent).y },
    b = { x: left ? i.x + i.w : i.x, y: center(i).y }
  const x = (a.x + b.x) / 2
  return (
    <svg width="1" height="1" className="edge">
      <path
        d={`M${coords(a)} C${x} ${a.y} ${x} ${b.y} ${coords(b)}`}
        fill="none"
        stroke={i.stroke}
        strokeWidth="3"
      />
    </svg>
  )
}
export function Artwork({
  items,
  all = items,
  interactive = false,
  overview = false,
  focus,
}: {
  items: Item[]
  all?: Item[]
  interactive?: boolean
  overview?: boolean
  focus?: ReturnType<typeof erFocus>
}) {
  const original = interactive ? board.index : indexItems(all)
  const index = overview ? overviewIndex(original, board.selection.length === 1 ? board.current : undefined) : original
  if (overview) items = items.map((i) => index.get(i.id)!)
  function highlight(i: Item) {
    if (!focus) return i
    if (focus.edges.has(i)) return { ...i, stroke: board.light ? '#087866' : '#64e6ce', weight: 3 }
    if (i.erRelation || (i.erDomain && !focus.rows.has(i.id))) return { ...i, opacity: i.opacity * 0.42 }
    return i
  }
  const prior: Point[][] = []
  const selected = new Set(interactive ? board.selection : [])
  const hops = items.some((i) => i.hop && i.hop !== 'none')
  const edges = items
    .filter((i) => i.type === 'connector')
    .map((i) => {
      const result = (
        <Edge
          key={i.id}
          i={highlight(i)}
          index={index}
          prior={hops && i.hop ? prior.slice() : []}
          selected={selected.has(i.id)}
          editing={interactive && board.edit?.id === i.id ? (board.edit.label ?? -1) : null}
        />
      )
      if (hops && i.route !== 'curve') prior.push(route(i, index))
      return result
    })
  const render = (i: Item) => (
    <Node
      key={i.id}
      item={highlight(i)}
      compact={i !== original.get(i.id)}
      hot={focus?.rows.get(i.id)}
      light={board.light}
      editing={interactive && board.edit?.id === i.id && !board.edit.card}
      cell={interactive && board.selection[0] === i.id ? board.cell : undefined}
      rangeEnd={interactive && board.selection[0] === i.id ? board.rangeEnd : undefined}
    />
  )
  const background = (i: Item) => hasTitle(i) || i.type === 'stack'
  return (
    <>
      {items.filter(background).map(render)}
      {overview && <Domains items={items} />}
      {items
        .filter((i) => i.type === 'mind' && i.parent && index.has(i.parent))
        .map((i) => (
          <Branch key={i.id} i={i} parent={index.get(i.parent!)!} />
        ))}
      {items.filter((i) => !background(i) && i.type !== 'connector').map(render)}
      {edges}
    </>
  )
}
