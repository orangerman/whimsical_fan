import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import express from 'express'
import { board } from '../src/board.ts'
import { boardLabel, workspace } from '../src/workspace.ts'
import { workspaceRoutes } from '../workspaces.mjs'

async function fixture(t: import('node:test').TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'board-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const key = randomUUID()
  const root = join(dir, 'projects')
  const keyFile = join(dir, 'key')
  await writeFile(keyFile, key)
  const app = express()
  app.use('/api/workspaces', await workspaceRoutes(root, keyFile))
  const server = app.listen(0, '127.0.0.1')
  await new Promise(resolve => server.once('listening', resolve))
  t.after(() => server.close())
  const origin = 'http://127.0.0.1:' + server.address().port
  const url = origin + '/api/workspaces/'
  const headers = { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }
  return { root, key, origin, url, headers }
}

test('Server projects require access, isolate same-name boards and persist edits', async t => {
  const { root, url, headers } = await fixture(t)
  const listBoards = async (project: string) => (await fetch(url + project + '/boards', { headers })).json()
  const board = { version: 1, mode: 'diagram', slides: [], scene: { name: 'A', items: [] } }
  const create = { method: 'PUT', headers: { ...headers, 'If-None-Match': '*' }, body: JSON.stringify(board) }
  assert.equal((await fetch(url)).status, 401)
  assert.equal((await fetch(url + 'bad%2Fname', { method: 'POST', headers })).status, 400)
  for (const name of ['甲', '乙']) {
    const project = url + name
    assert.equal((await fetch(project, { method: 'POST', headers })).status, 201)
    assert.equal((await fetch(project + '/a.board.json', create)).status, 201)
    assert.deepEqual(await (await fetch(project, { headers })).json(), ['a.board.json'])
    assert.deepEqual(await listBoards(name), [{ name: 'a.board.json', title: 'A' }])
  }
  const file = url + '甲/a.board.json'
  assert.equal((await fetch(file, create)).status, 409)
  board.scene.name = 'B'
  assert.equal((await fetch(file, { method: 'PUT', headers, body: JSON.stringify(board) })).status, 204)
  assert.deepEqual(await (await fetch(file, { headers })).json(), board)
  assert.deepEqual(await listBoards('甲'), [{ name: 'a.board.json', title: 'B' }])
  assert.deepEqual(await listBoards('乙'), [{ name: 'a.board.json', title: 'A' }])
  const sync = (title: string) => fetch(file, { method: 'PATCH', headers, body: JSON.stringify({ title }) })
  assert.equal((await sync('../B')).status, 400)
  assert.equal((await sync('A')).status, 412)
  assert.equal((await fetch(file, { method: 'PATCH' })).status, 401)
  assert.equal((await fetch(file, { method: 'DELETE' })).status, 401)
  const remove = { method: 'DELETE', headers }
  assert.equal((await fetch(url + '甲/other.txt', remove)).status, 400)
  assert.equal((await fetch(file, remove)).status, 204)
  assert.equal((await fetch(file, remove)).status, 404)
  assert.deepEqual(await (await fetch(url + '甲', { headers })).json(), [])
  assert.deepEqual(await listBoards('甲'), [])
  await writeFile(join(root, '乙', 'broken.board.json'), '{')
  assert.deepEqual(await listBoards('乙'), [{ name: 'a.board.json', title: 'A' }, { name: 'broken.board.json' }])
  assert.equal(JSON.parse(await readFile(join(root, '乙', 'a.board.json'), 'utf8')).scene.name, 'A')
})

test('Embedded pages are project scoped and stale edits cannot overwrite another user’s changes', async t => {
  const { root, url, headers } = await fixture(t)
  for (const project of ['甲', '乙']) await mkdir(join(root, project))
  const endpoint = url + '甲/embeds'
  const address = 'https://example.com/orders?env=test#new'
  const add = (name: string, url = address) => fetch(endpoint, {
    method: 'POST', headers, body: JSON.stringify({ name, url }),
  })
  assert.equal((await fetch(endpoint)).status, 401)
  assert.equal((await add('订单', 'javascript:alert(1)')).status, 400)
  assert.equal((await add('订单', 'https://user:pass@example.com/')).status, 400)
  const results = await Promise.all([add('订单'), add('会员')])
  assert.deepEqual(results.map(r => r.status), [201, 201])
  assert.equal((await add('订单')).status, 409)
  assert.deepEqual(await (await fetch(url + '乙/embeds', { headers })).json(), [])
  const pages = await (await fetch(endpoint, { headers })).json()
  assert.equal(pages.length, 2)
  assert.equal(pages[0].url, address)
  const path = endpoint + '/' + pages[0].id
  const original = { ...headers, 'If-Match': '"1"' }
  const edited = await fetch(path, {
    method: 'PATCH', headers: original, body: JSON.stringify({ name: '退款', url: address }),
  })
  assert.equal((await edited.json())[0].version, 2)
  assert.equal((await fetch(path, { method: 'DELETE', headers: original })).status, 412)
  const removed = await fetch(path, { method: 'DELETE', headers: { ...headers, 'If-Match': '"2"' } })
  assert.deepEqual(await removed.json(), [pages[1]])
})

test('Concurrent filename syncs keep both boards when the titles match', async t => {
  const { root, url, headers } = await fixture(t)
  const folder = join(root, '甲')
  await mkdir(folder)
  const docs = ['A', 'B'].map(id => JSON.stringify({
    version: 1, mode: 'diagram', slides: [id], scene: { name: '共享', items: [] },
  }))
  const files = ['A.board.json', 'B.board.json']
  for (const [index, file] of files.entries()) await writeFile(join(folder, file), docs[index])
  const sync = { method: 'PATCH', headers, body: JSON.stringify({ title: '共享' }) }
  const results = await Promise.all(files.map(file => fetch(url + '甲/' + file, sync)))
  const statuses = results.map(result => result.status)
  assert.deepEqual([...statuses].sort(), [204, 409])
  assert.equal(await readFile(join(folder, '共享.board.json'), 'utf8'), docs[statuses.indexOf(204)])
  const other = statuses.indexOf(409)
  assert.equal(await readFile(join(folder, files[other]), 'utf8'), docs[other])
})

function mockBrowser(t: import('node:test').TestContext, origin: string) {
  const request = globalThis.fetch
  t.mock.method(globalThis, 'fetch', (path: string, init: RequestInit) => request(origin + path, init))
  const storage = new Map<string, string>()
  const location = new URL(origin)
  const browser = {
    location,
    history: { replaceState(_state: unknown, _title: string, url: URL) { location.href = url.href } },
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
  return storage
}

test('Renaming a saved board updates its file, sidebar and recent board without overwriting another board', async t => {
  const { root, key, origin } = await fixture(t)
  const storage = mockBrowser(t, origin)
  const toast = t.mock.method(board, 'toast', () => {})
  const folder = join(root, '甲')
  await mkdir(folder)
  const doc = { version: 1, mode: 'diagram', slides: [], scene: { name: '未命名', items: [] } }
  const legacy = JSON.stringify({ ...doc, scene: { name: '旧标题', items: [] } })
  await writeFile(join(folder, '未命名.board.json'), JSON.stringify(doc))
  await writeFile(join(folder, '旧文件.board.json'), legacy)
  await workspace.connect(key)
  await workspace.open('未命名.board.json')
  board.commit(board.items, '重命名画板', board.selection, '测试画板')
  await workspace.save()
  const name = '测试画板.board.json'
  assert.equal(workspace.active?.handle.name, name)
  assert.equal(storage.get('board.lastFile.甲'), name)
  assert.equal(boardLabel(name, board.scene.name).renamed, false)
  assert.ok(workspace.files.some(file => file.name === name && file.title === '测试画板'))
  await assert.rejects(readFile(join(folder, '未命名.board.json')), { code: 'ENOENT' })
  board.travel()
  await workspace.save()
  assert.equal(workspace.active?.handle.name, '未命名.board.json')
  board.travel(false)
  await workspace.save()
  await workspace.refresh()
  assert.equal(workspace.active?.handle.name, name)

  board.commit(board.items, '重命名画板', board.selection, '旧文件')
  await workspace.save()
  assert.match(toast.mock.calls.at(-1)!.arguments[0], /名称已存在/)
  assert.equal(await readFile(join(folder, '旧文件.board.json'), 'utf8'), legacy)
  assert.equal(workspace.active?.handle.name, name)
  board.commit(board.items, '重命名画板', board.selection, 'A/B')
  await workspace.save()
  assert.match(toast.mock.calls.at(-1)!.arguments[0], /文件名不能包含/)
  assert.equal(JSON.parse(await readFile(join(folder, name), 'utf8')).scene.name, 'A/B')

  await workspace.open('旧文件.board.json')
  board.add(board.make('note', { x: 0, y: 0 }), false)
  await workspace.save()
  assert.equal(workspace.active?.handle.name, '旧文件.board.json')
  await workspace.syncFilename()
  assert.equal(workspace.active?.handle.name, '旧标题.board.json')
  await workspace.open(name)
  await workspace.open('旧标题.board.json')
  assert.equal(board.items.length, 1)
})

test('Project and bug board name failures allow correction before leaving the current view', async t => {
  const { root, key, origin } = await fixture(t)
  const storage = mockBrowser(t, origin)
  const toast = t.mock.method(board, 'toast', () => {})
  await mkdir(join(root, '原项目'))
  await workspace.connect(key)
  await workspace.openServer('原项目')
  workspace.showBugs(workspace.bugBoards[0])

  const creatingProject = workspace.openServer()
  const project = workspace.request!
  assert.equal(project.kind, 'create')
  assert.equal(project.subject, '项目')
  await assert.rejects(project.submit(''), /请输入项目名称/)
  await assert.rejects(project.submit('设计验收/移动端'), /项目名称不能包含「\/」/)
  await assert.rejects(project.submit('.隐藏'), /不能以「\.」开头/)
  await assert.rejects(project.submit('测'.repeat(81)), /240 字节/)
  await assert.rejects(project.submit('原项目'), /项目名称已存在/)
  assert.equal(workspace.request, project)
  assert.equal(workspace.folder?.name, '原项目')
  assert.equal(workspace.bugBoard?.name, '默认看板')
  assert.equal(storage.get('board.lastFolder'), '原项目')
  await project.submit('设计验收')
  project.finish('设计验收')
  await creatingProject
  assert.equal(workspace.folder?.name, '设计验收')

  const creatingBoard = workspace.createBugBoard()
  const request = workspace.request!
  assert.equal(request.kind, 'create')
  assert.equal(request.subject, '问题看板')
  await assert.rejects(request.submit('默认看板'), /看板名称已存在/)
  assert.equal(workspace.request, request)
  assert.equal(workspace.bugBoards.length, 1)
  await request.submit('移动端')
  request.finish('移动端')
  await creatingBoard
  const current = workspace.bugBoard!
  assert.equal(current.name, '移动端')
  await assert.rejects(workspace.renameBugBoard(current, ''), /请输入问题看板名称/)
  await assert.rejects(workspace.renameBugBoard(current, '默认看板'), /看板名称已存在/)
  assert.equal(workspace.bugBoard, current)
  assert.equal(workspace.pending, false)
  await workspace.renameBugBoard(current, '设计/移动端')
  assert.equal(workspace.bugBoard?.name, '设计/移动端')
  assert.deepEqual(workspace.bugBoards.map(item => item.name), ['默认看板', '设计/移动端'])
  assert.equal(toast.mock.callCount(), 0)
})
