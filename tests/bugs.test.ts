import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import express from 'express'
import { workspaceRoutes } from '../workspaces.mjs'
import { dispatchBug } from '../bugs.mjs'

test('Bug queue isolates projects and rejects stale reports, competing claims and unverified completions', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'bug-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const key = randomUUID()
  const keyFile = join(dir, 'key')
  const folder = join(dir, 'a')
  await writeFile(keyFile, key)
  await mkdir(folder)
  await mkdir(join(dir, 'b'))
  const app = express()
  app.use(await workspaceRoutes(dir, keyFile))
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  t.after(() => server.close())
  const url = 'http://127.0.0.1:' + server.address().port + '/a/bugs'
  const headers = { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }
  const post = (input: object) => fetch(url, { method: 'POST', headers, body: JSON.stringify(input) })
  const list = async () => (await fetch(url, { headers })).json()
  const call = (tool: string, args: object) => dispatchBug(folder, tool, args)
  const report = {
    title: '订单',
    reporter: 'QA',
    priority: 'P2',
    request: '{"id":123}',
    attachments: [{ name: 'test.log', data: 'data:text/plain;base64,YQ==' }],
  }
  assert.equal((await fetch(url)).status, 401)
  assert.equal((await fetch(url, { method: 'POST' })).status, 401)
  assert.equal((await post({ report: {} })).status, 400)
  const waiting = call('wait_for_bug', { session: 'dev' })
  assert.deepEqual((await list()).listeners, ['dev'])
  const input = { report, submission: randomUUID() }
  const submitted = await (await post(input)).json()
  assert.equal((await (await post(input)).json()).id, submitted.id)
  assert.equal((await list()).bugs.length, 1)
  assert.equal(dispatchBug(join(dir, 'b'), 'list_bugs', {}).bugs.length, 0)
  const { bug } = await waiting
  assert.deepEqual({ ...bug }, { id: submitted.id, version: 1 })
  assert.deepEqual((await list()).listeners, [])
  const claim = call('claim_bug', { ...bug, session: 'dev' })
  assert.deepEqual(claim.attachments, ['test.log'])
  assert.equal(call('get_bug', { id: bug.id, attachment: 0 }).data, report.attachments[0].data)
  assert.throws(() => call('claim_bug', { ...bug, session: 'other' }))
  assert.equal((await post({ ...bug, report })).status, 409)
  const update = { id: bug.id, version: claim.version, status: 'done', session: 'dev', message: '修复' }
  assert.throws(() => call('update_bug', update))
  assert.throws(() => call('update_bug', { ...update, status: 'working', session: 'other' }))
  const blocked = call('update_bug', { ...update, status: 'blocked', message: '缺少步骤' })
  const edit = { id: bug.id, version: blocked.version, report: { ...report, steps: '提交订单' } }
  assert.equal((await (await post(edit)).json()).status, 'pending')
  assert.equal((await post(edit)).status, 409)
  const retry = call('claim_bug', { id: bug.id, session: 'dev', version: blocked.version + 1 })
  assert.equal(retry.steps, '提交订单')
  const done = { ...update, passed: true, tests: '回归通过', files: ['orders.ts'], commit: '123abcd' }
  assert.throws(() => call('update_bug', done))
  const result = call('update_bug', { ...done, version: retry.version })
  assert.equal((await list()).bugs[0].status, 'done')
  const detail = await (await fetch(url + '/' + bug.id, { headers })).json()
  assert.deepEqual(detail.attachments, report.attachments)
  assert.equal(detail.history.at(-1).commit, done.commit)
  const reopened = await (await post({ id: bug.id, version: result.version, reopen: true })).json()
  assert.equal(reopened.status, 'pending')
  assert.equal(reopened.history.length, 7)
})
