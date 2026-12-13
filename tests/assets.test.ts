import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import express from 'express'
import { staticRoutes } from '../assets.mjs'

test('A release switch serves old hashed chunks alongside the current app', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'board-assets-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const releases = join(dir, 'releases')
  const current = join(releases, 'a'.repeat(40))
  const previous = join(releases, 'b'.repeat(40), 'dist', 'assets')
  await mkdir(join(current, 'dist', 'assets'), { recursive: true })
  await mkdir(previous, { recursive: true })
  await writeFile(join(current, 'dist', 'index.html'), 'current')
  await writeFile(join(current, 'dist', 'assets', 'BugBoard-ABcd1234.js'), 'new script')
  await writeFile(join(previous, 'index-5678EfGh.js'), 'old entry')
  await writeFile(join(previous, 'BugBoard-A_B-c123.js'), 'old script')
  await writeFile(join(previous, 'BugBoard-D12ef345.css'), 'old styles')
  await writeFile(join(previous, 'private.js'), 'unhashed')
  await writeFile(join(previous, '..', 'old.html'), 'old page')

  const app = express()
  app.use(await staticRoutes(current))
  const server = app.listen(0, '127.0.0.1')
  await new Promise(resolve => server.once('listening', resolve))
  t.after(() => server.close())
  const get = (path: string) => fetch('http://127.0.0.1:' + server.address().port + path)
  assert.equal(await (await get('/')).text(), 'current')
  assert.equal(await (await get('/assets/BugBoard-ABcd1234.js')).text(), 'new script')
  assert.equal(await (await get('/assets/index-5678EfGh.js')).text(), 'old entry')
  assert.equal(await (await get('/assets/BugBoard-A_B-c123.js')).text(), 'old script')
  assert.equal(await (await get('/assets/BugBoard-D12ef345.css')).text(), 'old styles')
  assert.equal((await get('/assets/BugBoard-00000000.js')).status, 404)
  assert.equal((await get('/assets/private.js')).status, 404)
  assert.equal((await get('/old.html')).status, 404)
})
