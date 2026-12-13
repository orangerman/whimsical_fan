import { board as b } from './board.ts'
import { createBoardDrafts, type BugBoardDrafts } from './bugDrafts.ts'
import type { Status, boardStatuses } from './bugs.ts'
import { modes, type Mode } from './catalog.ts'
import { validate } from './model.ts'
import { remote } from './remote.ts'
import { fitTextHeights } from './richText.ts'
import type { Scene, View } from './types.ts'

export const extension = '.board.json'
type BoardDocument = { scene: Scene; mode: Mode; slides: string[] }
type Folder = FileSystemDirectoryHandle | { name: string; remote: true }
type BoardAction =
  | { kind: 'create' | 'copy'; name: string; submit: (name: string) => Promise<void> }
  | { kind: 'embed'; name: string; url: string; submit: (name: string, url: string) => Promise<void> }
  | { kind: 'delete'; name: string; folder: string }
export type BoardRequest = BoardAction & {
  subject: '项目' | '画板' | '问题看板' | '问题' | '嵌入页面'
  finish: (value?: string) => void
}
export type BugBoardInfo = { id: number; name: string }
export type Embed = { id: string; name: string; url: string; version: number }
export type BoardStatus = (typeof boardStatuses)[number]
export type BugSort = 'newest' | 'oldest' | 'priority'
export type BugFields = { preview: boolean; branch: boolean; reporter: boolean; time: boolean; tint: boolean }
export type BugAreaScroll = { left: number; top: number; columns: Partial<Record<BoardStatus, number>> }
export type BugBoardView = {
  view: 'board' | 'list' | 'archived'
  query: string
  priority: string
  reporter: string
  sort: BugSort
  fields: BugFields
  columns: BoardStatus[]
  collapsed: Status[]
  normalFolds: Status[]
  filteredFolds?: Status[]
  limits: Partial<Record<Status, number>>
  selected?: number
  autoPick: boolean
  expanded: boolean
  beforeFilter?: Pick<BugBoardView, 'view' | 'limits' | 'selected' | 'autoPick'> & { area: BugAreaScroll }
  scroll: {
    area?: BugAreaScroll & { view: BugBoardView['view'] }
    detail?: { id: number; top: number }
  }
}
type BoardEntry = { name: string; title?: string }
type BoardFile = { handle: FileSystemFileHandle | { name: string; folder: string }; contents: string }
type Picker = { showDirectoryPicker?: (options: { mode: 'readwrite' }) => Promise<FileSystemDirectoryHandle> }

function snapshot(): BoardDocument {
  return { scene: b.scene, mode: b.mode, slides: b.slides }
}

function decode(contents: string): BoardDocument {
  const { version, scene, mode, slides } = JSON.parse(contents)
  if (
    version !== 1 || typeof scene?.name !== 'string' || !Array.isArray(scene.items) ||
    !modes.includes(mode) || !Array.isArray(slides) || !slides.every((id: unknown) => typeof id === 'string')
  )
    throw Error('不支持此画板格式')
  validate(scene.items)
  for (const item of scene.items) {
    if (
      typeof item.id !== 'string' || typeof item.text !== 'string' ||
      (item.src && !/^(data:|https?:\/\/)/i.test(item.src)) ||
      (item.cells && !item.cells.every((row: unknown) => Array.isArray(row) && row.every(v => typeof v === 'string'))) ||
      ['points', 'labels', 'activations', 'tags', 'colSizes', 'rowSizes'].some(
        key => item[key] != null && !Array.isArray(item[key])
      )
    )
      throw Error('画板中有无效对象')
  }
  return { scene, mode, slides }
}

async function write(file: BoardFile, doc: BoardDocument) {
  const contents = JSON.stringify({ version: 1, ...doc })
  if ('folder' in file.handle) {
    await remote.save(file.handle.folder, file.handle.name, contents, !file.contents)
    file.contents = contents
    return
  }
  // Lock before comparing against the last read, including across tabs.
  const options = { keepExistingData: false, mode: 'exclusive' }
  const stream = await file.handle.createWritable(options)
  try {
    const current = await file.handle.getFile()
    if ((await current.text()) !== file.contents)
      throw Error('磁盘上的文件已更改，请按 Ctrl+Shift+S 或 ⌘⇧S 另存。')
    await stream.write(contents)
    await stream.close()
    file.contents = contents
  } catch (error) {
    await stream.abort().catch(() => {})
    throw error
  }
}

const byName = new Intl.Collator(undefined, { numeric: true }).compare
const byFilename = (a: BoardEntry, b: BoardEntry) => byName(a.name, b.name)
const lastFileKey = (folder: string) => 'board.lastFile.' + folder

function storageName(name: string, subject: '项目' | '画板', server = true) {
  const project = subject === '项目'
  const label = project ? '项目名称' : '文件名'
  if (!name) throw Error(project ? '请输入项目名称' : '请输入画板文件名')
  const invalid = name.match(/[\\/:*?"<>|]/)
  if (invalid) throw Error(label + '不能包含「' + invalid[0] + '」')
  if (name === '.' || name === '..') throw Error(label + '不能是「.」或「..」')
  const filename = project ? name : name + extension
  if (server) {
    if (name.startsWith('.')) throw Error(label + '不能以「.」开头')
    if (/[\x00-\x1f]/.test(name)) throw Error(label + '不能包含控制字符')
    if (new TextEncoder().encode(filename).length > 240)
      throw Error(project ? '项目名称过长，最多 240 字节' : '文件名过长，含扩展名最多 240 字节')
  }
  return filename
}

export function boardLabel(name: string, title?: string) {
  const base = name.slice(0, -extension.length) || name
  const heading = title || base
  const renamed = heading !== base
  const label = renamed ? heading + '（' + name + '）' : base
  return { heading, renamed, label }
}

async function localTitle(handle: FileSystemFileHandle): Promise<string | undefined> {
  try {
    const file = await handle.getFile()
    const title = JSON.parse(await file.text())?.scene?.name
    if (typeof title === 'string') return title
  } catch {
    // Unreadable boards remain accessible by filename.
  }
}

async function list(folder: Folder, knownFiles: BoardEntry[] = []): Promise<BoardEntry[]> {
  if ('remote' in folder) return (await remote.request([folder.name, 'boards'])).json()
  const known = new Map(knownFiles.map(file => [file.name, file]))
  const files: BoardEntry[] = []
  for await (const entry of folder.values()) {
    if (entry.kind !== 'file' || !entry.name.toLowerCase().endsWith(extension)) continue
    const name = entry.name
    files.push(known.get(name) ?? { name, title: await localTitle(entry as FileSystemFileHandle) })
  }
  return files.sort(byFilename)
}

class FolderViews {
  collapsedLists = { files: false, bugBoards: false, embeds: false, outline: false }
  canvases = new Map<string, View>()
  bugs = new Map<number, { view?: BugBoardView; drafts: BugBoardDrafts }>()
  recentBugBoard?: number
}

class Workspace {
  folder?: Folder
  folders?: string[]
  files: BoardEntry[] = []
  bugBoards: BugBoardInfo[] = []
  bugBoard?: BugBoardInfo
  embeds: Embed[] = []
  embed?: Embed

  get outsideCanvas() {
    return !!(this.bugBoard || this.embed)
  }

  active?: BoardFile
  pending = false
  opening = ''
  request?: BoardRequest
  error = ''
  private viewsByFolder = new Map<string | FileSystemDirectoryHandle, FolderViews>()
  private views = new FolderViews()
  private draft = snapshot()
  private saved = snapshot()
  private timer?: ReturnType<typeof setTimeout>
  private writing?: Promise<void>

  get dirty() {
    return !!this.active && (
      this.saved.scene.items !== b.items || this.saved.scene.name !== b.scene.name ||
      this.saved.mode !== b.mode || this.saved.slides !== b.slides
    )
  }

  get saveLabel() {
    if (this.error) return '保存失败'
    if (!this.active) return '保存画板'
    if (b.edit?.dirty) return '未保存'
    return this.dirty || this.writing ? '正在保存…' : '已保存'
  }

  watch() {
    b.subscribe(() => {
      if (this.dirty && !this.pending && !this.timer && !this.writing && !this.error && !b.busy) {
        this.timer = setTimeout(() => {
          this.timer = undefined
          void this.save()
        }, 400)
      }
    })
    window.addEventListener('beforeunload', (event) => {
      if (b.edit?.dirty || this.dirty || this.writing) {
        event.preventDefault()
        event.returnValue = true
      }
    })
  }

  private async renameFile(file: BoardFile, title: string) {
    const { handle } = file
    if (!('folder' in handle) || handle.name === title + extension) return
    const name = storageName(title, '画板')
    await remote.request([handle.folder, handle.name], {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title }),
    })
    const previous = handle.name
    handle.name = name
    this.views.canvases.delete(name)
    const others = this.files.filter(file => file.name !== previous && file.name !== name)
    this.setFiles([...others, { name, title }].sort(byFilename))
    localStorage.setItem(lastFileKey(handle.folder), name)
  }

  syncFilename() {
    return this.run(async () => {
      await this.flush()
      if (this.active) await this.renameFile(this.active, this.saved.scene.name)
    })
  }

  private async saveActive(file: BoardFile, doc: BoardDocument) {
    await write(file, doc)
    if (this.saved.scene.name === doc.scene.name) return
    try {
      await this.renameFile(file, doc.scene.name)
    } catch (error) {
      const reason = error instanceof Error ? error.message : '请重试'
      b.toast('画板已保存，文件名未同步。' + reason)
    }
  }

  private async flush() {
    clearTimeout(this.timer)
    this.timer = undefined
    while (this.writing) await this.writing
    while (this.active && this.dirty && !b.busy) {
      const doc = snapshot()
      this.writing = this.saveActive(this.active, doc)
      try {
        await this.writing
        this.markSaved(doc, this.active)
      } catch (error) {
        this.error = error instanceof Error ? error.message : '保存失败'
        throw error
      } finally {
        this.writing = undefined
      }
    }
  }

  async save() {
    if (this.pending || b.busy || !this.active) return
    await this.flush().catch(() => b.toast('保存失败，请查看侧边栏。'))
    b.render()
  }

  private checkReady() {
    if (b.busy || b.imports || b.edit || b.renaming || b.presentation >= 0)
      throw Error('请先完成编辑或导入')
  }

  private async ask(action: BoardAction, subject: BoardRequest['subject'] = '画板') {
    const value = await new Promise<string | undefined>(finish => {
      this.request = { ...action, subject, finish }
      b.render()
    })
    this.request = undefined
    b.render()
    return value
  }

  private beginOpening(name: string) {
    this.opening = name
    b.message = ''
    b.render()
  }

  private async run(action: () => Promise<void>, errors: 'toast' | 'throw' = 'toast') {
    if (this.pending) return
    this.pending = true
    b.render()
    try {
      this.checkReady()
      await action()
    } catch (error) {
      if (errors === 'throw') throw error
      const reason = error instanceof Error ? error.message : '无法打开画板'
      if (this.opening) {
        const name = this.active ? boardLabel(this.active.handle.name, b.scene.name).label : b.scene.name
        const page = this.embed ?? this.bugBoard
        const current = page ? '仍在' + (this.embed ? '嵌入页面' : '问题看板') + '「' + page.name + '」' : '仍在编辑「' + name + '」'
        b.toast(current + '。' + reason)
      } else if (!(error instanceof DOMException && error.name === 'AbortError')) b.toast(reason)
    } finally {
      this.opening = ''
      this.pending = false
      b.render()
    }
  }

  private markSaved(doc: BoardDocument, file?: BoardFile) {
    const previous = this.active?.handle.name
    if (previous && previous !== file?.handle.name && this.files.some(item => item.name === previous))
      this.views.canvases.set(previous, b.view)
    if (file) {
      const entry = this.files.find(item => item.name === file.handle.name)
      if (entry) entry.title = doc.scene.name
      if (file !== this.active && 'folder' in file.handle)
        localStorage.setItem(lastFileKey(file.handle.folder), file.handle.name)
    }
    this.active = file
    this.saved = doc
    this.error = ''
  }

  private load(doc: BoardDocument, file?: BoardFile) {
    this.checkReady()
    if (this.dirty || this.writing) throw Error('画板内容已更改，请重试。')
    if (!this.active) this.draft = snapshot()
    this.markSaved(doc, file)
    b.scene = doc.scene
    b.slides = doc.slides
    b.mode = doc.mode
    b.showGrid = doc.mode !== 'wireframe'
    b.history = []
    b.future = []
    b.selection = []
    b.cell = undefined
    b.pasteAt = undefined
    b.revision++
    const view = file && this.views.canvases.get(file.handle.name)
    if (view) b.view = view
    b.close()
    if (!view) b.fit(b.shown, 96, 1)
  }

  connect(key: string) {
    return this.run(async () => {
      this.folders = await remote.connect(key)
      if (!this.folder && this.folders.length) {
        const params = new URLSearchParams(location.search)
        const linked = params.get('bugs') || (params.has('embed') && params.get('project'))
        const last = linked || localStorage.getItem('board.lastFolder')
        const name = last && this.folders.includes(last) ? last : this.folders[0]
        await this.switchFolder({ name, remote: true }, linked === name)
        if (last !== name || b.revision) return
        const fileKey = lastFileKey(name)
        const file = localStorage.getItem(fileKey)
        if (!file) return
        if (this.files.some(item => item.name === file)) await this.openFile(file, true)
        else localStorage.removeItem(fileKey)
      }
    })
  }

  openServer(name?: string) {
    return this.run(async () => {
      if (!name) {
        name = await this.ask({
          kind: 'create',
          name: '',
          submit: async value => {
            const project = storageName(value, '项目')
            await remote.request([project], { method: 'POST' })
            this.folders = [...(this.folders || []), project].sort(byName)
          },
        }, '项目')
        if (!name) return
      }
      await this.switchFolder({ name, remote: true })
    })
  }

  private async viewsFor(folder: Folder) {
    const key = 'remote' in folder ? folder.name : folder
    if (typeof key !== 'string') {
      // The directory picker can return a new handle for the same local folder.
      for (const [handle, views] of this.viewsByFolder) {
        if (typeof handle !== 'string' && handle.name === key.name && await handle.isSameEntry(key)) return views
      }
    }
    let views = this.viewsByFolder.get(key)
    if (!views) {
      views = new FolderViews()
      this.viewsByFolder.set(key, views)
    }
    return views
  }

  private setFiles(files: BoardEntry[]) {
    this.files = files
    const present = new Set(files.map(file => file.name))
    for (const name of this.views.canvases.keys()) {
      if (!present.has(name)) this.views.canvases.delete(name)
    }
  }

  private async switchFolder(folder: Folder, linked = false) {
    const files = await list(folder)
    const views = await this.viewsFor(folder)
    await this.flush()
    if (this.active) this.load(this.draft)
    this.folder = folder
    this.views = views
    if ('remote' in folder) localStorage.setItem('board.lastFolder', folder.name)
    this.setFiles(files)
    b.side = true
    this.bugBoards = []
    this.bugBoard = undefined
    this.embeds = []
    this.embed = undefined
    if ('remote' in folder) await this.listProjectPages()
    const params = new URLSearchParams(location.search)
    if (linked && params.has('embed') && !params.has('bugs')) {
      const target = this.embeds.find(item => item.id === params.get('embed'))
      if (target) return this.showPage(target)
      b.toast('嵌入页面不存在，请从侧栏选择')
    } else if (linked) {
      const id = params.get('board')
      const target = id ? this.bugBoards.find(item => String(item.id) === id) : this.bugBoards[0]
      if (target) return this.showBugs(target)
      b.toast('看板不存在，请从侧栏选择')
    }
    if (params.has('bugs') || params.has('embed')) this.showPage()
  }

  get collapsedLists() {
    return this.views.collapsedLists
  }

  toggleList(list: keyof FolderViews['collapsedLists']) {
    this.collapsedLists[list] = !this.collapsedLists[list]
    b.render()
  }

  bugBoardState(id: number) {
    let state = this.views.bugs.get(id)
    if (!state) {
      state = { drafts: createBoardDrafts() }
      this.views.bugs.set(id, state)
    }
    return state
  }

  get recentBugBoard(): BugBoardInfo | undefined {
    return this.bugBoards.find(item => item.id === this.views.recentBugBoard) ?? this.bugBoards[0]
  }

  private setBugBoards(boards: BugBoardInfo[]) {
    this.bugBoards = boards
    const present = new Set(boards.map(item => item.id))
    for (const id of this.views.bugs.keys()) {
      if (!present.has(id)) this.views.bugs.delete(id)
    }
    if (this.bugBoard) {
      const active = boards.find(item => item.id === this.bugBoard?.id)
      if (active) this.bugBoard = active
      else this.showBugs(boards[0])
    }
  }

  private async listProjectPages() {
    const folder = this.folder
    if (!folder || !('remote' in folder)) return
    const [boards, embeds] = await Promise.allSettled([
      remote.request([folder.name, 'bugs', 'boards']).then(response => response.json()),
      remote.request([folder.name, 'embeds']).then(response => response.json()),
    ])
    if (boards.status === 'fulfilled') this.setBugBoards(boards.value)
    if (embeds.status === 'fulfilled') this.setEmbeds(embeds.value)
    else b.toast(embeds.reason.message)
    if (boards.status === 'rejected') throw boards.reason
  }

  showBugs(target?: BugBoardInfo) {
    this.showPage(target)
  }

  showPage(target?: BugBoardInfo | Embed) {
    b.close()
    // Only the narrow-screen sidebar overlays the destination view.
    if ((this.outsideCanvas || target) && matchMedia('(max-width: 620px)').matches) b.side = false
    this.embed = target && 'url' in target ? target : undefined
    this.bugBoard = target && !('url' in target) ? target : undefined
    const url = new URL(location.href)
    if (url.searchParams.has('bugs')) {
      url.searchParams.delete('bugs')
      url.searchParams.delete('board')
    }
    if (url.searchParams.has('embed')) {
      url.searchParams.delete('project')
      url.searchParams.delete('embed')
    }
    if (this.bugBoard) {
      this.views.recentBugBoard = this.bugBoard.id
      url.searchParams.set('bugs', this.folder!.name)
      url.searchParams.set('board', String(this.bugBoard.id))
    } else if (this.embed) {
      url.searchParams.set('project', this.folder!.name)
      url.searchParams.set('embed', this.embed.id)
    }
    history.replaceState(null, '', url)
    b.render()
  }

  private setEmbeds(pages: Embed[]) {
    this.embeds = pages
    if (!this.embed) return
    const active = pages.find(page => page.id === this.embed?.id)
    if (active) this.embed = active
    else this.showPage()
  }

  editEmbed(item?: Embed) {
    return this.run(async () => {
      await this.ask({
        kind: 'embed',
        name: item?.name ?? '',
        url: item?.url ?? '',
        submit: async (name, url) => {
          const path = [this.folder!.name, 'embeds']
          const headers: Record<string, string> = { 'Content-Type': 'application/json' }
          if (item) {
            path.push(item.id)
            headers['If-Match'] = '"' + item.version + '"'
          }
          const result = await remote.request(path, {
            method: item ? 'PATCH' : 'POST',
            headers,
            body: JSON.stringify({ name, url }),
          })
          this.setEmbeds(await result.json())
          if (!item) {
            this.collapsedLists.embeds = false
            this.showPage(this.embeds.at(-1))
          }
        },
      }, '嵌入页面')
    })
  }

  removeEmbed(item: Embed) {
    return this.run(async () => {
      const folder = this.folder!.name
      const answer = await this.ask({ kind: 'delete', name: item.name, folder }, '嵌入页面')
      if (answer === undefined) return
      const result = await remote.request([folder, 'embeds', item.id], {
        method: 'DELETE', headers: { 'If-Match': '"' + item.version + '"' },
      })
      this.setEmbeds(await result.json())
      b.toast('已移除嵌入页面「' + item.name + '」')
    })
  }

  createBugBoard() {
    return this.run(async () => {
      await this.ask({
        kind: 'create',
        name: '',
        submit: async name => {
          const result = await remote.request([this.folder!.name, 'bugs', 'boards'], {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name }),
          })
          const created = await result.json()
          this.bugBoards = [...this.bugBoards, created]
          this.showBugs(created)
        },
      }, '问题看板')
    })
  }

  renameBugBoard(item: BugBoardInfo, name: string) {
    return this.run(async () => {
      if (!name) throw Error('请输入问题看板名称')
      const result = await remote.request([this.folder!.name, 'bugs', 'boards', String(item.id)], {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      })
      const renamed: BugBoardInfo = await result.json()
      this.bugBoards = this.bugBoards.map(other => other.id === item.id ? renamed : other)
      if (this.bugBoard?.id === item.id) this.bugBoard = renamed
    }, 'throw')
  }

  removeBugBoard(item: BugBoardInfo) {
    return this.run(async () => {
      const folder = this.folder!.name
      const answer = await this.ask({ kind: 'delete', name: item.name, folder }, '问题看板')
      if (answer === undefined) return
      await remote.request([folder, 'bugs', 'boards', String(item.id)], { method: 'DELETE' })
      this.setBugBoards(this.bugBoards.filter(other => other.id !== item.id))
      b.toast('已删除问题看板「' + item.name + '」')
    })
  }

  async confirmBugDeletion(board: string, name: string) {
    if (this.pending || this.request) return false
    const answer = await this.ask({ kind: 'delete', name, folder: board }, '问题')
    return answer !== undefined
  }

  openFolder() {
    return this.run(async () => {
      const picker = window as Window & Picker
      if (!picker.showDirectoryPicker) throw Error('请选择 Chrome 或 Edge 浏览器，通过 localhost 打开此页面后再选择文件夹。')
      await this.switchFolder(await picker.showDirectoryPicker({ mode: 'readwrite' }))
    })
  }

  refresh() {
    return this.run(async () => {
      await this.writing?.catch(() => {})
      this.setFiles(await list(this.folder!))
      await this.listProjectPages()
      if (this.folders) this.folders = await remote.connect(remote.key)
    })
  }

  remove(name: string, label: string) {
    return this.run(async () => {
      const folder = this.folder!
      const active = this.active?.handle.name === name ? this.active : undefined
      const confirmed = await this.ask({ kind: 'delete', name: label, folder: folder.name })
      if (confirmed === undefined) return
      this.checkReady()
      if (active) {
        await this.flush()
        name = active.handle.name
      }
      if ('remote' in folder) {
        await remote.request([folder.name, name], { method: 'DELETE' })
        const key = lastFileKey(folder.name)
        if (localStorage.getItem(key) === name) localStorage.removeItem(key)
      } else await folder.removeEntry(name)
      this.setFiles(this.files.filter(file => file.name !== name))
      if (active) {
        // Keep edits made while the deletion was in flight on an unbound canvas.
        if (this.dirty || b.edit || b.busy || b.imports || b.renaming || b.presentation >= 0) {
          this.active = undefined
          this.error = ''
          b.toast('画板已删除，请另存刚才的编辑。')
          return
        }
        this.load(this.draft)
      }
      b.toast('已删除画板「' + label + '」')
    })
  }

  open(name: string) {
    return this.run(async () => {
      if (this.active?.handle.name === name && this.outsideCanvas) return this.showPage()
      const file = this.files.find(item => item.name === name)
      this.beginOpening(boardLabel(name, file?.title).label)
      await this.flush()
      await this.openFile(name)
      if (this.outsideCanvas) this.showPage()
    })
  }

  private async openFile(name: string, restoring = false) {
    const folder = this.folder!
    const handle = 'remote' in folder ? { name, folder: folder.name } : await folder.getFileHandle(name)
    const contents = 'folder' in handle
      ? await (await remote.request([handle.folder, name])).text()
      : await (await handle.getFile()).text()
    let doc: BoardDocument
    try {
      doc = decode(contents)
    } catch {
      throw Error('画板文件无效或格式不受支持')
    }
    await fitTextHeights(doc.scene.items.filter(item => item.type === 'text' && item.html))
    // An edit made while reconnecting takes precedence over automatic restoration.
    if (restoring && b.revision) return
    this.load(doc, { handle, contents })
  }

  create(copy: boolean) {
    return this.run(async () => {
      await this.ask({
        kind: copy ? 'copy' : 'create',
        name: copy ? b.scene.name : '未命名',
        submit: async (name: string) => {
          this.beginOpening(name)
          try {
            await this.createFile(name, copy)
          } finally {
            this.opening = ''
            b.render()
          }
        },
      })
    })
  }

  private async createFile(name: string, copy: boolean) {
    const folder = this.folder!
    const filename = storageName(name, '画板', 'remote' in folder)
    if (copy) await this.writing?.catch(() => {})
    else await this.flush()
    const files = await list(folder, this.files)
    if (files.some(file => file.name.toLowerCase() === filename.toLowerCase())) throw Error('文件已存在，请换一个名称')
    this.checkReady()
    const doc: BoardDocument = copy
      ? { ...snapshot(), scene: { ...b.scene, name } }
      : { scene: { name, items: [] }, mode: 'diagram', slides: [] }
    const handle = 'remote' in folder
      ? { name: filename, folder: folder.name }
      : await folder.getFileHandle(filename, { create: true })
    const file = { handle, contents: '' }
    await write(file, doc)
    this.views.canvases.delete(filename)
    this.setFiles([...files, { name: filename, title: name }].sort(byFilename))
    if (!copy) {
      this.load(doc, file)
      if (this.outsideCanvas) this.showPage()
      return
    }
    this.checkReady()
    if (this.writing) await this.writing.catch(() => {})
    if (!this.active) this.draft = { scene: { name: '未命名', items: [] }, mode: 'diagram', slides: [] }
    this.markSaved(doc, file)
    b.scene = { ...b.scene, name }
    b.revision++
  }
}

export const workspace = new Workspace()
