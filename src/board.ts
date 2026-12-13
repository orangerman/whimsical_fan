import { cardColors, isContainer, isFrame, isShape, notes, title, type Kind, type Mode, type Tool } from './catalog.ts'
import { indexItems, itemBox, sceneBox } from './geometry.ts'
import {
  arrange,
  autoLayout,
  cardHeight,
  copies,
  create,
  dropCard,
  expand,
  layoutMind,
  mindAdd,
  patchItems,
  quickAdd,
  removeItems,
  stackCards,
  styleOf,
  syncInstances,
  validate,
  visibleItems,
} from './model.ts'
import {
  center,
  clamp,
  grid,
  uid,
  type Box,
  type Item,
  type Point,
  type Scene,
  type Side,
  type Style,
  type View,
} from './types.ts'

type State = { scene: Scene; selection: string[]; label: string }
export type CardDraft = { text: string; details: string; tags: string }
function cardDraft(i: Item): CardDraft {
  return { text: i.text, details: i.details || '', tags: i.tags?.join(', ') || '' }
}
export type Edit = {
  id: string
  cell?: [number, number]
  label?: number
  initial?: string
  card?: CardDraft
  dirty?: boolean
}
export class Board {
  scene: Scene = { items: [], name: '未命名' }
  selection: string[] = []
  view: View = { x: 0, y: 0, z: 1 }
  width = 1000
  height = 720
  mode: Mode = 'diagram'
  tool: Tool = 'select'
  palette = ''
  panel = ''
  menu?: Point
  edit?: Edit
  private activeCell?: [number, number]
  rangeEnd?: [number, number]
  get cell() {
    return this.activeCell
  }
  set cell(value: [number, number] | undefined) {
    this.activeCell = value
    this.rangeEnd = undefined
  }
  get range() {
    if (!this.cell) return
    const [r, c] = this.cell,
      [row, col] = this.rangeEnd || this.cell
    return {
      firstRow: Math.min(r, row),
      lastRow: Math.max(r, row),
      firstCol: Math.min(c, col),
      lastCol: Math.max(c, col),
    }
  }
  clearCells() {
    const range = this.range
    if (!this.current?.cells || !range) return
    const cells = this.current.cells.map((row) => row.slice())
    for (let r = range.firstRow; r <= range.lastRow; r++) cells[r].fill('', range.firstCol, range.lastCol + 1)
    const cellImages = { ...this.current.cellImages }
    const cellHtml = { ...this.current.cellHtml }
    for (let r = range.firstRow; r <= range.lastRow; r++)
      for (let c = range.firstCol; c <= range.lastCol; c++) {
        delete cellImages[r + ',' + c]
        delete cellHtml[r + ',' + c]
      }
    this.patch({ cells, cellImages, cellHtml })
  }
  pasteAt?: Point
  spellcheck = true
  renaming = false
  side = false
  map = false
  private manualLight = false
  private systemLight?: MediaQueryList
  watchTheme() {
    try {
      const saved = localStorage.getItem('board.theme')
      if (saved === 'light' || saved === 'dark') {
        this.manualLight = saved === 'light'
        return
      }
    } catch {
      // Fall back to the system preference when storage is unavailable.
    }
    this.systemLight = matchMedia('(prefers-color-scheme: light)')
    this.systemLight.addEventListener('change', this.render)
  }
  get light() {
    return this.systemLight?.matches ?? this.manualLight
  }
  set light(value: boolean) {
    this.systemLight?.removeEventListener('change', this.render)
    this.systemLight = undefined
    this.manualLight = value
    try {
      localStorage.setItem('board.theme', value ? 'light' : 'dark')
    } catch {
      // Keep the manual choice for this page when storage is full.
    }
  }
  showGrid = true
  snapGrid = true
  snapObjects = true
  showQuick = true
  presentation = -1
  slides: string[] = []
  oldView?: View
  activeIcon = 'lucide:heart'
  noteColor = notes[6]
  cardColor = cardColors[0]
  penColor = '#71aeff'
  thick = false
  detect = false
  toolLock = false
  lastShape: Kind = 'rectangle'
  defaults = new Map<Kind, Style>()
  history: State[] = []
  future: State[] = []
  clipboard: Item[] = []
  copiedStyle?: Style
  revision = 0
  connected = false
  timerEnd = 0
  remaining = 300
  message = ''
  busy = false
  imports = 0
  session = ''
  private timer?: ReturnType<typeof setTimeout>
  private version = 0
  private listeners = new Set<() => void>()
  private cached?: Item[]
  private lookup = new Map<string, Item>()
  private visible: Item[] = []
  get items() {
    return this.scene.items
  }
  get index() {
    if (this.cached !== this.items) {
      this.lookup = indexItems(this.items)
      this.visible = visibleItems(this.items)
      this.cached = this.items
    }
    return this.lookup
  }
  get shown() {
    void this.index
    return this.visible
  }
  get selected() {
    return this.selection.map((id) => this.index.get(id)).filter((i): i is Item => !!i)
  }
  get current() {
    return this.index.get(this.selection[0])
  }
  get box() {
    return sceneBox(this.selected, this.index)
  }
  get middle() {
    return { x: this.width / 2, y: this.height / 2 }
  }
  get step() {
    return this.mode === 'wireframe' ? 4 : 12
  }
  get layers() {
    return this.items.filter((i) => isContainer(i.type))
  }
  get presentingSlides() {
    return this.orderedSlides.filter((i) => !i.skipSlide)
  }
  get orderedSlides() {
    const slides = this.slides.map((id) => this.index.get(id)).filter((i): i is Item => !!i && isContainer(i.type))
    return slides.concat(this.layers.filter((i) => !slides.includes(i)))
  }
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  snapshot = () => this.version
  render = () => {
    this.version++
    for (const fn of this.listeners) fn()
  }
  toast(message: string) {
    this.message = message
    clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.message = ''
      this.render()
    }, 2200)
    this.render()
  }
  screen(p: Point) {
    return { x: this.view.x + p.x * this.view.z, y: this.view.y + p.y * this.view.z }
  }
  world(p: Point) {
    return { x: (p.x - this.view.x) / this.view.z, y: (p.y - this.view.y) / this.view.z }
  }
  snap(p: Point, off = false) {
    return this.snapGrid && !off ? { x: grid(p.x, this.step), y: grid(p.y, this.step) } : p
  }
  zoom(scale: number, at = this.middle) {
    const p = this.world(at),
      z = clamp(scale, 0.05, 8)
    this.view = { x: at.x - p.x * z, y: at.y - p.y * z, z }
    this.render()
  }
  fit(items = this.shown, padding = 96, limit = 2) {
    if (!items.length) {
      this.view = { x: 0, y: 0, z: 1 }
      this.render()
      return
    }
    this.focus(sceneBox(items, this.index), padding, limit)
  }
  focus(b: Box, padding = 96, limit = 2) {
    const z = clamp(
      Math.min((this.width - padding * 2) / Math.max(b.w, 1), (this.height - padding * 2) / Math.max(b.h, 1)),
      0.05,
      limit,
    )
    this.view = { x: this.middle.x - center(b).x * z, y: this.middle.y - center(b).y * z, z }
    this.render()
  }
  reveal(i: Item) {
    this.revealBox(itemBox(i, this.index), { left: 68, top: 84, right: 16, bottom: 44 })
  }
  private revealBox(b: Box, inset = { left: 0, top: 0, right: 0, bottom: 0 }) {
    const p = this.screen(b)
    if (
      p.x < inset.left ||
      p.y < inset.top ||
      p.x + b.w * this.view.z > this.width - inset.right ||
      p.y + b.h * this.view.z > this.height - inset.bottom
    ) {
      this.focus(b, 96, this.view.z)
    }
  }
  select(ids: string[]) {
    this.selection = [...new Set(ids)].filter((id) => this.index.has(id))
    this.cell = undefined
    this.edit = undefined
    this.menu = undefined
    this.render()
  }
  selectItem(i: Item, multi = false, deep = false) {
    const ids = i.group && !deep ? this.items.filter((n) => n.group === i.group).map((n) => n.id) : [i.id]
    if (!multi) this.select(ids)
    else
      this.select(
        this.selection.includes(i.id)
          ? this.selection.filter((id) => !ids.includes(id))
          : [...this.selection, ...ids],
      )
  }
  close() {
    this.palette = ''
    this.panel = ''
    this.menu = undefined
    this.edit = undefined
    this.tool = 'select'
    this.render()
  }
  toggle(panel: string) {
    const next = this.panel === panel ? '' : panel
    this.close()
    if (next === 'card') {
      const i = this.current
      if (i?.type !== 'card' || i.locked) return
      this.edit = { id: i.id, card: cardDraft(i) }
    }
    this.panel = next
    this.render()
  }
  changeMode(mode: Mode) {
    this.mode = mode
    this.showGrid = mode !== 'wireframe'
    this.close()
    this.select([])
  }
  choose(tool: Tool, palette = '') {
    this.panel = ''
    this.menu = undefined
    this.tool = tool
    this.palette = palette
    if (isShape(tool as Kind)) this.lastShape = tool as Kind
    if (tool !== 'pan') this.select([])
    this.render()
  }
  commit(items: Item[], label: string, ids = this.selection, name = this.scene.name) {
    if (items === this.items && name === this.scene.name) return
    items = syncInstances(this.index, items)
    validate(items)
    this.history.push({ scene: this.scene, selection: this.selection, label })
    if (this.history.length > 150) this.history.shift()
    this.future = []
    this.revision++
    const previous = this.selection[0]
    this.scene = { items, name }
    this.selection = ids.filter((id) => this.index.has(id))
    if (
      this.cell &&
      (previous !== this.selection[0] || this.current?.cells?.[this.cell[0]]?.[this.cell[1]] === undefined)
    )
      this.cell = undefined
    if (this.rangeEnd && this.current?.cells?.[this.rangeEnd[0]]?.[this.rangeEnd[1]] === undefined)
      this.rangeEnd = undefined
    if (this.edit && (!this.selection.includes(this.edit.id) || (this.edit.cell && !this.cell)))
      this.edit = undefined
    this.render()
  }
  travel(undo = true, count = 1) {
    const from = undo ? this.history : this.future,
      to = undo ? this.future : this.history
    while (count-- > 0 && from.length) {
      const state = from.pop()!
      to.push({ scene: this.scene, selection: this.selection, label: state.label })
      this.scene = state.scene
      this.selection = state.selection
      this.revision++
    }
    this.cell = undefined
    this.close()
  }
  patch(patch: Partial<Item>, ids = this.selection, label = '编辑') {
    const valid = ids.filter((id) => !this.index.get(id)?.locked || 'locked' in patch)
    if (!valid.length) return
    if (patch.fill && this.current?.type === 'note') this.noteColor = patch.fill
    if (patch.fill && this.current?.type === 'card') this.cardColor = patch.fill
    let result = patchItems(this.items, valid, patch)
    if (('w' in patch || 'h' in patch || 'collapsed' in patch || 'flip' in patch) && valid.length === 1) {
      const i = result.find((n) => n.id === valid[0])!
      if (i.type === 'mind') {
        if ('flip' in patch) result = patchItems(result, [...expand(result, [i.id], false)], { flip: patch.flip })
        result = layoutMind(result, i)
      }
      if (i.type === 'card' && i.parent) result = stackCards(result, i.parent)
      if (i.type === 'stack') result = stackCards(result, i.id)
    }
    this.commit(result, label)
  }
  make(kind: Kind, point: Point, params: Partial<Item> = {}) {
    const item = create(kind, point, params.cells ? { cells: params.cells } : {})
    if (kind === 'note') item.fill = this.noteColor
    if (kind === 'card') item.fill = this.cardColor
    if (kind === 'icon') item.icon = this.activeIcon
    if (kind === 'mind' && params.parent)
      Object.assign(item, { fontSize: 20, fill: 'transparent', h: 42, stroke: '#ae78ff' })
    if (this.mode === 'wireframe' && isShape(kind))
      Object.assign(item, { fill: '#202a36', stroke: '#8494a5', weight: 1.5 })
    return { ...item, ...this.defaults.get(kind), ...params }
  }
  add(item: Item, edit = true) {
    let next = isContainer(item.type) || item.type === 'stack' ? [item, ...this.items] : [...this.items, item]
    if (item.type === 'card') next = dropCard(next, item.id)
    this.commit(next, '添加' + title(item.type), [item.id])
    this.cell = undefined
    if (!this.toolLock && this.palette !== 'draw') this.close()
    if (edit && !this.toolLock) this.startEdit(item)
  }
  startEdit(item: Item, opts: Partial<Edit> = {}) {
    if (
      item.locked ||
      [
        'stroke',
        'image',
        'icon',
        'line',
        'bracket',
        'cross',
        'video',
        'placeholder',
        'overlay',
        'slider',
        'progress',
        'switch',
        'stars',
        'avatar',
        'player',
        'map',
        'block',
      ].includes(item.type)
    )
      return
    this.selection = [item.id]
    this.cell = item.type === 'table' ? opts.cell || this.cell || [0, 0] : undefined
    this.edit = { id: item.id, cell: item.type === 'table' ? this.cell : undefined, ...opts }
    this.render()
  }
  quick(i: Item, side: Side, reverse = false) {
    if (i.type === 'mind') {
      this.branch(i, 'child', side === 'left')
      return
    }
    const added = quickAdd(i, side, reverse)
    this.commit([...this.items, ...added], '快速添加', [added[0].id])
    this.reveal(added[0])
    this.startEdit(added[0])
  }
  branch(i: Item, how: 'child' | 'sibling' | 'above' | 'parent', left = false) {
    if (!i.parent && (how === 'sibling' || how === 'above')) how = 'child'
    const { items, child } = mindAdd(this.items, this.index.get(i.id)!, how, left)
    this.commit(items, '添加' + title(how), [child.id])
    const added = this.current!
    this.reveal(added)
    this.startEdit(added)
  }
  changeCard(change: Partial<CardDraft>) {
    const edit = this.edit
    if (!edit?.card) return
    const original = cardDraft(this.index.get(edit.id)!)
    const draft = { ...edit.card, ...change }
    edit.card = draft
    edit.dirty = draft.text !== original.text || draft.details !== original.details || draft.tags !== original.tags
    this.render()
  }
  finishCard() {
    const edit = this.edit
    if (!edit?.card) return
    if (edit.dirty) {
      const i = this.index.get(edit.id)!
      const original = cardDraft(i)
      const { text, details, tags } = edit.card
      const patch: Partial<Item> = {}
      if (text !== original.text) patch.text = text
      if (details !== original.details) patch.details = details
      if (tags !== original.tags) patch.tags = tags.split(/[,，]/).map((tag) => tag.trim()).filter(Boolean)
      this.patch({ ...patch, h: cardHeight({ ...i, ...patch }) }, [i.id], '编辑卡片')
    }
    this.close()
  }
  addCard(stack: Item) {
    const card = this.make('card', { x: stack.x + 12, y: stack.y + 48 }, { parent: stack.id })
    this.commit(stackCards([...this.items, card], stack.id), '添加卡片', [card.id])
    const added = this.current!
    this.reveal(added)
    this.startEdit(added)
  }
  delete() {
    const ids = this.selected.filter((i) => !i.locked).map((i) => i.id)
    if (!ids.length) return
    let result = removeItems(this.items, ids)
    for (const parent of new Set(this.selected.map((i) => i.parent).filter(Boolean))) {
      const n = result.find((i) => i.id === parent)
      if (n) result = n.type === 'stack' ? stackCards(result, n.id) : layoutMind(result, n)
    }
    this.commit(result, 'Delete', [])
    this.close()
  }
  copy() {
    this.clipboard = copies(this.items, this.selection, { x: 0, y: 0 })
    this.copiedStyle = undefined
  }
  paste(at?: Point) {
    if (this.copiedStyle) {
      this.patch(this.copiedStyle)
      return
    }
    if (!this.clipboard.length) return
    const b = sceneBox(this.clipboard)
    const delta = at ? { x: at.x - b.x, y: at.y - b.y } : { x: 24, y: 24 }
    const result = copies(
      this.clipboard,
      this.clipboard.map((i) => i.id),
      delta,
    )
    this.commit(
      [...this.items, ...result],
      'Paste',
      result.map((i) => i.id),
    )
    this.clipboard = result
  }
  duplicate() {
    const result = copies(this.items, this.selection, { x: 24, y: 24 })
    this.commit(
      [...this.items, ...result],
      'Duplicate',
      result.map((i) => i.id),
    )
  }
  arrange(action: string) {
    if (action === 'auto') {
      const previous = this.items
      this.commit(autoLayout(previous, this.selection), 'Auto layout')
      if (this.items !== previous && this.selection.length) this.revealBox(this.box)
    } else this.commit(arrange(this.items, this.selection, action), action)
    this.menu = undefined
    this.render()
  }
  group(ungroup = false) {
    this.patch({ group: ungroup ? undefined : uid() }, this.selection, ungroup ? 'Ungroup' : 'Group')
  }
  component(detach = false) {
    if (!detach && this.selected.some((n) => n.symbol || n.type === 'sequence')) {
      this.toast('请选择组件或时序图以外的对象')
      return
    }
    const componentName = detach
      ? undefined
      : '组件 ' + (new Set(this.items.filter((i) => i.symbol && !i.instance).map((i) => i.symbol)).size + 1)
    this.patch({
      symbol: detach ? undefined : uid(),
      componentName,
      instance: undefined,
      overrides: undefined,
      group: detach ? undefined : uid(),
    })
  }
  resetInstances() {
    const ids = new Set(this.selection)
    this.commit(
      this.items.map((i) => (i.instance && ids.has(i.id) ? { ...i, overrides: undefined } : i)),
      'Reset overrides',
    )
  }
  rotate(item: Item) {
    const { x, y } = center(item)
    this.patch(
      { x: x - item.h / 2, y: y - item.w / 2, w: item.h, h: item.w, rotation: ((item.rotation || 0) + 90) % 360 },
      [item.id],
      '旋转',
    )
  }
  saveStyle() {
    if (this.current) this.defaults.set(this.current.type, styleOf(this.current))
    this.toast('已更新默认样式')
  }
  expanded() {
    return expand(
      this.items,
      this.selected.filter((i) => !i.locked).map((i) => i.id),
    )
  }
  wrapSection() {
    if (!this.selection.length) return
    const area = this.box
    this.add(
      this.make(
        'section',
        { x: area.x - 36, y: area.y - 36 },
        { w: area.w + 72, h: area.h + 72, text: '分区' + (this.layers.length + 1) },
      ),
      false,
    )
  }
  present(index = 0) {
    if (index < 0) {
      this.presentation = -1
      if (this.oldView) this.view = this.oldView
      this.oldView = undefined
      this.render()
      return
    }
    if (!this.oldView) this.oldView = this.view
    this.select([])
    this.close()
    const slides = this.presentingSlides
    this.presentation = clamp(index, 0, Math.max(0, slides.length - 1))
    this.fit(slides.length ? [slides[this.presentation]] : this.shown, 40, 3)
  }
}
export const board = new Board()
export const hasTitle = (item: Item) => item.type === 'section' || isFrame(item.type)
