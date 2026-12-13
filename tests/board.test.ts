import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Board } from '../src/board.ts'
import { center, intersects } from '../src/types.ts'
import { execute } from '../src/bridge.ts'
import { cardTitleLines, connect, copies, create, dropMind, expand, quickAdd, removeItems, visibleItems } from '../src/model.ts'
import { anchor, attach, endpoints, indexItems, mindBranchPath, route } from '../src/geometry.ts'
import { asMind, mermaid, toMermaid } from '../src/convert.ts'
import { convertEntity } from '../src/er.ts'
import { searchItems } from '../src/search.ts'
import { parseTable, updateTable } from '../src/table.ts'

const at = { x: 10, y: 10 }
test('ER relations bind after declarations and follow row changes, movement and manual attachment', () => {
  const items = mermaid(`erDiagram
    customers ||--o{ orders : places
    customers["客户"] { bigint id PK }
    orders {
      bigint id PK
      varchar status
      bigint customer_id FK NOT NULL "owner"
      bigint shop_id FK
    }`, at)
  const [customers, orders, link] = items
  assert.equal(customers.cells![0][1], '客户')
  assert.deepEqual(link.a?.cell, [1, 0])
  assert.deepEqual(link.b?.cell, [3, 0])
  const before = endpoints(link, indexItems(items))
  assert.equal(before.b.y, orders.y + 152)
  assert.equal(before.b.x, orders.x)
  assert.deepEqual(attach(items, before.b, 8).cell, [3, 0])
  const moved = updateTable(items, orders, 'row', 'move', 3, 1)
  assert.deepEqual(moved[2].b?.cell, [1, 0])
  moved[1].x = customers.x - 600
  const after = endpoints(moved[2], indexItems(moved))
  assert.equal(after.b.x, moved[1].x + moved[1].w)
  assert.equal(after.b.y, orders.y + 72)
  const exported = toMermaid(items)
  assert.match(exported, /bigint customer_id FK "NOT NULL owner"/)
  assert.equal(toMermaid(mermaid(exported, at)), exported)
})

test('ER preserves cardinality on both ends and avoids guessing between foreign keys', () => {
  for (const left of ['||', '|o', '}o', '}|']) {
    for (const right of ['||', 'o|', 'o{', '|{']) {
      const source = 'erDiagram\n  A\n  B\n  A ' + left + '..' + right + ' B : "links"'
      assert.equal(toMermaid(mermaid(source, at)), source)
    }
  }
  const items = mermaid(`erDiagram
    users { int id PK }
    tasks { int owner FK int reviewer FK }
    users ||--o{ tasks : owns`, at)
  assert.deepEqual(items[2].b?.cell, [0, 0])
  assert.equal(updateTable(items, items[1], 'row', 'delete', 0), items)
  assert.equal(updateTable(items, items[1], 'col', 'insert', 1), items)
})

test('Converting legacy tables upgrades their link only once both endpoints are entities', () => {
  const a = create('table', at, { cells: [['users', ''], ['id PK', 'int']] })
  const b = create('table', at, { cells: [['orders', ''], ['user_id FK', 'int']] })
  const edge = connect({ ...at, id: a.id }, { ...at, id: b.id }, { start: 'bar', end: 'many' })
  const first = convertEntity([a, b, edge], a)
  assert.equal(first[2], edge)
  const converted = convertEntity(first, b)
  assert.deepEqual(converted[2].b?.cell, [1, 0])
  assert.equal(converted[2].end, 'zeroOrMany')
  assert.equal(edge.end, 'many')
})

test('Local edits and MCP transactions share history and reject partial changes', () => {
  const b = new Board()
  b.add(create('note', at, { id: 'note' }), false)
  const result = execute(b, 'draw_diagram', {
    nodes: [
      { id: 'a', type: 'rectangle' },
      { id: 'b', type: 'diamond' },
    ],
    edges: [{ from: 'a', to: 'b' }],
  })
  assert.equal(b.items.length, 4)
  assert.ok(b.index.get('a')!.x < b.index.get('b')!.x)
  const before = b.scene
  assert.throws(() =>
    execute(b, 'batch_edit', {
      items: [{ id: 'tmp', type: 'card' }],
      updates: [{ id: 'missing', changes: { text: 'bad' } }],
    }),
  )
  assert.equal(b.scene, before)
  assert.throws(() =>
    execute(b, 'update_items', { revision: 0, updates: [{ id: 'a', changes: { text: 'bad' } }] }),
  )
  assert.throws(() => execute(b, 'batch_edit', { items: [{ id: 'a', type: 'note' }] }))
  assert.throws(() => execute(b, 'connect', { edges: [{ from: 'a', to: 'missing' }] }))
  assert.equal(result.revision, b.revision)
  b.travel()
  assert.deepEqual(
    b.items.map((i) => i.id),
    ['note'],
  )
  execute(b, 'history', { action: 'redo' })
  assert.equal(b.items.length, 4)
})
test('Quick-add elbows follow the facing edges when rectangles swap positions', () => {
  const source = create('rectangle', { x: 362, y: 348 }, { w: 192, h: 96 })
  const [child, link] = quickAdd(source, 'bottom')
  const index = indexItems([source, child, link])
  const original = route(link, index, 8)
  const initial = { x: child.x, y: child.y }
  Object.assign(child, { x: 458, y: 168 })
  assert.deepEqual(route(link, index, 8), [
    { x: 458, y: 340 }, { x: 458, y: 306 }, { x: 554, y: 306 }, { x: 554, y: 272 },
  ])
  assert.equal(endpoints(link, index).end, 'bottom')
  Object.assign(child, { x: 74, y: 348 })
  assert.equal(endpoints(link, index).start, 'left')
  assert.equal(endpoints(link, index).end, 'right')
  Object.assign(child, initial)
  assert.deepEqual(route(link, index, 8), original)

  const [right, reverse] = quickAdd(source, 'right', true)
  right.x = 74
  const swapped = endpoints(reverse, indexItems([source, right]))
  assert.equal(swapped.start, 'right')
  assert.equal(swapped.end, 'left')
})
test('Connected copies keep their own endpoints and removals only cascade within their subgraph', () => {
  const a = create('rectangle', at)
  const b = create('circle', { x: 500, y: 100 })
  const link = connect({ ...at, id: a.id }, { ...at, id: b.id })
  const copy = copies([a, b, link], [a.id, b.id], { x: 12, y: 12 })
  assert.equal(copy.length, 3)
  assert.equal(copy[2].a!.id, copy[0].id)
  assert.deepEqual(endpoints(copy[2], indexItems(copy)).a, anchor(copy[0], 'right'))
  assert.equal(removeItems([a, b, link, ...copy], [a.id]).length, 4)
  assert.ok(route(link, indexItems([a, b])).length >= 3)
})
test('Board search distinguishes tables by their headers and targets the first matching cell per table', () => {
  const headers = ['状态', '进度', '负责人']
  const tables = headers.map((header) =>
    create('table', at, { cells: parseTable('模块\t' + header + '\n网关\tA\n网关\tB') }),
  )
  const results = searchItems(tables, '网关')
  assert.equal(results.length, 3)
  results.forEach((result, index) => {
    assert.equal(result.item, tables[index])
    assert.deepEqual(result.cell, [1, 0])
    assert.match(result.text, /网关/)
    assert.ok(result.context.includes('表格') && result.context.includes(headers[index]))
  })
  assert.deepEqual(searchItems(tables, '负责人')[0].cell, [0, 1])
  assert.equal(searchItems(tables, 'TABLE')[0].cell, undefined)
  assert.equal(searchItems(tables, '网关 A').length, 3)
})
test('Board search keeps late matches and their column headings in the preview', () => {
  const headers = Array.from({ length: 15 }, (_, i) => '测试列' + i)
  const row = headers.map(() => '内容')
  const table = create('table', at, { cells: [[...headers, '项目说明'], [...row, '转发代理']] })
  const [result] = searchItems([table], '代理')
  assert.deepEqual(result.cell, [1, 15])
  assert.match(result.text, /^….*转发代理/)
  assert.match(result.context, /项目说明/)
})
test('Board search shows the matching card tag or description and its innermost section', () => {
  const outer = create('section', at, { text: '项目', w: 800, h: 600 })
  const inner = create('section', at, { text: '发版' })
  const card = create('card', at, { tags: ['待审核'] })
  const [result] = searchItems([outer, inner, card], '审核')
  assert.equal(result.item, card)
  assert.equal(result.text, '待审核')
  assert.match(result.context, /卡片.*标签.*发版/)
  const named = create('card', at, { text: '清单', tags: ['开发', 'QA'], details: '周五上线' })
  assert.equal(searchItems([named], 'qa')[0].text, 'QA')
  const [description] = searchItems([named], '上线')
  assert.equal(description.text, '周五上线')
  assert.match(description.context, /清单/)
  assert.equal(searchItems([named], '待审核').length, 0)
})
test('Resorting and inserting table rows preserve cell styles and connections', () => {
  const cells = parseTable('|a|b|\n|:-|--:|\n|z|2|\n|d|3|')
  assert.deepEqual(cells, [
    ['a', 'b'],
    ['z', '2'],
    ['d', '3'],
  ])
  assert.deepEqual(parseTable('a,"b,c"\nd,e'), [
    ['a', 'b,c'],
    ['d', 'e'],
  ])
  const table = create('table', at, { cells, formats: { '1,0': { bold: true } } })
  const link = connect({ ...at, id: table.id, cell: [1, 0] }, at)
  const sorted = updateTable([table, link], table, 'row', 'asc', 0, 0)
  assert.equal(sorted[0].formats!['2,0'].bold, true)
  assert.deepEqual(sorted[1].a!.cell, [2, 0])
  const shifted = updateTable(sorted, sorted[0], 'col', 'insert', 0)
  assert.deepEqual(shifted[1].a!.cell, [2, 1])
  assert.equal(shifted[0].cells![2][1], 'z')
})
test('Mind children collapse, follow ancestors, reject cycles and undo cleanly', () => {
  const b = new Board()
  execute(b, 'create_items', {
    items: [
      { type: 'mind', id: 'root' },
      { type: 'mind', parent: 'root', id: 'child' },
      { type: 'mind', parent: 'child', id: 'leaf' },
    ],
  })
  assert.equal(expand(b.items, ['root']).size, 3)
  const before = b.scene
  assert.throws(() => execute(b, 'update_items', { updates: [{ id: 'root', changes: { parent: 'leaf' } }] }))
  assert.equal(b.scene, before)
  b.patch({ collapsed: true }, ['child'])
  assert.equal(visibleItems(b.items).length, 2)
  b.travel()
  assert.equal(b.shown.length, 3)
})
test('Flipping a third-level mind node keeps the root clear and round-trips through history', () => {
  const b = new Board()
  const root = create('mind', { x: 384, y: 339 }, { text: '本周计划', w: 148 })
  b.add(root, false)
  b.branch(root, 'child')
  b.patch({ text: '开发', w: 100 })
  const parent = b.current!
  b.branch(parent, 'child')
  b.patch({ text: '验收', w: 100 })
  const before = b.scene
  const flip = () => b.patch({ flip: !b.current!.flip })
  flip()
  const after = b.scene
  const leaf = b.current!
  const moved = b.index.get(parent.id)!
  assert.equal(leaf.parent, parent.id)
  assert.deepEqual(center(b.index.get(root.id)!), center(root))
  assert.ok(!intersects(root, leaf))
  assert.ok(leaf.x + leaf.w < moved.x)
  assert.ok(leaf.y > moved.y + moved.h)
  assert.equal(mindBranchPath(root, moved), 'M532 375 C580 375 580 345 628 345 H824')
  assert.equal(mindBranchPath(moved, leaf), 'M874 366 Q874 405 728 405')
  b.travel()
  assert.equal(b.scene, before)
  b.travel(false)
  assert.equal(b.scene, after)
  flip()
  assert.deepEqual(b.items.map(center), before.items.map(center))
  flip()
  assert.deepEqual(b.scene, after)
})
test('Nested mind flips leave room for siblings on either side and release space on collapse', () => {
  const items = asMind(`Plan
  Build
    Review
      Test
        Report
      Publish
    Docs
  Design`, at)
  const [root, build, review, check] = items
  for (const left of [true, false]) {
    const b = new Board()
    b.commit(items, 'Plan')
    b.patch({ flip: left }, [build.id])
    b.patch({ flip: !left }, [review.id])
    b.patch({ flip: left, w: 240, h: 96 }, [check.id])
    const expanded = b.items
    for (const [k, item] of expanded.entries()) {
      for (const other of expanded.slice(k + 1))
        assert.ok(!intersects(item, other), item.text + ' overlaps ' + other.text)
      if (item.parent) {
        const parent = b.index.get(item.parent)!
        assert.ok(item.flip ? item.x + item.w < parent.x : item.x > parent.x + parent.w)
      }
    }
    const buildOffset = () => Math.abs(b.index.get(build.id)!.x - root.x)
    const expandedOffset = buildOffset()
    b.patch({ collapsed: true }, [review.id])
    assert.ok(buildOffset() < expandedOffset)
    b.patch({ collapsed: false }, [review.id])
    assert.deepEqual(b.shown.map(center), expanded.map(center))
  }
})
test('Mermaid flowcharts, labels, sequence messages and stacks become editable objects', () => {
  const items = mermaid('flowchart LR\nA([Start]) --> B{Valid?}\nB -->|Yes| C[(Database)]', at)
  assert.deepEqual(
    items.map((i) => i.type),
    ['pill', 'diamond', 'cylinder', 'connector', 'connector'],
  )
  assert.equal(items.at(-1)?.text, 'Yes')
  assert.deepEqual(
    mermaid(toMermaid(items), at).map((i) => i.text),
    items.map((i) => i.text),
  )
  const sequence = mermaid('sequenceDiagram\nA->>B: one\nB-->>A: two', at)
  const index = indexItems(sequence)
  assert.ok(endpoints(sequence[2], index).a.y < endpoints(sequence[3], index).a.y)
  const cards = mermaid('kanban\n  todo[Todo]\n    a[Try it]', at)
  assert.equal(cards[1].parent, cards[0].id)
})
test('Zoom around a fixed pointer keeps its canvas coordinate', () => {
  const b = new Board()
  const point = { x: 45, y: 200 }
  b.zoom(1.75, point)
  assert.deepEqual(b.world(point), point)
})

test('Auto layout keeps the selected notes in view without fitting unrelated content', () => {
  const b = new Board()
  b.width = 1456
  b.height = 830
  const notes = ['沟通', '排期', '设计', '交付'].map((text, k) =>
    create('note', { x: 720 + k * 312, y: 420 }, { text }),
  )
  const ids = notes.map((note) => note.id)
  const other = create('note', { x: 10000, y: 420 })
  b.commit([...notes, other], 'Paste', ids)
  b.fit(notes)

  b.arrange('auto')

  assert.deepEqual(b.selection, ids)
  const box = b.box
  const topLeft = b.screen(box)
  const bottomRight = b.screen({ x: box.x + box.w, y: box.y + box.h })
  assert.ok(topLeft.x >= 0 && topLeft.y >= 0)
  assert.ok(bottomRight.x <= b.width && bottomRight.y <= b.height)
  assert.ok(b.screen(other).x > b.width)
})

test('Auto layout preserves pan and zoom when the result fits near the canvas edge', () => {
  const b = new Board()
  b.width = 1456
  b.height = 830
  const notes = [720, 1032].map((x) => create('note', { x, y: 420 }))
  b.commit(notes, 'Paste', notes.map((note) => note.id))
  b.fit(notes)
  b.zoom(1)
  const before = { ...b.view }

  b.arrange('auto')

  assert.deepEqual(b.view, before)
})

test('Instances follow source edits and preserve local text until reset', () => {
  const b = new Board()
  b.add(create('button', at, { id: 'source' }), false)
  b.component()
  b.duplicate()
  const copy = b.current!.id
  b.patch({ text: 'Local' })
  b.patch({ text: 'Global', fill: '#dddddd' }, ['source'])
  assert.equal(b.current!.text, 'Local')
  assert.equal(b.current!.fill, '#dddddd')
  b.resetInstances()
  assert.equal(b.current!.text, 'Global')
  b.select(['source'])
  b.delete()
  assert.equal(b.index.get(copy)!.instance, undefined)
  b.travel()
  assert.equal(b.index.get(copy)!.instance, 'source')
})
test('Drop moves a complete mind branch, rejects descendant targets and retains links to collapsed roots', () => {
  const root = create('mind', at),
    child = create('mind', at, { parent: root.id }),
    leaf = create('mind', at, { parent: child.id })
  const second = create('mind', { x: 600, y: 20 })
  const link = connect({ ...at, id: second.id }, at)
  const before = [root, child, leaf, second, link]
  assert.equal(dropMind(before, child.id, leaf.id), before)
  const after = dropMind(before, child.id, second.id)
  assert.equal(after.find((i) => i.id === child.id)?.parent, second.id)
  assert.ok(after.find((i) => i.id === leaf.id)!.x < after.find((i) => i.id === child.id)!.x)
  assert.deepEqual(
    visibleItems(after.map((i) => (i.id === second.id ? { ...i, collapsed: true } : i))).map((i) => i.id),
    [root.id, second.id, link.id],
  )
})
test('Aligned elbows can bend away from the straight line, and self edges have a visible loop', () => {
  const box = create('rectangle', at)
  const link = connect({ x: 0, y: 0 }, { x: 400, y: 0 }, { bend: { x: 200, y: 96 } })
  assert.ok(route(link, new Map()).some((p) => p.y === 96))
  const end = { ...at, id: box.id }
  assert.ok(route(connect(end, end), indexItems([box])).some((p) => p.x > box.x + box.w))
})
test('Range edits clear just selected cells and undo in one step', () => {
  const b = new Board()
  b.add(
    create('table', at, {
      cells: [
        ['1', '2', '3'],
        ['4', '5', '6'],
      ],
    }),
    false,
  )
  b.cell = [1, 2]
  b.rangeEnd = [0, 1]
  b.clearCells()
  assert.deepEqual(b.current!.cells, [
    ['1', '', ''],
    ['4', '', ''],
  ])
  b.travel()
  assert.equal(b.current!.cells![1][2], '6')
  assert.equal(b.range, undefined)
})
test('Sequence activations and quoted Mermaid labels survive parsing', () => {
  const seq = mermaid('sequenceDiagram\nUser->>+App: Request\nApp-->>-User: Reply', at)
  const actor = seq.find((i) => i.text === 'App')
  assert.equal(actor?.activations?.length, 1)
  assert.equal(actor?.activations?.[0].height, 72)
  assert.equal(seq.filter((n) => n.type === 'sequence').length, 2)
  const node = create('rectangle', at, { text: 'Message "A"; ready' })
  assert.equal(mermaid(toMermaid([node]), at)[0].text, node.text)
})
test('Table metadata follows reordering, then clears together with an edited range', () => {
  const board = new Board()
  const table = create('table', at, {
    cells: [
      ['A', 'B'],
      ['C', 'D'],
    ],
    cellHtml: { '0,0': '<b>A</b>' },
    cellImages: { '0,0': 'blob:preview' },
  })
  board.add(table, false)
  board.commit(updateTable(board.items, table, 'row', 'move', 0, 1), 'Move row')
  assert.equal(board.current!.cellImages?.['1,0'], 'blob:preview')
  assert.equal(board.current!.cellHtml?.['1,0'], '<b>A</b>')
  board.cell = [1, 0]
  board.clearCells()
  assert.deepEqual(board.current!.cellImages, {})
  assert.deepEqual(board.current!.cellHtml, {})
  assert.equal(board.current!.cells![0][0], 'C')
})
test('Slide wrapping, skipping and exiting presentation preserve the original view', () => {
  const board = new Board()
  board.add(create('button', at), false)
  board.wrapSection()
  const wrapped = board.current!
  board.add(create('section', at, { skipSlide: true }), false)
  const view = board.view
  board.present()
  assert.deepEqual(board.presentingSlides, [wrapped])
  assert.notDeepEqual(board.view, view)
  board.present(-1)
  assert.deepEqual(board.view, view)
})
test('Card detail edits track unsaved changes and reflow the stack in one undo step', () => {
  const b = new Board()
  const stack = create('stack', at, { h: 240 })
  b.add(stack, false)
  b.addCard(stack)
  const first = b.current!.id
  b.addCard(stack)
  const second = b.current!.id
  b.select([first])
  b.patch({ checked: true })
  const before = b.scene
  b.toggle('card')
  b.changeCard({ details: '草稿' })
  assert.equal(b.edit?.dirty, true)
  b.changeCard({ details: '' })
  assert.equal(b.edit?.dirty, false)
  b.finishCard()
  assert.equal(b.scene, before)

  const text = '卡片长标题'.repeat(8)
  b.toggle('card')
  b.changeCard({ text, details: '保留描述', tags: '设计，评审, , 本周' })
  assert.equal(b.scene, before)
  b.finishCard()
  const card = b.index.get(first)!
  assert.equal(b.edit, undefined)
  assert.equal(card.text, text)
  assert.equal(card.details, '保留描述')
  assert.deepEqual(card.tags, ['设计', '评审', '本周'])
  assert.equal(card.checked, true)
  assert.equal(card.w, 216)
  assert.equal(cardTitleLines(card), 5)
  assert.equal(cardTitleLines({ ...card, h: 112 }), 1)
  const next = b.index.get(second)!
  assert.equal(next.y, card.y + card.h + 12)
  assert.ok(b.index.get(stack.id)!.h >= next.y - stack.y + next.h + 48)
  b.travel()
  assert.equal(b.scene, before)
})

test('Repeated diagram commands keep the previous graph clear and update old card stacks', () => {
  const b = new Board()
  const args = { nodes: [{ id: 'one', type: 'rectangle' as const }] }
  execute(b, 'draw_diagram', args)
  execute(b, 'draw_diagram', { nodes: [{ id: 'two', type: 'rectangle' }] })
  assert.ok(b.index.get('two')!.y > b.index.get('one')!.y + b.index.get('one')!.h)
  execute(b, 'create_items', {
    items: [
      { id: 'stack', type: 'stack' },
      { id: 'a', type: 'card', parent: 'stack' },
      { id: 'b', type: 'card', parent: 'stack' },
    ],
  })
  const first = b.index.get('a')!.y
  execute(b, 'delete_items', { ids: ['a'] })
  assert.equal(b.index.get('b')!.y, first)
})

test('Theme follows the system until a manual choice and restores both choices on reload', t => {
  const system = Object.assign(new EventTarget(), { matches: false })
  const storage = new Map<string, string>()
  const browser = {
    matchMedia: () => system,
    localStorage: { getItem: storage.get.bind(storage), setItem: storage.set.bind(storage) },
  }
  for (const [name, value] of Object.entries(browser)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { value, configurable: true })
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous)
      else Reflect.deleteProperty(globalThis, name)
    })
  }
  function load() {
    const board = new Board()
    board.watchTheme()
    return board
  }

  const first = load()
  assert.equal(first.light, false)
  const before = first.snapshot()
  system.matches = true
  system.dispatchEvent(new Event('change'))
  assert.notEqual(first.snapshot(), before)
  assert.equal(first.light, true)
  assert.equal(storage.size, 0)

  first.light = false
  assert.equal(first.light, false)
  const dark = load()
  assert.equal(dark.light, false)
  dark.light = true
  system.matches = false
  system.dispatchEvent(new Event('change'))
  assert.equal(dark.light, true)
  assert.equal(load().light, true)
})
