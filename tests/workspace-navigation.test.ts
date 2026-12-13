import assert from 'node:assert/strict'
import { test } from 'node:test'
import { board } from '../src/board.ts'
import { remote } from '../src/remote.ts'
import { workspace } from '../src/workspace.ts'

test('A bug board link restores its project canvas and round trips keep views until removal', async t => {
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
  let files = [orders, stock]
  let boards = [first, second]
  t.mock.method(remote, 'request', async ([project, file]: string[]) => {
    if (!project) return Response.json(['乙', '甲'])
    if (file === 'boards') return Response.json(files.map(name => ({ name })))
    if (file === 'bugs') return Response.json(boards)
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
  workspace.showBugs()
  assert.deepEqual(workspace.recentBugBoard, second)

  await workspace.openServer('乙')
  assert.deepEqual(workspace.recentBugBoard, first)
  await workspace.open(orders)
  assert.equal(board.view.z, 1)
  await workspace.openServer('甲')
  assert.deepEqual(workspace.recentBugBoard, second)
  await workspace.open(orders)
  assert.deepEqual(board.view, view)

  await workspace.open(stock)
  workspace.showBugs(second)
  boards = [first]
  files = [stock]
  await workspace.refresh()
  assert.deepEqual(workspace.bugBoard, first)
  assert.equal(location.searchParams.get('board'), '1')
  files = [orders, stock]
  await workspace.refresh()
  await workspace.open(orders)
  assert.equal(board.view.z, 1)
})
