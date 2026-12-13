import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import express from 'express'
import { workspaceRoutes } from '../workspaces.mjs'
import { bugTools, dispatchBug } from '../bugs.mjs'
import { statusHistory, type Activity } from '../src/bugs.ts'

async function fixture(t: import('node:test').TestContext) {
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
  return { folder, url, headers, post, list, call }
}

test('New and edited bugs accept a title, description or attachment alone and reject empty submissions', async (t) => {
  const { url, headers } = await fixture(t)
  const save = (report: object, bug?: { id: number; version: number }) =>
    fetch(url + '/boards/1', {
      method: 'POST',
      headers,
      body: JSON.stringify({ report, id: bug?.id, version: bug?.version }),
    })
  assert.equal((await save({ description: '   ' })).status, 400)
  const titleOnly = await (await save({ title: '页面异常' })).json()
  assert.equal(titleOnly.title, '页面异常')
  assert.equal(titleOnly.description, '')
  const attachments = [{ name: '截图.png', data: 'data:image/png;base64,YQ==' }]
  const imageOnly = await (await save({ attachments })).json()
  assert.equal(imageOnly.title, '截图.png')
  assert.equal(imageOnly.description, '')
  const detail = await (await fetch(url + '/boards/1/' + imageOnly.id, { headers })).json()
  assert.deepEqual(detail.attachments, attachments)
  const description = '打开订单\n  页面空白'
  const bug = await (await save({ description })).json()
  assert.equal(bug.title, '打开订单 页面空白')
  assert.equal(bug.description, description)
  assert.equal(bug.reporter, '匿名')
  assert.equal(bug.priority, 'P1')
  const long = '长'.repeat(159) + '💡详情'
  const custom = await (await save({ description: long, reporter: '小林', priority: 'P0' })).json()
  assert.equal(custom.title, '长'.repeat(159))
  assert.equal(custom.description, long)
  assert.equal(custom.reporter, '小林')
  assert.equal(custom.priority, 'P0')
  const updated = await (await save({ description }, custom)).json()
  assert.equal(updated.priority, 'P0')

  assert.equal((await save({ description: '   ' }, titleOnly)).status, 400)
  const edited = await (await save({ description }, titleOnly)).json()
  assert.equal(edited.id, titleOnly.id)
  assert.equal(edited.title, bug.title)
  assert.equal((await save({ attachments }, titleOnly)).status, 409)
  const withImage = await (await save({ attachments }, edited)).json()
  assert.equal(withImage.title, imageOnly.title)
})

test('Retrying a submission with its default priority explicitly set returns the same bug', async (t) => {
  const { post } = await fixture(t)
  const submission = randomUUID()
  const report = { title: '页面异常' }
  const bug = await (await post({ submission, report })).json()
  const retry = await (await post({ submission, report: { ...report, priority: 'P1' } })).json()
  assert.equal(retry.id, bug.id)
})

test('Card previews load the first image only through the authenticated board route', async (t) => {
  const { url, headers, post, list } = await fixture(t)
  const log = { name: 'trace.log', data: 'data:text/plain;base64,YQ==' }
  const image = { name: 'shot.webp', data: 'data:image/webp;base64,Yg==' }
  const textOnly = await (await post({ report: { attachments: [log] } })).json()
  const bug = await (await post({ report: { attachments: [log, image, image] } })).json()
  const [summary] = (await list()).bugs
  assert.equal(summary.attachmentCount, 3)
  assert.equal('attachments' in summary, false)
  const preview = url + '/boards/1/' + bug.id + '/preview'
  assert.equal((await fetch(preview)).status, 401)
  assert.equal((await fetch(url + '/boards/2/' + bug.id + '/preview', { headers })).status, 404)
  assert.equal((await fetch(url + '/boards/1/' + textOnly.id + '/preview', { headers })).status, 204)
  const response = await fetch(preview, { headers })
  assert.equal(response.headers.get('Content-Type'), 'image/webp')
  assert.equal(await response.text(), 'b')
})

test('Board search matches descriptions and cURL without sending full reports in summaries', async (t) => {
  const { url, headers, post, list } = await fixture(t)
  const report = {
    title: '测试接口查询',
    reporter: 'LinQA',
    description: '仅描述中提及紫罗兰',
    request: 'curl https://example.test/checkOrder',
    response: 'not searchable',
  }
  const bug = await (await post({ report })).json()
  const legacy = await (await post({ report: { title: '旧版', endpoint: '/v1/oldApi' } })).json()
  const boards = url + '/boards'
  const send = (path: string, body: object) =>
    fetch(path, { method: 'POST', headers, body: JSON.stringify(body) })
  const other = await (await send(boards, { name: '其他看板' })).json()
  assert.equal((await send(boards + '/' + other.id, { report })).status, 200)
  const search = boards + '/1/search'
  const summaries = (await list()).bugs.filter((item) => item.board === 1)
  const cases: [string, number[]][] = [
    [' checkorder ', [bug.id]],
    ['紫罗兰', [bug.id]],
    ['接口查询', [bug.id]],
    ['linqa', [bug.id]],
    ['BUG-' + bug.id, [bug.id]],
    ['#' + bug.id, [bug.id]],
    ['oldApi', [legacy.id]],
    ['not searchable', []],
  ]
  for (const [term, expected] of cases) {
    const { bugs } = await (await send(search, { term })).json()
    assert.deepEqual(bugs.filter((item) => item.matches).map((item) => item.id), expected, term)
    assert.deepEqual(bugs.map(({ matches, ...summary }) => summary), summaries)
  }
  assert.equal('request' in summaries[0], false)
  assert.equal('description' in summaries[0], false)
  assert.equal((await send(search, { term: 1 })).status, 400)
})

test('Only a standalone #number searches by exact issue ID', async (t) => {
  const { url, headers, post } = await fixture(t)
  await post({ report: { title: '目标' } })
  await post({ report: { title: '关联 BUG-1', description: '参见 #1' } })
  for (let id = 3; id <= 10; id++) await post({ report: { title: '其他问题' } })

  async function matches(term: string) {
    const response = await fetch(url + '/boards/1/search', {
      method: 'POST', headers, body: JSON.stringify({ term }),
    })
    const { bugs } = await response.json()
    return bugs.filter(bug => bug.matches).map(bug => bug.id)
  }
  assert.deepEqual(await matches(' #1 '), [1])
  assert.deepEqual(await matches('#10'), [10])
  assert.deepEqual(await matches('#0'), [])
  assert.deepEqual(await matches('BUG-1'), [10, 2, 1])
  assert.deepEqual(await matches('参见 #1'), [2])
})

test('Bug queue isolates projects and rejects stale reports, competing claims and unverified completions', async (t) => {
  const { folder, url, headers, post, list, call } = await fixture(t)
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
  assert.equal(dispatchBug(join(folder, '..', 'b'), 'list_bugs', {}).bugs.length, 0)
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

test('Repair timeline shows only state changes while the board keeps the latest progress', async (t) => {
  const { post, call, list } = await fixture(t)
  const report = { title: '订单', reporter: 'QA', priority: 'P2' }
  const { id, version } = await (await post({ report })).json()
  const edited = await (await post({ id, version, report: { ...report, title: '下单失败' } })).json()
  const worker = { id, session: 'dev' }
  const claim = call('claim_bug', { ...worker, version: edited.version })
  const progress = call('update_bug', {
    ...worker, version: claim.version, status: 'working', message: '正在回归', tests: '单测通过',
  })
  assert.equal((await list()).bugs[0].message, '正在回归')
  const done = call('update_bug', {
    ...worker, version: progress.version, status: 'done', message: '已修复', tests: '回归通过', passed: true,
  })
  assert.deepEqual(done.history.map((item: Activity) => item.status), [
    'pending', 'pending', 'working', 'working', 'done',
  ])
  assert.deepEqual(statusHistory(done), [done.history[0], done.history[2], done.history[4]])
})

test('Legacy repair timelines preserve follow-ups, retries and fixes but skip routine progress', () => {
  const session = 'dev'
  const history: Activity[] = [
    { time: 1, message: 'QA 提交了问题' },
    { time: 2, message: 'QA 更新了问题，等待核查' },
    { time: 3, session, message: '已领取，正在核查' },
    { time: 4, session, message: '复现中' },
    { time: 5, session, message: '缺少步骤' },
    { time: 6, message: 'QA 更新了问题，等待核查' },
    { time: 7, session, message: '已领取，正在核查' },
    { time: 8, session, message: '复现中' },
    { time: 9, message: '重新打开，等待核查' },
    { time: 10, session, message: '已领取，正在核查' },
    { time: 11, session, message: '已修复', tests: '通过' },
    { time: 12, message: '重新打开，等待核查' },
  ]
  assert.deepEqual(statusHistory({ history: history.slice(0, 4), status: 'working' }).map(a => a.time), [1, 3])
  assert.deepEqual(statusHistory({ history: history.slice(0, 5), status: 'blocked' }).map(a => a.time), [1, 3, 5])
  assert.deepEqual(statusHistory({ history, status: 'pending' }).map(a => a.time), [1, 3, 5, 6, 7, 9, 10, 11, 12])
  const archived = statusHistory({ history: history.slice(0, 11), status: 'archived' })
  assert.deepEqual(archived.map(item => item.status), [
    'pending', 'working', 'blocked', 'pending', 'working', 'pending', 'working', 'done',
  ])
  assert.equal(archived.at(-1)?.tests, '通过')
  assert.ok(history.every(item => !item.status))
})

test('A repair branch follows the current claim through progress and completion, then resets on reopen', async (t) => {
  const { call, post, list } = await fixture(t)
  const bug = await (await post({ report: { title: '示例问题' } })).json()
  const worker = { id: bug.id, board: 1, session: 'dev' }
  const claim = call('claim_bug', { ...worker, version: bug.version })
  const branch = 'codex/fix-orders'
  const field = bugTools.update_bug[1].branch
  assert.equal(field.parse(' ' + branch + ' '), branch)
  assert.equal(field.safeParse('   ').success, false)
  const progress = call('update_bug', {
    ...worker, version: claim.version, branch, status: 'working', message: '正在处理',
  })
  assert.equal(progress.history.at(-1).branch, branch)
  assert.equal((await list()).bugs[0].branch, branch)
  const done = call('update_bug', {
    ...worker, version: progress.version, status: 'done', message: '修复', tests: '回归通过', passed: true,
  })
  assert.equal(done.branch, branch)
  assert.equal(call('list_bugs', { board: 1 }).bugs[0].branch, branch)
  assert.equal((await list()).bugs[0].branch, branch)
  const reopened = await (await post({ id: bug.id, version: done.version, reopen: true })).json()
  assert.equal((await list()).bugs[0].branch, null)
  const retry = call('claim_bug', { ...worker, version: reopened.version })
  const blocked = call('update_bug', {
    ...worker, version: retry.version, status: 'blocked', message: '需要更多信息',
  })
  assert.equal(blocked.branch, null)
  assert.deepEqual(blocked.history.slice(0, done.history.length), done.history)
})

test('Main-thread notices are scoped, deduplicated and separate from the repair queue', async (t) => {
  const { url, headers, call, post } = await fixture(t)
  async function complete(title: string) {
    const bug = await (await post({ report: { title } })).json()
    const worker = { board: 1, id: bug.id, session: 'dev' }
    const claim = call('claim_bug', { ...worker, version: bug.version })
    const done = call('update_bug', {
      ...worker, version: claim.version, status: 'done', message: '修复', passed: true, tests: 'OK',
    })
    return { id: done.id, version: done.version }
  }
  const send = (path: string, input: object) =>
    fetch(url + '/boards' + path, { method: 'POST', headers, body: JSON.stringify(input) })
  const notify = (action: string, bugs: object[]) => send('/1/notices', { action, bugs })
  const first = await complete('first')
  const second = await complete('second')
  const pending = await (await post({ report: { title: 'pending' } })).json()
  const other = await (await send('', { name: 'other' })).json()
  const listener = { session: 'main', board: 1, notices: true }
  const before = call('get_bug', first)
  assert.equal((await notify('other', [first])).status, 400)
  assert.equal((await notify('merge', [])).status, 400)
  assert.equal((await notify('merge', [first, first])).status, 400)
  assert.equal((await notify('merge', [first, { id: pending.id, version: pending.version }])).status, 409)
  assert.equal((await notify('merge', [{ ...first, version: 1 }])).status, 409)
  assert.equal((await send('/' + other.id + '/notices', { action: 'merge', bugs: [first] })).status, 409)
  assert.equal((await notify('merge', [second, first])).status, 204)
  assert.equal((await notify('merge', [first, second])).status, 204)
  assert.equal((await notify('deploy', [second])).status, 204)
  assert.equal((await call('wait_for_bug', { board: 1, session: 'legacy' })).bug.id, pending.id)
  const { notice } = await call('wait_for_bug', listener)
  assert.equal(notice.message, '#1、#2 可以合并了')
  assert.deepEqual(notice.bugs, [first, second])
  assert.throws(() => call('ack_bug_notice', { board: other.id, id: notice.id }))
  assert.deepEqual((await call('wait_for_bug', listener)).notice, notice)
  const ack = { board: 1, id: notice.id }
  assert.ok(call('ack_bug_notice', ack).acknowledged)
  assert.throws(() => call('ack_bug_notice', ack))
  const next = await call('wait_for_bug', listener)
  assert.equal(next.notice.message, '#2 可以部署了')
  call('ack_bug_notice', { board: 1, id: next.notice.id })
  assert.equal((await call('wait_for_bug', listener)).bug.id, pending.id)
  assert.deepEqual(call('get_bug', first), before)
})

test('Archiving is atomic, board-scoped and reversible without losing repairs or attachments', async (t) => {
  const { url, headers, call, list } = await fixture(t)
  const boards = url + '/boards'
  const scope = boards + '/1'
  const send = (path: string, body: object) =>
    fetch(path, { method: 'POST', headers, body: JSON.stringify(body) })
  const archive = (bugs: object[], archived = true) => send(scope + '/archive', { bugs, archived })
  const attachments = [{ name: 'test.log', data: 'data:text/plain;base64,YQ==' }]
  const report = { title: '支付失败', description: '重复扣款', attachments }
  const complete = async (board: number) => {
    const bug = await (await send(boards + '/' + board, { report })).json()
    const worker = { board, id: bug.id, session: 'dev' }
    const claim = call('claim_bug', { ...worker, version: bug.version })
    const done = call('update_bug', {
      ...worker, version: claim.version, status: 'done', message: '修复', passed: true, tests: '回归通过',
    })
    return { id: done.id, version: done.version }
  }
  const first = await complete(1)
  const second = await complete(1)
  const otherBoard = await (await send(boards, { name: '其他看板' })).json()
  const other = await complete(otherBoard.id)
  const pending = await (await send(scope, { report })).json()
  const before = call('get_bug', first)
  assert.equal((await fetch(scope + '/archive', { method: 'POST' })).status, 401)
  assert.equal((await archive([])).status, 400)
  assert.equal((await archive([{ id: pending.id, version: pending.version }])).status, 409)
  assert.equal((await archive([first, other])).status, 409)
  assert.equal((await archive([first, { ...second, version: second.version - 1 }])).status, 409)
  assert.deepEqual(call('get_bug', first), before)
  assert.equal((await archive([first, second])).status, 204)
  assert.equal((await archive([first])).status, 409)
  assert.deepEqual((await list()).bugs.map((b) => b.id), [pending.id, other.id])
  assert.deepEqual(call('list_bugs', { board: 1 }).bugs.map((b) => b.id), [pending.id])
  assert.deepEqual(call('list_bugs', { status: 'archived' }).bugs.map((b) => b.id), [second.id, first.id])
  const search = async (archived: boolean) =>
    (await send(scope + '/search', { term: '扣款', archived })).json()
  assert.deepEqual((await search(false)).bugs.map((b) => b.id), [pending.id])
  assert.deepEqual((await search(true)).bugs.filter((b) => b.matches).map((b) => b.id), [second.id, first.id])
  const detail = await (await fetch(scope + '/' + first.id, { headers })).json()
  assert.equal(detail.version, first.version + 1)
  assert.deepEqual(detail.history, before.history)
  assert.deepEqual(detail.attachments, attachments)
  assert.equal((await archive([{ id: first.id, version: detail.version }], false)).status, 204)
  assert.deepEqual(call('get_bug', first), { ...before, version: first.version + 2 })
  assert.deepEqual(call('list_bugs', { board: 1, status: 'done' }).bugs.map((b) => b.id), [first.id])
  call('claim_bug', { board: 1, id: pending.id, version: pending.version, session: 'dev' })
  const archived = await search(true)
  assert.deepEqual(archived.claimed, ['dev'])
  assert.deepEqual(archived.workingBugs, [{ id: pending.id, session: 'dev' }])
  assert.deepEqual((await search(false)).claimed, ['dev'])
})

test('Deleting a pending bug requires its current version and removes it from the queue', async (t) => {
  const { url, headers, post, list } = await fixture(t)
  const report = { title: '重复提交', reporter: 'QA', priority: 'P2' }
  const bug = await (await post({ report })).json()
  const path = url + '/boards/1/' + bug.id
  const remove = (version: number) =>
    fetch(path, { method: 'DELETE', headers, body: JSON.stringify({ version }) })
  const edit = { id: bug.id, version: bug.version, report: { ...report, title: '已修改' } }
  const edited = await (await post(edit)).json()
  assert.equal(edited.status, 'pending')
  assert.equal((await remove(bug.version)).status, 409)
  assert.equal((await remove(edited.version)).status, 204)
  assert.deepEqual((await list()).bugs, [])
  assert.equal((await fetch(path, { headers })).status, 404)
})

test('Deletion rejects working bugs and checks board and version for blocked bugs', async (t) => {
  const { url, headers, call } = await fixture(t)
  const scope = url + '/boards/1'
  const report = { title: '重复问题', attachments: [{ name: 'test.log', data: 'data:text/plain;base64,YQ==' }] }
  const create = async () =>
    (await fetch(scope, { method: 'POST', headers, body: JSON.stringify({ report }) })).json()
  const bug = await create()
  const other = await create()
  const path = scope + '/' + bug.id
  const remove = (version: number) =>
    fetch(path, { method: 'DELETE', headers, body: JSON.stringify({ version }) })
  const worker = { board: 1, id: bug.id, session: 'dev' }
  const claim = call('claim_bug', { ...worker, version: bug.version })
  assert.equal((await remove(bug.version)).status, 409)
  assert.equal((await remove(claim.version)).status, 409)
  const blocked = call('update_bug', { ...worker, version: claim.version, status: 'blocked', message: '缺少步骤' })
  const request = { method: 'DELETE', headers, body: JSON.stringify({ version: blocked.version }) }
  assert.equal((await fetch(path, { method: 'DELETE' })).status, 401)
  assert.equal((await fetch(path, { method: 'DELETE', headers })).status, 400)
  assert.equal((await fetch(url + '/boards/2/' + bug.id, request)).status, 404)
  assert.equal((await remove(claim.version)).status, 409)
  assert.deepEqual((await (await fetch(path, { headers })).json()).attachments, report.attachments)
  assert.equal((await remove(blocked.version)).status, 204)
  assert.equal((await remove(blocked.version)).status, 404)
  assert.equal((await fetch(path, { headers })).status, 404)
  assert.throws(() => call('get_bug', { board: 1, id: bug.id, attachment: 0 }))
  assert.deepEqual(call('list_bugs', { board: 1 }).bugs.map((item) => item.id), [other.id])
})

test('Renaming a bug board preserves its ID, reports, attachments and current claim', async (t) => {
  const { url, headers, call } = await fixture(t)
  const boards = url + '/boards'
  const scope = boards + '/1'
  const rename = (name: string) =>
    fetch(scope, { method: 'PATCH', headers, body: JSON.stringify({ name }) })
  const report = { title: '订单', attachments: [{ name: 'test.log', data: 'data:text/plain;base64,YQ==' }] }
  const bug = await (await fetch(scope, { method: 'POST', headers, body: JSON.stringify({ report }) })).json()
  const claim = call('claim_bug', { board: 1, id: bug.id, version: bug.version, session: 'dev' })
  const other = await (await fetch(boards, { method: 'POST', headers, body: JSON.stringify({ name: '支付' }) })).json()

  assert.equal((await fetch(scope, { method: 'PATCH' })).status, 401)
  assert.equal((await rename('  ')).status, 400)
  assert.equal((await rename('长'.repeat(81))).status, 400)
  assert.equal((await rename(' 支付 ')).status, 409)
  const renamed = { id: 1, name: '订单回归' }
  assert.deepEqual(await (await rename(' 订单回归 ')).json(), renamed)
  assert.deepEqual(await (await rename(renamed.name)).json(), renamed)
  assert.deepEqual(await (await fetch(boards, { headers })).json(), [renamed, other])
  const detail = await (await fetch(scope + '/' + bug.id, { headers })).json()
  assert.deepEqual(detail.attachments, report.attachments)
  assert.deepEqual(call('get_bug', { board: 1, id: bug.id }), claim)
  await fetch(scope, { method: 'DELETE', headers })
  assert.equal((await rename('已删除')).status, 404)
})

test('Project boards migrate existing reports and isolate web and MCP operations, including deletion', async (t) => {
  const { folder, url, headers, call, list } = await fixture(t)
  const report = { title: '支付失败', reporter: '小林', priority: 'P1' }
  const old = new DatabaseSync(join(folder, '.bugs.sqlite'))
  old.exec(`CREATE TABLE bugs(id INTEGER PRIMARY KEY,version INTEGER,created INTEGER,status TEXT,
    session TEXT,report TEXT,history TEXT,attachments TEXT,submission TEXT UNIQUE)`)
  old
    .prepare("INSERT INTO bugs VALUES(9,4,1,'pending',NULL,?,?,?,NULL)")
    .run(
      JSON.stringify(report),
      '[{"message":"已提交"}]',
      '[{"name":"test.log","data":"data:text/plain;base64,YQ=="}]',
    )
  old.close()
  const boards = url + '/boards'
  const send = (path: string, input: object) =>
    fetch(path, { method: 'POST', headers, body: JSON.stringify(input) })
  const original = await (await fetch(boards, { headers })).json()
  assert.deepEqual(original, [{ id: 1, name: '默认看板' }])
  const migrated = await (await fetch(boards + '/1/9', { headers })).json()
  assert.equal(migrated.history[0].message, '已提交')
  assert.equal(migrated.attachments[0].name, 'test.log')
  assert.equal(migrated.version, 4)
  const board = await (await send(boards, { name: '支付专项' })).json()
  assert.equal((await send(boards, { name: '支付专项' })).status, 409)
  const scope = boards + '/' + board.id
  const bug = await (await send(scope, { report })).json()
  assert.equal(bug.board, board.id)
  assert.equal(call('list_bug_boards', {}).boards.length, 2)
  assert.equal((await list()).bugs.length, 2)
  assert.equal(call('list_bugs', { board: 1 }).bugs.length, 1)
  assert.equal((await fetch(scope + '/9', { headers })).status, 404)
  assert.equal((await send(scope, { report, id: 9, version: 4 })).status, 404)
  assert.throws(() => call('claim_bug', { id: 9, version: 4, session: 'dev', board: board.id }))
  const next = await call('wait_for_bug', { session: 'dev', board: board.id })
  assert.equal(next.bug.id, bug.id)
  assert.equal((await fetch(scope, { method: 'DELETE' })).status, 401)
  assert.equal((await fetch(scope, { headers, method: 'DELETE' })).status, 204)
  assert.equal((await fetch(scope, { headers })).status, 404)
  assert.throws(() => call('get_bug', { id: bug.id }))
  const another = await (await send(boards + '/1', { report })).json()
  assert.ok(another.id > bug.id)
  assert.equal((await list()).bugs.length, 2)
  assert.equal((await fetch(boards + '/1', { headers, method: 'DELETE' })).status, 204)
  assert.equal(call('list_bug_boards', {}).boards.length, 0)
  assert.ok((await (await send(boards, { name: '支付专项' })).json()).id > board.id)
})
