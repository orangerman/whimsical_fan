import { useEffect, useState, type ReactNode } from 'react'
import { Icon, addCollection, type IconifyJSON } from '@iconify/react/offline'
import {
  PanelLeft,
  PanelsTopLeft,
  Workflow,
  Columns3,
  MousePointer2,
  Hand,
  Shapes,
  StickyNote,
  GitFork,
  CornerUpRight,
  Type,
  Heart,
  Link2,
  Pencil,
  PanelTopDashed,
  SquarePlus,
  Square,
  X,
  RectangleHorizontal,
  Circle,
  Diamond,
  Triangle,
  Hexagon,
  Cylinder,
  Code2,
  MessageSquareText,
  Minus,
  Braces,
  Cloud,
  Star,
  Table2,
  Image,
  UserCircle,
  SquareCheck,
  CircleDot,
  TextCursorInput,
  TextAlignStart,
  List,
  SlidersHorizontal,
  ToggleRight,
  Map as MapIcon,
  Tag,
  MonitorPlay,
  Smartphone,
  Tablet,
  Watch,
  AppWindow,
  CreditCard,
  GalleryVerticalEnd,
  Timer,
  Paperclip,
  PlaySquare,
  Undo2,
  Redo2,
  History,
  Plus,
  PictureInPicture,
  Zap,
  Search,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  ChevronUp,
  Check,
  Ellipsis,
  Component,
  Sparkles,
  Monitor,
  Settings2,
  Group,
  Ungroup,
  LockKeyhole,
  LockKeyholeOpen,
  Copy,
  Clipboard,
  Trash2,
  Scissors,
  Bold,
  Italic,
  Underline,
  Strikethrough,
  AlignCenter,
  AlignRight,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyStart,
  AlignVerticalJustifyEnd,
  ListOrdered,
  ListChecks,
  PaintBucket,
  PanelTop,
  Grid3X3,
  Maximize,
  Focus,
  Magnet,
  Moon,
  Sun,
  SquareDashed,
  SquareRoundCorner,
  RotateCw,
  ArrowRight,
  ArrowRightLeft,
  Spline,
  AlignHorizontalJustifyStart,
  AlignHorizontalJustifyCenter,
  AlignHorizontalJustifyEnd,
  AlignHorizontalSpaceAround,
  AlignVerticalSpaceAround,
  WandSparkles,
  Layers,
  Target,
  AlignJustify,
  BringToFront,
  SendToBack,
  SquareStack,
  CopyPlus,
  ClipboardCopy,
  ClipboardPaste,
  FlipHorizontal,
  Palette,
  ChevronsUp,
  Hash,
  FileText,
  Eraser,
  Highlighter,
  Lasso,
  Pin,
  Rows3,
  LayoutTemplate,
  Trash,
  Scan,
  Pause,
  Maximize2,
  Link,
  SeparatorVertical,
  Eye,
  EyeOff,
  Folder,
  FolderOpen,
  Server,
  Command,
  type LucideIcon,
} from 'lucide-react'

const glyphs: Record<string, LucideIcon> = {
  panel: PanelTop,
  columns: Columns3,
  sidebar: PanelLeft,
  local: Folder,
  folder: FolderOpen,
  board: PanelsTopLeft,
  diagram: Workflow,
  wireframe: PanelsTopLeft,
  cardMode: Columns3,
  select: MousePointer2,
  pan: Hand,
  shapes: Shapes,
  note: StickyNote,
  mind: GitFork,
  connector: CornerUpRight,
  text: Type,
  icon: Heart,
  link: Link2,
  draw: Pencil,
  stroke: Pencil,
  section: PanelTopDashed,
  more: SquarePlus,
  close: X,
  rectangle: RectangleHorizontal,
  pill: RectangleHorizontal,
  circle: Circle,
  diamond: Diamond,
  triangle: Triangle,
  hexagon: Hexagon,
  cylinder: Cylinder,
  sequence: PanelTop,
  code: Code2,
  annotation: MessageSquareText,
  line: Minus,
  cross: X,
  bracket: Braces,
  cloud: Cloud,
  star: Star,
  table: Table2,
  button: RectangleHorizontal,
  wireLink: Link,
  input: TextCursorInput,
  avatar: UserCircle,
  checkbox: SquareCheck,
  radio: CircleDot,
  dropdown: ChevronDown,
  tabs: Columns3,
  mobileTabs: PanelsTopLeft,
  verticalTabs: Rows3,
  textarea: TextAlignStart,
  lorem: Type,
  block: AlignJustify,
  slider: SlidersHorizontal,
  progress: Minus,
  overlay: SquareStack,
  switch: ToggleRight,
  tooltip: MessageSquareText,
  stars: Star,
  player: MonitorPlay,
  map: MapIcon,
  tag: Tag,
  placeholder: Image,
  plain: Square,
  window: AppWindow,
  iphone: Smartphone,
  android: Smartphone,
  tablet: Tablet,
  watch: Watch,
  duo: Smartphone,
  components: Component,
  frames: PanelsTopLeft,
  card: CreditCard,
  stack: GalleryVerticalEnd,
  file: Paperclip,
  image: Image,
  video: PlaySquare,
  timer: Timer,
  undo: Undo2,
  redo: Redo2,
  history: History,
  minus: Minus,
  plus: Plus,
  minimap: PictureInPicture,
  commands: Zap,
  search: Search,
  down: ChevronDown,
  right: ChevronRight,
  left: ChevronLeft,
  up: ChevronUp,
  check: Check,
  options: Ellipsis,
  agent: Sparkles,
  present: PlaySquare,
  screen: Monitor,
  settings: Settings2,
  group: Group,
  ungroup: Ungroup,
  lock: LockKeyhole,
  unlock: LockKeyholeOpen,
  copy: Copy,
  paste: Clipboard,
  delete: Trash2,
  cut: Scissors,
  bold: Bold,
  italic: Italic,
  underline: Underline,
  strike: Strikethrough,
  alignLeft: TextAlignStart,
  alignCenter: AlignCenter,
  alignRight: AlignRight,
  top: AlignVerticalJustifyStart,
  middle: AlignVerticalJustifyCenter,
  bottom: AlignVerticalJustifyEnd,
  list: List,
  ordered: ListOrdered,
  checklist: ListChecks,
  fill: PaintBucket,
  grid: Grid3X3,
  fit: Maximize,
  focus: Focus,
  magnet: Magnet,
  moon: Moon,
  sun: Sun,
  dashed: SquareDashed,
  radius: SquareRoundCorner,
  rotate: RotateCw,
  straight: ArrowRight,
  reverse: ArrowRightLeft,
  curve: Spline,
  elbow: CornerUpRight,
  horizontalLeft: AlignHorizontalJustifyStart,
  horizontalCenter: AlignHorizontalJustifyCenter,
  horizontalRight: AlignHorizontalJustifyEnd,
  distributeX: AlignHorizontalSpaceAround,
  distributeY: AlignVerticalSpaceAround,
  auto: WandSparkles,
  layers: Layers,
  center: Target,
  front: BringToFront,
  back: SendToBack,
  duplicate: CopyPlus,
  copyStyle: ClipboardCopy,
  pasteStyle: ClipboardPaste,
  flip: FlipHorizontal,
  palette: Palette,
  raise: ChevronsUp,
  hash: Hash,
  document: FileText,
  eraser: Eraser,
  highlighter: Highlighter,
  lasso: Lasso,
  pin: Pin,
  layout: LayoutTemplate,
  trash: Trash,
  zoom: Scan,
  pause: Pause,
  expand: Maximize2,
  separator: SeparatorVertical,
  show: Eye,
  hide: EyeOff,
  server: Server,
  command: Command,
  square: Square,
}
export function Glyph({ name, size = 18 }: { name: string; size?: number }) {
  if (name === 'note')
    return (
      <svg width={size} height={size} viewBox="0 0 24 24">
        <path
          d="M3.5 5.5Q3.5 3.5 5.5 3.5H18.5Q20.5 3.5 20.5 5.5V12.5L12.5 20.5H5.5Q3.5 20.5 3.5 18.5ZM12.5 20.5V14Q12.5 12.5 14 12.5H20.5"
          stroke="currentColor"
          fill="none"
          strokeWidth="1.8"
        />
      </svg>
    )
  if (name === 'pill')
    return (
      <svg width={size} height={size} viewBox="0 0 24 24">
        <rect x="2" y="5" width="20" height="14" rx="7" stroke="currentColor" fill="none" strokeWidth="1.8" />
      </svg>
    )
  if (name === 'components')
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
        <path
          d="M0 3Q0 1 2 1H10Q12 1 12 3V8H9L6 11 4 8H0ZM0 18a3 3 0 0 1 3-3H9a3 3 0 0 1 0 6H3a3 3 0 0 1-3-3ZM15 7h9v10h-9ZM17 12l2 2 3-5-3 3z"
          fillRule="evenodd"
        />
      </svg>
    )
  if (name === 'help') return <span style={{ fontSize: 15 }}>?</span>
  if (
    [
      'parallelogram',
      'parallelogramLeft',
      'trapezoid',
      'sequence',
      'icon',
      'section',
      'mind',
      'diagram',
      'shapes',
      'cardMode',
      'board',
      'cross',
      'table',
      'connector',
      'draw',
      'link',
      'stack',
      'card',
      'frames',
      'wireframe',
    ].includes(name)
  ) {
    const paths: Record<string, string> = {
      parallelogram: 'M7 5H21L17 19H3Z',
      parallelogramLeft: 'M3 5H17L21 19H7Z',
      trapezoid: 'M7 5H17L21 19H3Z',
      sequence: 'M3 3H21V14H3ZM12 14V22',
      section: 'M3 9H21V20H3ZM3 6 Q5 2 7 4T11 4T15 4',
      mind: 'M2 10H8V15H2ZM8 12H12Q14 12 15 9T21 5M12 12H21M12 12Q14 12 15 16T21 20',
      diagram: 'M2 9H8V15H2ZM16 4H22V10H16ZM16 14H22V20H16ZM8 12H12V7H16M12 12V17H16',
      icon: 'M10 3Q7 0 5 4Q1 1 1 6Q1 8 6 11Q12 7 10 3ZM21 4L15 6V11a2 2 0 1 0 1 2V8L21 6V10a2 2 0 1 0 1 2V4ZM10 15Q8 13 6 16Q5 19 10 22Q16 18 14 15Q13 13 10 15Z',
      shapes: 'M9 3H22V12H9ZM8 9a5.5 5.5 0 1 0 4 4M17 12L22 20H12Z',
      cardMode: 'M3 4H10V10H3ZM3 13H10V20H3ZM14 4H21V14H14ZM3 7H10M14 7H21',
      board: 'M3 6Q3 3 6 3H18Q21 3 21 6V16Q21 19 18 19H6Q3 19 3 16ZM8 7H9M13 7H14M8 11H9M10 22H14',
      cross: 'M3 6L21 18M3 18L21 6',
      table: 'M6 3H18Q21 3 21 6V18Q21 21 18 21H6Q3 21 3 18V6Q3 3 6 3ZM10 3V21M10 12H21',
      connector: 'M4 19V9Q4 8 5 8H20M14.5 2.5 20 8 14.5 13.5',
      draw: 'M3 21 4 16 16 4Q18 2 20 4T20 8L8 20 3 21ZM14 6L18 10',
      link: 'M9 7H7A5 5 0 0 0 7 17H9M15 7H17A5 5 0 0 1 17 17H15M8 12H16',
      stack: 'M4 5Q4 3 6 3H18Q20 3 20 5V19Q20 21 18 21H6Q4 21 4 19ZM7 6H10V9H7Z',
      card: 'M3 8Q3 6 5 6H19Q21 6 21 8V16Q21 18 19 18H5Q3 18 3 16ZM6 10H11M16 10H17',
      frames: 'M15 18H2V4H18V9M2 7H18M16 10H22V21H16Z',
      wireframe: 'M3 5Q3 3 5 3H19Q21 3 21 5V19Q21 21 19 21H5Q3 21 3 19ZM3 11H21M10 11V21M6 7H7',
    }
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={paths[name]} />
      </svg>
    )
  }
  const Draw = glyphs[name] || Square
  return <Draw size={size} strokeWidth={1.85} />
}

type ButtonProps = {
  label: string
  icon?: string
  size?: number
  active?: boolean
  disabled?: boolean
  onClick: () => void
  children?: ReactNode
  shortcut?: string
  className?: string
}
export function Btn({
  label,
  icon,
  size,
  active,
  disabled,
  onClick,
  children,
  shortcut,
  className = '',
}: ButtonProps) {
  return (
    <button
      type="button"
      data-tip={label + (shortcut ? '   ' + shortcut : '')}
      aria-label={label}
      aria-pressed={active}
      className={className + (active ? ' active' : '')}
      disabled={disabled}
      onClick={onClick}
      onMouseDown={(e) => e.preventDefault()}
    >
      {icon && <Glyph name={icon} size={size} />}
      {children}
    </button>
  )
}

let library: Promise<Map<string, number>> | undefined
const chunks = new Map<number, Promise<void>>()
function names() {
  library ??= fetch('/icons/index')
    .then(async (response) => new Map<string, number>(await response.json()))
    .catch((err) => {
      library = undefined
      throw err
    })
  return library
}
export async function loadIcon(name: string) {
  const part = (await names()).get(name)
  if (part === undefined) return false
  if (!chunks.has(part)) {
    chunks.set(
      part,
      fetch('/icons/' + part)
        .then(async (response) => addCollection((await response.json()) as IconifyJSON))
        .catch((error) => {
          chunks.delete(part)
          throw error
        }),
    )
  }
  await chunks.get(part)
  return true
}
export function OfflineIcon({ name, size }: { name: string; size: number | string }) {
  const [ready, set] = useState<string>()
  useEffect(() => {
    let active = true
    void loadIcon(name)
      .then((ok) => {
        if (active) set(ok ? name : '')
      })
      .catch(() => {
        if (active) set('')
      })
    return () => {
      active = false
    }
  }, [name])
  if (ready === '') return <Glyph name="help" />
  return ready === name ? <Icon icon={name} width={size} height={size} /> : null
}
export function IconList({ pick }: { pick: (name: string) => void }) {
  const [query, setQuery] = useState(''),
    [all, setAll] = useState<string[]>([]),
    [set, change] = useState(''),
    [limit, more] = useState(90)
  const [failed, fail] = useState(false)
  useEffect(() => {
    void names()
      .then((map) => setAll([...map.keys()]))
      .catch(() => fail(true))
  }, [])
  const groups = [
    'Accessibility',
    'Animals/Nature',
    'Arrows',
    'Beauty',
    'Business/Finance',
    'Clothes/Accessories',
    'Cloud/AWS',
    'Cloud/Azure',
    'Cloud/Cloudflare',
    'Cloud/Google',
    'Cloud/Kubernetes',
    'Design/Development',
    'Emoticons',
    'Energy/Environment',
    'Entertainment',
    'Family/Kids',
    'Farming/Gardening',
    'Files/Folders',
    'Flags',
    'Food',
    'Gaming',
    'Healthcare/Medical',
    'Holidays',
    'Home/Buildings',
    'Maps/Location',
    'Music',
    'Science',
    'Social',
    'Technology',
    'Travel',
    'Weather',
  ]
  const terms = [
    'access|wheelchair|ear|eye|hand|braille',
    'cat|dog|bear|bird|rabbit|fish|paw|flower|tree|leaf',
    'arrow|chevron',
    'brush|face|lipstick|mirror|hair',
    'bank|coin|cash|currency|money|chart|briefcase|wallet|dollar',
    'shirt|dress|shoe|hat|glasses|watch',
    'aws|amazon',
    'azure',
    'cloudflare',
    'google|gcp',
    'kubernetes|kube',
    'design|code|pen|git|terminal|figma|app-|file-code|monitor',
    'face|emoji|smile|sad|heart',
    'earth|solar|energy|light|wind|electric|power|battery',
    'movie|play|tv|ticket|music',
    'baby|kid|family|child',
    'farm|garden|flower|plant|seed',
    'file|folder|docu',
    'flag',
    'food|pizza|apple|fruit|cake|drink|coffee|tea-|beer',
    'game|dice|chess|puzzle',
    'medical|doctor|pill|health|hospital|heart',
    'christmas|gift|party|holiday|snow',
    'home|building|office|house|door',
    'map|pin|navigation|location',
    'music|piano|guitar|headphone',
    'microscope|flask|science|atom',
    'twitter|facebook|chat|social|message|instagram',
    'computer|phone|server|cloud|chip|data|network',
    'plane|car-|travel|bus|train|taxi',
    'weather|sun|rain|cloud|snow',
  ]
  const group = groups.indexOf(query)
  const matches = group === -1 ? null : new RegExp(terms[group])
  const filtered = all.filter(
    (n) =>
      (!set || n.startsWith(set + ':')) &&
      (matches ? matches.test(n) : n.includes(query.toLowerCase().replaceAll(' ', '-'))),
  )
  return (
    <>
      <div className="find">
        <input
          autoFocus
          placeholder="Search icons"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            more(90)
          }}
        />
        {['', 'mdi', 'lucide'].map((s, i) => (
          <Btn key={s} label={['All icons', 'Filled', 'Outline'][i]} active={s === set} onClick={() => change(s)}>
            {i === 0 ? '🌈' : i === 1 ? '■' : '□'}
          </Btn>
        ))}
      </div>
      <div
        className="scroller"
        key={query}
        onScroll={(e) => {
          const el = e.currentTarget
          if (el.scrollTop + el.clientHeight > el.scrollHeight - 120) more(limit + 80)
        }}
      >
        {!query && !set ? (
          groups.map((g) => (
            <button className="row" key={g} onClick={() => setQuery(g)}>
              {g}
            </button>
          ))
        ) : (
          <>
            <button
              className="row"
              onClick={() => {
                setQuery('')
                change('')
              }}
            >
              <Glyph name="left" />
              Categories
            </button>
            <div className="symbol-grid">
              {filtered.slice(0, limit).map((n) => (
                <Btn key={n} label={n} onClick={() => pick(n)}>
                  <OfflineIcon name={n} size={24} />
                </Btn>
              ))}
            </div>
            {!filtered.length && (
              <p>{failed ? 'Icon library unavailable' : all.length ? 'No icons found' : 'Loading icons…'}</p>
            )}
          </>
        )}
      </div>
    </>
  )
}
