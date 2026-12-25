import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nearestAt, nextInStack } from '../src/lib/hit.ts'
const big = (id: string, x: number, y: number) => ({ id, x, y })
test('큰 표식의 가운데는 언제나 자기 자신', () => {
  const t = [big('a', 0, 0), big('b', 29.5, 0), { id: 'dot', x: 0, y: 20.5, small: true }]
  for (const q of t) assert.equal(nearestAt(q, t, [{ id: 'z', box: [-50, -50, 50, 50] }]), q.id)
})
test('겹친 자리는 가까운 쪽, 작은 점은 뒤로', () => {
  const t = [big('a', 0, 0), { id: 'dot', x: 20, y: 0, small: true }]
  assert.equal(nearestAt({ x: 11, y: 0 }, t), 'a')
  assert.equal(nearestAt({ x: 19, y: 0 }, t), 'dot')
})
test('이름표와 빈 곳', () => {
  const t = [big('a', 0, 0), big('b', 60, 0)]
  assert.equal(nearestAt({ x: 45, y: 0 }, t, [{ id: 'a', box: [16, -9, 50, 9] }]), 'a')
  assert.equal(nearestAt({ x: 200, y: 200 }, t), null)
})
test('완전히 겹친 곳은 다시 누를 때마다 다음 것', () => {
  const t = [big('a', 0, 0), big('b', 1, 1), big('c', 30, 0)]
  assert.equal(nextInStack('a', null, t), 'a')
  assert.equal(nextInStack('a', 'a', t), 'b')
  assert.equal(nextInStack('a', 'b', t), 'a')
  // 겹치지 않은 이웃을 누르면 그대로
  assert.equal(nextInStack('c', 'a', t), 'c')
})
