import { createElement, useEffect, useRef, useState, type ReactNode, type SelectHTMLAttributes } from 'react'
import {
  Archive,
  ArchiveRestore,
  ArrowUpDown,
  Bug as BugIcon,
  Check,
  ChevronDown,
  Columns3,
  Eye,
  EyeOff,
  GitBranch,
  ListFilter,
  PanelLeft,
  Paperclip,
  Plus,
  Search,
  SlidersHorizontal,
  Square,
  SquareCheck,
  X,
} from 'lucide-react'
import { remote } from './remote.ts'
import type { Status, Summary } from './bugs.ts'
import type { BugBoardView, BugFields, BugSort } from './workspace.ts'

export const labels = {
  pending: '待核查',
  working: '处理中',
  blocked: '待补充',
  done: '已完成',
  archived: '已归档',
}
const priorities = ['P0', 'P1', 'P2', 'P3']
const fieldLabels = {
  preview: '截图预览',
  branch: '修复分支',
  reporter: '提交人',
  time: '提交时间',
  tint: '列背景色',
}
const sortLabels = { newest: '最新提交', oldest: '最早提交', priority: '优先级从高到低' }
const tabs = [
  { key: 'board', name: '看板', icon: Columns3 },
  { key: 'list', name: '收件箱', icon: PanelLeft },
  { key: 'archived', name: '已归档', icon: Archive },
] as const

export function BugStatus({ status }: { status: Status }) {
  return (
    <span className={'bug-status ' + status}>
      <i />
      {labels[status]}
    </span>
  )
}

export function Priority({ value }: { value: string }) {
  return (
    <span className={'bug-priority ' + value}>
      <span className="bug-signal" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      {value}
    </span>
  )
}

export function PrioritySelect(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...props} name="priority" aria-label="优先级" className="priority-select">
      <button type="button">
        {createElement('selectedcontent')}
        <ChevronDown />
      </button>
      {priorities.map((p) => (
        <option key={p} value={p}>
          <Priority value={p} />
        </option>
      ))}
    </select>
  )
}

export function Person({ name, compact }: { name: string; compact?: boolean }) {
  const color = name.codePointAt(0)! % 5
  return (
    <span className="bug-person" title={name}>
      <i className={'bug-avatar avatar-' + color}>{Array.from(name)[0]}</i>
      {!compact && name}
    </span>
  )
}

// Authenticated image requests stay out of the board's polling and search responses.
function CardImage({ path }: { path: string[] }) {
  const slot = useRef<HTMLSpanElement>(null)
  const [src, setSrc] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    let url = ''
    async function load() {
      try {
        const response = await remote.request([...path, 'preview'], { signal: controller.signal })
        if (response.status === 204) return
        const blob = await response.blob()
        if (controller.signal.aborted) return
        url = URL.createObjectURL(blob)
        setSrc(url)
      } catch {
        // The attachment link in the detail view still works without a preview.
      }
    }
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return
      observer.disconnect()
      void load()
    })
    observer.observe(slot.current!)
    return () => {
      observer.disconnect()
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [])
  return (
    <span className="bug-cover" ref={slot}>
      {src && <img src={src} alt="" onError={() => setSrc('')} />}
    </span>
  )
}

export function Card({
  bug,
  fields,
  path,
  board,
  selected,
  open,
  selecting,
  busy,
  archive,
}: {
  bug: Summary
  fields: BugFields
  path: string[]
  board: boolean
  selected: boolean
  open: () => void
  selecting: boolean
  busy: boolean
  archive: () => void
}) {
  const date = new Date(bug.created)
  const today = date.toDateString() === new Date().toDateString()
  const time = date.toTimeString().slice(0, 5)
  const day = date.getMonth() + 1 + '/' + date.getDate()
  const archived = bug.status === 'archived'
  const action = archived ? '取消归档' : '归档'
  const branch = fields.branch && bug.branch
  return (
    <div className="bug-entry">
      <button
        className="bug-card"
        data-bug-id={bug.id}
        aria-pressed={selected}
        onClick={open}
        title={[bug.title, bug.reporter, branch].filter(Boolean).join(' · ')}
      >
        {board && fields.preview && bug.attachmentCount > 0 && (
          <CardImage key={bug.version} path={[...path, String(bug.id)]} />
        )}
        <span className="bug-card-content">
          {!selecting ? <strong>{bug.title}</strong> : (
            <span className="bug-line bug-check">
              {selected ? <SquareCheck /> : <Square />}
              <strong>{bug.title}</strong>
            </span>
          )}
          {branch && (
            <span className="bug-branch">
              <GitBranch aria-label="修复分支" />
              <span>{branch}</span>
            </span>
          )}
          <span className="bug-meta">
            <Priority value={bug.priority} />
            <span>#{bug.id}</span>
            {bug.attachmentCount > 0 && (
              <span className="bug-count">
                <Paperclip />
                {bug.attachmentCount}
              </span>
            )}
            <span className="spacer" />
            {fields.time && <time>{today ? time : board ? day : day + ' ' + time}</time>}
            {fields.reporter && <Person name={bug.reporter} compact />}
          </span>
        </span>
      </button>
      {!selecting && (archived || bug.status === 'done') && (
        <button
          className="bug-archive"
          title={action}
          aria-label={action + '问题 #' + bug.id}
          disabled={busy}
          onClick={archive}
        >
          {archived ? <ArchiveRestore /> : <Archive />}
        </button>
      )}
    </div>
  )
}

export function Popover({
  name,
  trigger,
  children,
  active,
  className = '',
}: {
  name: string
  trigger: ReactNode
  children: ReactNode
  active?: boolean
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    function outside(event: Event) {
      if (!ref.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
    }
  }, [open])
  return (
    <div
      className={'bug-pop ' + className}
      ref={ref}
      onKeyDown={(event) => {
        if (open && event.key === 'Escape') {
          event.stopPropagation()
          setOpen(false)
          ref.current?.querySelector('button')?.focus()
        }
      }}
    >
      <button
        title={name}
        aria-label={name}
        aria-expanded={open}
        className={active ? 'applied' : ''}
        onClick={() => setOpen(!open)}
      >
        {trigger}
      </button>
      {open && (
        <div
          className="bug-menu"
          onClick={e => {
            if ((e.target as HTMLElement).closest('[data-close-menu]')) setOpen(false)
          }}
        >
          {children}
        </div>
      )}
    </div>
  )
}

type ToolsProps = Pick<BugBoardView, 'view' | 'priority' | 'query' | 'reporter' | 'sort' | 'fields'> & {
  switchView: (view: BugBoardView['view']) => void
  filter: (priority: string, reporter: string, query: string) => void
  setSort: (key: BugSort) => void
  setFields: (fields: BugFields) => void
  reporters: string[]
  count: number
  searching: boolean
  create: () => void
  busy: boolean
  resetColumns: () => void
}

export function BugTools({
  view,
  switchView,
  priority,
  query,
  reporter,
  filter,
  reporters,
  sort,
  setSort,
  fields,
  setFields,
  count,
  searching,
  create,
  busy,
  resetColumns,
}: ToolsProps) {
  const [searchOpen, setSearchOpen] = useState(false)
  const filtered = !!(priority || reporter || query)
  function closeSearch() {
    setSearchOpen(false)
    filter(priority, reporter, '')
  }
  return (
    <div className="bug-tools">
      <h1>
        <span className="bug-mark">
          <BugIcon />
        </span>
        问题看板
      </h1>
      <nav aria-label="问题视图">
        {tabs.map(({ key, name, icon: Icon }) => (
          <button key={key} aria-pressed={view === key} onClick={() => switchView(key)}>
            <Icon />
            {name}
          </button>
        ))}
      </nav>
      <div className="bug-actions bug-line">
        <Popover
          name="筛选"
          active={!!(priority || reporter)}
          trigger={
            <>
              <ListFilter />
              <span>筛选</span>
            </>
          }
        >
          <h4>优先级</h4>
          <div className="priority-options">
            {priorities.map((p) => (
              <button
                key={p}
                aria-pressed={priority === p}
                onClick={() => filter(priority === p ? '' : p, reporter, query)}
              >
                <Priority value={p} />
              </button>
            ))}
          </div>
          <h4>提交人</h4>
          {reporters.map((name) => (
            <button
              key={name}
              aria-pressed={reporter === name}
              onClick={() => filter(priority, reporter === name ? '' : name, query)}
            >
              <Person name={name} />
              {reporter === name && <Check />}
            </button>
          ))}
          {filtered && <button data-close-menu onClick={() => filter('', '', '')}>清除筛选</button>}
        </Popover>
        <Popover
          name="排序"
          active={sort !== 'newest'}
          trigger={
            <>
              <ArrowUpDown />
              <span>排序</span>
            </>
          }
        >
          <h4>组内排序</h4>
          {(Object.keys(sortLabels) as BugSort[]).map((key) => (
            <button key={key} data-close-menu onClick={() => setSort(key)}>
              {sortLabels[key]}
              {sort === key && <Check />}
            </button>
          ))}
        </Popover>
        <button
          title="搜索问题 (/)"
          aria-label="搜索问题"
          aria-expanded={searchOpen || !!query}
          onClick={() => {
            if (searchOpen || query) closeSearch()
            else setSearchOpen(true)
          }}
        >
          <Search />
        </button>
        <Popover name="视图设置" trigger={<SlidersHorizontal />}>
          <h4>显示属性</h4>
          {(Object.keys(fieldLabels) as (keyof BugFields)[]).map((key) => {
            if (view !== 'board' && (key === 'preview' || key === 'tint')) return null
            return (
              <button
                key={key}
                aria-pressed={fields[key]}
                onClick={() => setFields({ ...fields, [key]: !fields[key] })}
              >
                {fields[key] ? <Eye /> : <EyeOff />}
                {fieldLabels[key]}
                {fields[key] && <Check />}
              </button>
            )
          })}
          {view === 'board' && <button data-close-menu onClick={resetColumns}>恢复列布局</button>}
        </Popover>
        <button className="primary" title="新建问题 (N)" aria-label="新建问题" disabled={busy} onClick={create}>
          <Plus />
          <span>新建问题</span>
        </button>
      </div>
      {(searchOpen || filtered || sort !== 'newest') && (
        <div className="bug-conditions bug-line">
          {(searchOpen || query) && (
            <div className="bug-line">
              <Search />
              <input
                type="search"
                aria-label="搜索内容"
                autoFocus={searchOpen}
                placeholder="搜索问题、接口、提交人"
                value={query}
                onChange={(e) => filter(priority, reporter, e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
                    e.stopPropagation()
                    e.preventDefault()
                    closeSearch()
                  }
                }}
              />
              <button aria-label="关闭搜索" onClick={closeSearch}>
                <X />
              </button>
            </div>
          )}
          {priority && (
            <button onClick={() => filter('', reporter, query)}>
              优先级 · {priority}
              <X />
            </button>
          )}
          {reporter && (
            <button onClick={() => filter(priority, '', query)}>
              提交人 · {reporter}
              <X />
            </button>
          )}
          {sort !== 'newest' && (
            <button onClick={() => setSort('newest')}>
              {sortLabels[sort]}
              <X />
            </button>
          )}
          {filtered && <small>{searching ? '搜索中…' : '共 ' + count + ' 条'}</small>}
        </div>
      )}
    </div>
  )
}
