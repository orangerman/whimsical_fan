import assert from 'node:assert/strict'
import { test } from 'node:test'
import { board } from '../src/board.ts'
import { createAttachmentDraft } from '../src/bugDrafts.ts'
import { remote } from '../src/remote.ts'
import { workspace } from '../src/workspace.ts'

test('A bug board link restores its project canvas and round trips keep views and drafts until removal', async t => {
  const orders = '订单导航.board.json'
  const stock = '库存.board.json'
  const location = new URL('http://localhost/?bugs=甲&board=2')
  const storage = new Map([
    ['board.lastFolder', '乙'],
    ['board.lastFile.乙', stock],
    ['board.lastFile.甲', orders],
  ])
  const browser = {
    location,
    history: {
      replaceState(_state: unknown, _title: string, url: URL) {
        location.href = url.href
      },
    },
    matchMedia: () => ({ matches: false }),
    localStorage: { setItem: storage.set.bind(storage), getItem: storage.get.bind(storage) },
  }
  for (const [name, value] of Object.entries(browser)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { value, configurable: true })
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous)
      else Reflect.deleteProperty(globalThis, name)
    })
  }

  const first = { id: 1, name: '默认看板' }
  const second = { id: 2, name: '验收' }
  const embed = { id: 'tool', name: '订单造数', url: 'https://example.com/orders', version: 1 }
  let files = [orders, stock]
  let boards = [first, second]
  t.mock.method(remote, 'request', async ([project, file]: string[]) => {
    if (!project) return Response.json(['乙', '甲'])
    if (file === 'boards') return Response.json(files.map(name => ({ name })))
    if (file === 'bugs') return Response.json(boards)
    if (file === 'embeds') return Response.json(project === '甲' ? [embed] : [])
    return Response.json({ version: 1, mode: 'diagram', slides: [], scene: { name: file, items: [] } })
  })

  await workspace.connect('key')
  assert.deepEqual(workspace.bugBoard, second)
  workspace.showBugs()
  assert.equal(workspace.folder?.name, '甲')
  assert.equal(workspace.active?.handle.name, orders)
  assert.equal(board.scene.name, orders)
  assert.equal(workspace.saveLabel, '已保存')
  const view = { x: -150, y: 79, z: 1.5625 }
  board.view = view
  await workspace.open(stock)
  assert.equal(board.view.z, 1)
  await workspace.open(orders)
  assert.deepEqual(board.view, view)
  workspace.showBugs(second)
  const drafts = workspace.bugBoardState(second.id).drafts
  assert.equal(drafts.snapshot().priority, 'P1')
  drafts.update({ submission: 'retry-id', title: '未提交', priority: 'P0' })
  const input = createAttachmentDraft([])
  input.update({ reading: true })
  drafts.replies.set(1, { text: '补充说明', input })
  workspace.showBugs(first)
  assert.equal(workspace.bugBoardState(first.id).drafts.snapshot().title, '')
  assert.equal(workspace.bugBoardState(first.id).drafts.replies.size, 0)
  workspace.showBugs(second)
  workspace.showBugs()
  assert.deepEqual(workspace.recentBugBoard, second)
  workspace.toggleList('files')
  assert.deepEqual(workspace.collapsedLists, { files: true, bugBoards: false, embeds: false, outline: false })
  workspace.toggleList('outline')
  assert.deepEqual(workspace.collapsedLists, { files: true, bugBoards: false, embeds: false, outline: true })
  workspace.showPage(workspace.embeds[0])
  assert.equal(location.searchParams.get('embed'), embed.id)
  assert.equal(location.searchParams.has('bugs'), false)
  await workspace.open(orders)
  assert.equal(workspace.embed, undefined)
  assert.deepEqual(board.view, view)
  workspace.toggleList('embeds')
  assert.deepEqual(workspace.collapsedLists, { files: true, bugBoards: false, embeds: true, outline: true })
  workspace.showPage(embed)

  await workspace.openServer('乙')
  assert.deepEqual(workspace.embeds, [])
  assert.equal(workspace.embed, undefined)
  assert.equal(location.searchParams.has('embed'), false)
  assert.deepEqual(workspace.collapsedLists, { files: false, bugBoards: false, embeds: false, outline: false })
  workspace.toggleList('bugBoards')
  assert.deepEqual(workspace.collapsedLists, { files: false, bugBoards: true, embeds: false, outline: false })
  assert.deepEqual(workspace.recentBugBoard, first)
  const other = workspace.bugBoardState(second.id).drafts
  assert.equal(other.snapshot().title, '')
  assert.equal(other.replies.size, 0)
  const attachments = [{ name: '截图.png', data: 'data:image/png;base64,YQ==' }]
  input.update({ files: attachments, reading: false })
  await workspace.open(orders)
  assert.equal(board.view.z, 1)
  await workspace.openServer('甲')
  assert.deepEqual(workspace.collapsedLists, { files: true, bugBoards: false, embeds: true, outline: true })
  workspace.toggleList('outline')
  assert.deepEqual(workspace.collapsedLists, { files: true, bugBoards: false, embeds: true, outline: false })
  workspace.toggleList('embeds')
  assert.deepEqual(workspace.collapsedLists, { files: true, bugBoards: false, embeds: false, outline: false })
  assert.deepEqual(workspace.recentBugBoard, second)
  await workspace.open(orders)
  assert.deepEqual(board.view, view)
  const restored = workspace.bugBoardState(second.id).drafts
  assert.deepEqual(restored.snapshot(), { submission: 'retry-id', title: '未提交', priority: 'P0', busy: false })
  restored.resetQuick()
  assert.deepEqual(restored.snapshot(), { submission: '', title: '', priority: 'P1', busy: false })
  assert.equal(restored.replies.get(1)?.text, '补充说明')
  assert.deepEqual(restored.replies.get(1)?.input.snapshot().files, attachments)

  await workspace.open(stock)
  workspace.showBugs(second)
  boards = [first]
  files = [stock]
  await workspace.refresh()
  assert.deepEqual(workspace.bugBoard, first)
  assert.equal(location.searchParams.get('board'), '1')
  files = [orders, stock]
  boards = [first, second]
  await workspace.refresh()
  assert.equal(workspace.bugBoardState(second.id).drafts.replies.size, 0)
  await workspace.open(orders)
  assert.equal(board.view.z, 1)
})
