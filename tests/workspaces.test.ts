import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import express from 'express'
import { workspaceRoutes } from '../workspaces.mjs'

test('Server projects require access, isolate same-name boards and persist edits', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'board-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const key = randomUUID()
  const root = join(dir, 'projects')
  const keyFile = join(dir, 'key')
  await writeFile(keyFile, key)
  const app = express()
  app.use(await workspaceRoutes(root, keyFile))
  const server = app.listen(0, '127.0.0.1')
  await new Promise(resolve => server.once('listening', resolve))
  t.after(() => server.close())
  const url = 'http://127.0.0.1:' + server.address().port + '/'
  const headers = { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }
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
