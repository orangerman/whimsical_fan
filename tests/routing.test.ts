import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Board } from '../src/board.ts'
import { anchor, endpoints, indexItems, normal, route, sides } from '../src/geometry.ts'
import { connect, create, quickAdd } from '../src/model.ts'
import type { Box, Point, Side } from '../src/types.ts'

const rect = (x: number, y: number, w = 144, h = 84) => create('rectangle', { x, y }, { w, h })

function checkPath(points: Point[], boxes: Box[]) {
  for (const [i, b] of points.slice(1).entries()) {
    const a = points[i]
    assert.ok(a.x === b.x || a.y === b.y, 'diagonal segment')
    for (const box of boxes) {
      const clear = Math.max(a.x, b.x) <= box.x || Math.min(a.x, b.x) >= box.x + box.w ||
        Math.max(a.y, b.y) <= box.y || Math.min(a.y, b.y) >= box.y + box.h
      assert.ok(clear, JSON.stringify({ a, b, box }))
    }
  }
}

test('Moving the bottom branch past the right sibling leaves the short arrow visible', () => {
  const root = rect(168, 80)
  const [hub, incoming] = quickAdd(root, 'bottom')
  const [sibling, short] = quickAdd(hub, 'right')
  const [target, long] = quickAdd(hub, 'bottom')
  const boxes = [root, hub, sibling, target]
  const index = indexItems([...boxes, incoming, short, long])
  const before = route(long, index, 8)
  const initial = { x: target.x, y: target.y }
  Object.assign(target, { x: 792, y: 260 })
  const points = route(long, index, 8)
  checkPath(points, boxes)
  assert.deepEqual(points[0], anchor(hub, 'bottom', 8))
  assert.deepEqual(points.at(-1), anchor(target, 'bottom', 8))
  assert.ok(route(short, index, 8).every(p => p.y === 302))
  assert.deepEqual(endpoints(long, index).a, anchor(hub, 'bottom'))
  sibling.y += 240
  assert.notEqual(endpoints(long, index).start, endpoints(short, index).start)
  checkPath(route(long, index, 8), boxes)
  sibling.y -= 240
  Object.assign(target, initial)
  assert.deepEqual(route(long, index, 8), before)
})

function checkEnds(points: Point[], start: Side, end: Side) {
  function leaves(p: Point, q: Point, side: Side) {
    const n = normal[side]
    assert.ok((q.x - p.x) * n.x + (q.y - p.y) * n.y > 0, JSON.stringify({ points, side }))
  }
  leaves(points[0], points[1], start)
  leaves(points.at(-1)!, points.at(-2)!, end)
}

test('All 16 attachment pairs stay outside both boxes across a drag and through narrow gaps', () => {
  const a = rect(0, 0)
  const b = rect(0, 0, 96, 120)
  const index = indexItems([a, b])
  for (const start of sides) for (const end of sides) {
    const edge = connect({ ...anchor(a, start), id: a.id, side: start }, { ...anchor(b, end), id: b.id, side: end })
    for (const x of [-300, -108, -96, -24, 24, 144, 156, 300]) {
      for (const y of [-240, -132, -120, -18, 0, 84, 96, 240]) {
        if (x > -96 && x < 144 && y > -120 && y < 84) continue
        Object.assign(b, { x, y })
        const { start: from, end: to } = endpoints(edge, index)
        const points = route(edge, index, 8)
        checkPath(points, [a, b])
        checkEnds(points, from!, to!)
        assert.deepEqual(points[0], anchor(a, from!, 8))
        assert.deepEqual(points.at(-1), anchor(b, to!, 8))
      }
    }
  }
})

test('Detours around staggered blockers work on both axes and in both directions', () => {
  for (const vertical of [false, true]) {
    const boxes = [rect(0, 0), rect(720, 0), rect(216, -72), rect(420, 12), rect(120, 144), rect(540, -156)]
    if (vertical) for (const box of boxes) Object.assign(box, { x: box.y, y: box.x, w: box.h, h: box.w })
    for (const [a, b] of [[boxes[0], boxes[1]], [boxes[1], boxes[0]]]) {
      const edge = connect({ ...a, id: a.id }, { ...b, id: b.id })
      const index = indexItems(boxes)
      const points = route(edge, index, 8)
      const { start, end } = endpoints(edge, index)
      checkPath(points, boxes)
      checkEnds(points, start!, end!)
      assert.deepEqual(route(edge, indexItems([...boxes].reverse()), 8), points)
    }
  }
})

test('Aligned, touching and overlapping rectangles keep an outward arrow and a visible path', () => {
  const source = rect(0, 0)
  const [target, edge] = quickAdd(source, 'bottom')
  const index = indexItems([source, target])
  for (const x of [0, 48, 108, 144, 152]) {
    for (const y of [0, -12, 72, 84]) {
      Object.assign(target, { x, y })
      const points = route(edge, index, 8)
      const { start, end } = endpoints(edge, index)
      checkPath(points, [source, target])
      checkEnds(points, start!, end!)
    }
  }
})

test('Two branches sharing a preferred side can leave on separate edges', () => {
  const source = rect(0, 0)
  const [a, first] = quickAdd(source, 'right')
  const [b, second] = quickAdd(source, 'right')
  a.y = -96
  b.y = 96
  const index = indexItems([source, a, b, first, second])
  assert.notEqual(endpoints(first, index).start, endpoints(second, index).start)
  for (const link of [first, second]) checkPath(route(link, index, 8), [source, a, b])
})

test('Moving a blocker, undo and redo recompute the path without changing the saved connection', () => {
  const board = new Board()
  const source = rect(0, 0)
  const [target, edge] = quickAdd(source, 'right')
  target.x = 576
  const obstacle = rect(240, 204)
  const frame = create('section', { x: -48, y: -48 }, { w: 900, h: 576 })
  board.commit([frame, source, target, obstacle, edge], 'Initial')
  const direct = route(edge, board.index, 8)
  assert.ok(direct.every(p => p.y === 42))
  const moved = { ...obstacle, y: 0 }
  board.commit([frame, source, target, moved, edge], 'Move')
  const detour = route(edge, board.index, 8)
  checkPath(detour, [source, target, moved])
  board.travel()
  assert.deepEqual(route(edge, board.index, 8), direct)
  board.travel(false)
  assert.deepEqual(route(edge, board.index, 8), detour)
  assert.deepEqual(board.index.get(edge.id), edge)
})

test('Manual bends, straight lines and curves retain their routing when a box moves across them', () => {
  const a = rect(0, 0)
  const [b, edge] = quickAdd(a, 'right')
  b.x = 576
  const blocker = rect(240, 0)
  for (const link of [{ ...edge, bend: { x: 300, y: -60 } }, { ...edge, route: 'straight' as const },
    { ...edge, route: 'curve' as const }]) {
    assert.deepEqual(route(link, indexItems([a, b, blocker])), route(link, indexItems([a, b])))
  }
})
