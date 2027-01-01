import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bestSpot, moveOrder } from '../src/features/plan/stops.ts'
import { createListSync, stopAtGuide, visibleScrollTop, type RowBox, type SyncState } from '../src/features/plan/listSync.ts'
import { chosenTravel, dayLegs, findLeg, legExpenses, legExpenseTitle, legOf, memoAfter, memoSlots, routeLeg } from '../src/features/plan/route.ts'
import { directionsUrl, legInfo, legText } from '../src/lib/travelText.ts'
import type { Expense, ItineraryItem, RouteMemo, TripBundle } from '../src/types/models.ts'

const place = (id: number, position: number, more: Partial<ItineraryItem> = {}) =>
  ({ id, position, title: `장소${id}`, lat: 34.66 + id * 0.001, lng: 135.5, ...more }) as ItineraryItem
const memo = (id: number, more: Partial<RouteMemo> = {}) =>
  ({ id, day_id: 1, after_item_id: null, position: 0, text: `메모${id}`, time: null, ...more }) as RouteMemo

const near = { lat: 34.66, lng: 135.5 }
const far = { lat: 34.7, lng: 135.5 }
const nowhere = { lat: null, lng: null }

test('길게 옮기는 순서와 추천 삽입 위치가 양 끝 숙소를 지킨다', () => {
  const stops = [place(1, 0, { departure_from_id: 9 }), place(2, 1), place(3, 2), place(4, 3), place(5, 4, { is_lodging: true })]
  assert.deepEqual(moveOrder(stops, 1, 3), [1, 3, 4, 2, 5])
  assert.deepEqual(moveOrder(stops, 3, 1), [1, 4, 2, 3, 5])
  for (const [from, to] of [[0, 2], [2, 0], [4, 1], [1, 4], [2, 2]]) assert.equal(moveOrder(stops, from, to), null)
  assert.equal(bestSpot(stops, nowhere).at, 4)
})

test('고르지 않으면 거리로 정한다', () => {
  assert.match(legText(legInfo(near, { lat: 34.664, lng: 135.5 })!), /^걸어서 약 \d+분, \d+m$/)
  assert.match(legText(legInfo(near, far)!), /^대중교통 약 [\d.]+km$/)
  assert.equal(legInfo(near, nowhere), null)
})

test('고른 수단은 위치가 없어도 이름을 보인다', () => {
  assert.match(legText(legInfo(near, far, 'taxi')!), /^택시 약 /)
  assert.equal(legText(legInfo(near, nowhere, 'car')!), '렌터카')
  assert.equal(legText(legInfo(near, nowhere, 'walk')!), '걸어서')
  assert.match(legText(legInfo(near, far, 'walk')!), /^걸어서 약 .*km$/)
  assert.deepEqual(['walk', 'dashed', 'solid'], [legInfo(near, far, 'walk')!.shape, legInfo(near, far, 'ferry')!.shape, legInfo(near, far, 'bus')!.shape])
})

test('길찾기 주소는 고른 수단과 출발지를 넣는다', () => {
  const to = { title: '난바 숙소', ...nowhere }
  assert.equal(directionsUrl(to), `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent('난바 숙소')}`)
  const url = new URL(directionsUrl(to, { from: { title: 'a', ...near }, travel: 'driving' }))
  assert.deepEqual([url.searchParams.get('origin'), url.searchParams.get('travelmode')], ['34.66,135.5', 'driving'])
})

test('앞 장소가 바뀌면 고른 수단을 쓰지 않는다', () => {
  const [a, b, c] = [place(1, 0), place(2, 1, { leg_from_id: 1, leg_mode: 'taxi', leg_memo: '짐이 많아서' }), place(3, 2)]
  assert.deepEqual(legOf(a, b), { mode: 'taxi', memo: '짐이 많아서' })
  assert.deepEqual(legOf(c, b), { mode: null, memo: '' })
  assert.equal(chosenTravel(a, b), 'driving')
  assert.equal(chosenTravel(undefined, b), undefined)
  assert.equal(chosenTravel(b, c), undefined)
  assert.match(routeLeg(a, b)!.text, /^택시/)
  // 옛 사본에는 칸이 없고, 모르는 수단은 고르지 않은 것으로 본다.
  assert.deepEqual(legOf(a, place(4, 1, { leg_from_id: 1, leg_mode: 'rocket' as never })), { mode: null, memo: '' })
  assert.deepEqual(dayLegs([c, a, b]).map((l) => [l.from.id, l.to.id]), [[1, 2], [2, 3]])
  assert.deepEqual(dayLegs([a]), [])
})

test('이동 비용은 같은 날, 같은 방향으로 이어진 두 장소에서만 보인다', () => {
  const a = place(1, 0)
  const b = place(2, 1, { leg_from_id: 1, leg_mode: 'taxi' })
  const c = place(3, 2)
  const days = [{ items: [b, a] }, { items: [c] }] as TripBundle['days']
  assert.equal(findLeg(days, '1-2')?.to, b)
  assert.equal(findLeg(days, '2-1'), null)
  assert.equal(findLeg(days, '2-3'), null)
  assert.equal(findLeg([{ ...days[0], items: [a, { ...b, position: 3 }, c] }], '1-2'), null)
  const leg = { from_item_id: 1, to_item_id: 2 }
  const expenses = [{ id: 1, leg }, { id: 2, leg }, { id: 3, itinerary_item_id: 2 }, { id: 4, leg: null }] as Expense[]
  assert.deepEqual(legExpenses(expenses, a, b).map((e) => e.id), [1, 2])
  assert.deepEqual(legExpenses(expenses, b, a), [])
  assert.deepEqual(legExpenses(expenses, c, b), [])
  assert.deepEqual(legExpenses([], a, b), [])
  assert.equal(legExpenseTitle(a, b), '택시 · 장소1 → 장소2')
  assert.equal(legExpenseTitle(c, b), '교통비 · 장소3 → 장소2')
  const long = '🚕'.repeat(150)
  assert.ok(legExpenseTitle({ ...a, title: long }, { ...b, title: long }).length <= 150)
})

test('메모는 앞 장소를 따라가고, 앞 장소가 없으면 적힌 자리에 놓인다', () => {
  const items = [place(1, 0), place(2, 1), place(3, 2)]
  const ids = (memos?: RouteMemo[]) => memoSlots(items, memos).map((slot) => slot.map((m) => m.id))
  assert.deepEqual(ids(), [[], [], [], []])
  assert.deepEqual(ids([memo(1), memo(2, { after_item_id: 2 }), memo(3, { after_item_id: 99, position: 1 }), memo(4, { after_item_id: 99, position: 9 })]), [[1], [3], [2], [4]])
  assert.deepEqual(ids([memo(1), memo(2, { time: '10:00:00' }), memo(3, { time: '09:00:00' })])[0], [3, 2, 1])
  assert.equal(memoAfter(items, memo(1)), null)
  assert.equal(memoAfter(items, memo(1, { after_item_id: 99, position: 2 })), 2)
  assert.deepEqual(memoSlots([], [memo(1, { after_item_id: 9, position: 3 })])[0].length, 1)
})

const rowsOf = (n: number, height = 100): RowBox[] => Array.from({ length: n }, (_, i) => ({ id: i + 1, top: i * height, bottom: (i + 1) * height }))

test('끝까지 넘기는 동안 모든 줄이 차례로 한 번씩 걸린다', () => {
  for (const n of [4, 6, 12, 40]) {
    const rows = rowsOf(n)
    const limit = n * 100 - 300
    const hit: number[] = []
    for (let top = 0; top <= limit; top += 1) {
      const id = stopAtGuide({ rows, viewport: 300, limit }, top)!
      if (hit.at(-1) !== id) hit.push(id)
    }
    assert.deepEqual(hit, rows.map((r) => r.id), `${n}줄`)
  }
  assert.equal(stopAtGuide({ rows: rowsOf(3), viewport: 300, limit: 0 }, 0), null)
  assert.equal(stopAtGuide({ rows: rowsOf(3), viewport: 280, limit: 20 }, 20), null)
  assert.equal(stopAtGuide({ rows: [], viewport: 300, limit: 100 }, 0), null)
})

test('고른 줄은 다 보이고, 그 자리에서 다시 재도 같은 줄이다', () => {
  const rows = rowsOf(12)
  const m = { rows, viewport: 300, limit: 900 }
  for (const row of rows) {
    const top = visibleScrollTop(row, 0, m, true)
    assert.ok(row.top >= top && row.bottom <= top + 300)
    assert.equal(stopAtGuide(m, top), row.id)
  }
  assert.equal(visibleScrollTop(rows[1], 50, m, false), 50)
})

/** 화면 없이 도는 목록 */
function fake({ n = 12, viewport = 300, mapOn = true } = {}) {
  const queue: (() => void)[] = []
  const g = globalThis as Record<string, unknown>
  g.requestAnimationFrame = (fn: () => void) => queue.push(fn)
  g.cancelAnimationFrame = (id: number) => id && (queue[id - 1] = () => {})
  const box = { top: 0, on: mapOn }
  const rows = rowsOf(n)
  const limit = n * 100 - viewport
  const aims: number[] = []
  const states: SyncState[] = []
  const sync = createListSync({
    readTop: () => box.top,
    writeTop: (top) => (box.top = Math.min(limit, Math.max(0, top))),
    measure: () => ({ rows, viewport, limit }),
    changed: (s) => states.push(s),
    aim: (id) => aims.push(id),
    mapOn: () => box.on,
    reducedMotion: () => true,
    hasScrollEnd: true,
  })
  const flush = () => {
    for (let i = 0; i < queue.length; i++) queue[i]()
    queue.length = 0
  }
  return { sync, box, aims, states, flush, scroll: (top: number) => ((box.top = top), sync.onScroll(), flush()) }
}

test('넘기면 지도가 따라가고, 내가 넘긴 것은 따라가지 않는다', () => {
  const { sync, box, aims, flush, scroll } = fake()
  sync.begin(1, true)
  assert.deepEqual(sync.state(), { id: 1, following: true, overview: true })
  assert.deepEqual(aims, [])
  scroll(450)
  assert.equal(sync.state().id, 6)
  assert.deepEqual(aims, [6])
  sync.pick(11, 'map')
  assert.ok(box.top > 450)
  assert.deepEqual(aims, [6, 11])
  scroll(box.top)
  assert.equal(sync.state().id, 11)
  // 목록에서 누르면 목록은 그대로다.
  const at = box.top
  sync.pick(9, 'list')
  assert.equal(box.top, at)
  // 누르기 직전의 스크롤 알림이 늦게 와도 그대로다.
  box.top = 200
  sync.pick(7, 'list')
  sync.onScroll()
  flush()
  assert.equal(sync.state().id, 7)
})

test('지도를 끌면 멈추고, 목록을 넘기거나 "지금 장소로"를 누르면 이어진다', () => {
  const { sync, aims, scroll } = fake()
  sync.begin(1, true)
  sync.mapDragged()
  assert.equal(sync.state().following, false)
  sync.recenter()
  assert.deepEqual([sync.state().following, aims], [true, [1]])
  sync.mapDragged()
  scroll(300)
  assert.equal(sync.state().following, true)
  assert.equal(aims.length, 2)
  sync.mapFitted()
  assert.deepEqual([sync.state().overview, sync.state().following], [true, true])
})

test('멈추면 잘린 줄을 다 보이게 하고, 목록만 볼 때는 두지 않는다', () => {
  const on = fake()
  on.sync.begin(1, true)
  on.scroll(30)
  assert.equal(on.sync.state().id, 1)
  on.sync.onScrollEnd()
  on.flush()
  assert.equal(on.box.top, 0)
  const off = fake({ mapOn: false })
  off.sync.begin(1, true)
  off.scroll(30)
  off.sync.onScrollEnd()
  off.flush()
  assert.equal(off.box.top, 30)
})

test('장소가 늘거나 줄어 다시 그려도 넘긴 자리를 지킨다', () => {
  const { sync, box, scroll } = fake()
  sync.begin(1, true)
  scroll(450)
  sync.begin(6, false)
  assert.equal(box.top, 450)
  sync.begin(12, true)
  assert.ok(box.top >= 850)
})
