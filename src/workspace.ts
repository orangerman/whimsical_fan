import { board as b } from './board.ts'
import { modes, type Mode } from './catalog.ts'
import { validate } from './model.ts'
import type { Scene } from './types.ts'

export const extension = '.board.json'
type BoardDocument = { scene: Scene; mode: Mode; slides: string[] }
type BoardFile = { handle: FileSystemFileHandle; contents: string }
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
    throw Error('Unsupported board format')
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
      throw Error('Invalid board item')
  }
  return { scene, mode, slides }
}

async function write(file: BoardFile, doc: BoardDocument) {
  const contents = JSON.stringify({ version: 1, ...doc })
  // Lock before comparing against the last read, including across tabs.
  const options = { keepExistingData: false, mode: 'exclusive' }
  const stream = await file.handle.createWritable(options)
  try {
    const current = await file.handle.getFile()
    if ((await current.text()) !== file.contents)
      throw Error('File changed on disk. Save a copy to keep your edits.')
    await stream.write(contents)
    await stream.close()
    file.contents = contents
  } catch (error) {
    await stream.abort().catch(() => {})
    throw error
  }
}

const byName = new Intl.Collator(undefined, { numeric: true }).compare
async function list(folder: FileSystemDirectoryHandle) {
  const names: string[] = []
  for await (const entry of folder.values()) {
    if (entry.kind === 'file' && entry.name.toLowerCase().endsWith(extension)) names.push(entry.name)
  }
  return names.sort(byName)
}

class Workspace {
  folder?: FileSystemDirectoryHandle
  names: string[] = []
  active?: BoardFile
  pending = false
  error = ''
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

  watch() {
    b.subscribe(() => {
      if (this.dirty && !this.timer && !this.writing && !this.error && !b.busy) {
        this.timer = setTimeout(() => {
          this.timer = undefined
          void this.save()
        }, 400)
      }
    })
    window.addEventListener('beforeunload', (event) => {
      if (this.dirty || this.writing) {
        event.preventDefault()
        event.returnValue = true
      }
    })
  }

  private async flush() {
    clearTimeout(this.timer)
    this.timer = undefined
    while (this.writing) await this.writing
    while (this.active && this.dirty && !b.busy) {
      const doc = snapshot()
      this.writing = write(this.active, doc)
      try {
        await this.writing
        this.saved = doc
        this.error = ''
      } catch (error) {
        this.error = error instanceof Error ? error.message : 'Save failed'
        throw error
      } finally {
        this.writing = undefined
      }
    }
  }

  async save() {
    if (b.busy || !this.active) return
    await this.flush().catch(() => b.toast('Save failed. Check the sidebar.'))
    b.render()
  }

  private checkReady() {
    if (b.busy || b.imports || b.edit || b.renaming || b.presentation >= 0)
      throw Error('Finish editing or importing first')
  }

  private async run(action: () => Promise<void>) {
    if (this.pending) return
    this.pending = true
    b.render()
    try {
      this.checkReady()
      await action()
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError'))
        b.toast(error instanceof Error ? error.message : 'Could not open board')
    } finally {
      this.pending = false
      b.render()
    }
  }

  private load(doc: BoardDocument, file?: BoardFile) {
    this.checkReady()
    if (this.dirty || this.writing) throw Error('Board changed. Try again.')
    if (!this.active) this.draft = snapshot()
    this.active = file
    this.saved = doc
    this.error = ''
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
    b.close()
    b.fit(b.shown, 96, 1)
  }

  openFolder() {
    return this.run(async () => {
      const picker = window as Window & Picker
      if (!picker.showDirectoryPicker) throw Error('Open this page in Chrome or Edge on localhost to choose a folder.')
      const folder = await picker.showDirectoryPicker({ mode: 'readwrite' })
      const names = await list(folder)
      await this.flush()
      if (this.active) this.load(this.draft)
      this.folder = folder
      this.names = names
      b.side = true
    })
  }

  refresh() {
    return this.run(async () => {
      this.names = await list(this.folder!)
    })
  }

  open(name?: string) {
    return this.run(async () => {
      await this.flush()
      if (!name) return this.load(this.draft)
      const handle = await this.folder!.getFileHandle(name)
      const contents = await (await handle.getFile()).text()
      let doc: BoardDocument
      try {
        doc = decode(contents)
      } catch {
        throw Error('Invalid or unsupported board file')
      }
      this.load(doc, { handle, contents })
    })
  }

  create(copy: boolean) {
    return this.run(async () => {
      const folder = this.folder!
      const name = prompt('Board file name', copy ? b.scene.name : 'untitled')?.trim().replace(/\.board\.json$/i, '')
      if (!name) return
      if (/[\\/:*?"<>|]/.test(name) || name === '.' || name === '..') throw Error('Invalid file name')
      const filename = name + extension
      const names = await list(folder)
      if (names.some((n) => n.toLowerCase() === filename.toLowerCase())) throw Error('File already exists')
      if (copy) await this.writing?.catch(() => {})
      else await this.flush()
      this.checkReady()
      const doc: BoardDocument = copy
        ? { ...snapshot(), scene: { ...b.scene, name } }
        : { scene: { name, items: [] }, mode: 'diagram', slides: [] }
      const handle = await folder.getFileHandle(filename, { create: true })
      const file = { handle, contents: '' }
      await write(file, doc)
      this.names = [...names, filename].sort(byName)
      if (!copy) return this.load(doc, file)
      this.checkReady()
      if (this.writing) await this.writing.catch(() => {})
      if (!this.active) this.draft = { scene: { name: 'untitled', items: [] }, mode: 'diagram', slides: [] }
      this.active = file
      this.error = ''
      this.saved = doc
      b.scene = { ...b.scene, name }
      b.revision++
    })
  }
}

export const workspace = new Workspace()
