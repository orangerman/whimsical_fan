import assert from 'node:assert/strict'
import { test } from 'node:test'
import { board } from '../src/board.ts'
import { remote } from '../src/remote.ts'
import { workspace } from '../src/workspace.ts'

test('Opening and creating a board lock the old canvas throughout file I/O and release it on failure', async t => {
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { setItem() {} } })
  t.after(() => {
    if (storage) Object.defineProperty(globalThis, 'localStorage', storage)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  })
  workspace.folder = { name: 'test', remote: true }
  workspace.files = [{ name: 'A.board.json' }, { name: 'B.board.json', title: '目标' }]
  const operations: string[][] = []
  t.mock.method(remote, 'request', async ([, file]: string[]) => {
    operations.push([file, workspace.opening])
    if (file === 'boards') return Response.json(workspace.files)
    if (file === 'B.board.json') throw Error('加载失败')
    return Response.json({ version: 1, mode: 'diagram', slides: [], scene: { name: '原画板', items: [] } })
  })
  t.mock.method(remote, 'save', async (_folder: string, file: string) => {
    operations.push(['save', file, workspace.opening])
  })
  const toast = t.mock.method(board, 'toast', () => {})

  await workspace.open('A.board.json')
  board.add(board.make('note', { x: 0, y: 0 }), false)
  const switching = workspace.open('B.board.json')
  assert.equal(workspace.opening, '目标（B.board.json）')
  await switching
  assert.equal(workspace.opening, '')
  assert.equal(workspace.active?.handle.name, 'A.board.json')
  assert.equal(board.items.length, 1)
  assert.match(toast.mock.calls[0].arguments[0], /仍在编辑「原画板（A.board.json）」.*加载失败/)

  const creating = workspace.create(false)
  assert.equal(workspace.opening, '')
  const request = workspace.request!
  assert.ok(request.submit)
  await assert.rejects(request.submit('A/B'), /文件名不能包含/)
  assert.equal(workspace.opening, '')
  await request.submit('C')
  request.finish('C')
  await creating
  assert.equal(workspace.opening, '')
  assert.equal(workspace.active?.handle.name, 'C.board.json')
  assert.deepEqual(board.items, [])
  assert.deepEqual(operations, [
    ['A.board.json', 'A'],
    ['save', 'A.board.json', '目标（B.board.json）'],
    ['B.board.json', '目标（B.board.json）'],
    ['boards', 'C'],
    ['save', 'C.board.json', 'C'],
  ])
})
