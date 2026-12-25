import { coreByDay, corePoints, edgeSpot, placeLabels } from '../src/features/plan/mapMath.ts'
import { bestSpot } from '../src/features/plan/stops.ts'
import { layersAboveTab, swapLayer } from '../src/lib/backLayers.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseApiError } from '../src/lib/apiError.ts'
import { closeLayer, openLayer, readLayers } from '../src/lib/backLayers.ts'
import { classifyLoginError, isBlocked, resendWhileBlocked, retryUntil } from '../src/lib/connection.ts'
import { messageForError } from '../src/lib/errorMessages.ts'
import { createOfflineStore, type StorageLike } from '../src/lib/offlineStore.ts'
import {
  estimateTravelM,
  findNextPlace,
  formatDistance,
  localDate,
  parseAmount,
  previewBaseAmount,
  straightDistanceM,
  tripStatus,
} from '../src/lib/travelCalc.ts'
import { createUndoStore } from '../src/lib/undoStore.ts'
import type { TripBundle, TripListItem } from '../src/types/models.ts'

test('거리: 직선거리 x 1.3', () => {
  const a = { lat: 0, lng: 0 }
  const b = { lat: 0, lng: 1 }
  assert.ok(Math.abs(straightDistanceM(a, b)! - 111_195) < 10)
  assert.equal(estimateTravelM(a, b), straightDistanceM(a, b)! * 1.3)
  assert.equal(estimateTravelM(a, { lat: null, lng: 1 }), null)
  assert.equal(formatDistance(846), '850m')
  assert.equal(formatDistance(997), '1.0km')
  assert.equal(formatDistance(1234), '1.2km')
  assert.equal(formatDistance(15_600), '16km')
})

test('금액 입력 해석', () => {
  assert.deepEqual(parseAmount(' 3,200 ', 0), { ok: true, value: 3200 })
  assert.deepEqual(parseAmount('１２.５０', 2), { ok: true, value: 12.5 })
  assert.deepEqual(parseAmount('100.0', 0), { ok: true, value: 100 })
  assert.deepEqual(parseAmount('.5', 2), { ok: true, value: 0.5 })
  assert.deepEqual(parseAmount('100.5', 0), { ok: false, reason: 'too_many_decimals' })
  assert.deepEqual(parseAmount('1.234', 2), { ok: false, reason: 'too_many_decimals' })
  assert.deepEqual(parseAmount('', 0), { ok: false, reason: 'empty' })
  for (const bad of ['-1', '1e3', 'abc', '.', '1.2.3']) {
    assert.deepEqual(parseAmount(bad, 2), { ok: false, reason: 'not_a_number' }, bad)
  }
  assert.deepEqual(parseAmount('1000000000001', 0), { ok: false, reason: 'too_large' })
})

test('환산 미리보기는 명세 8.3 예와 같다', () => {
  assert.equal(previewBaseAmount(3200, 9.35, 0), 29920)
  assert.equal(previewBaseAmount(12.5, 1462.3, 0), 18279)
  assert.equal(previewBaseAmount(250_000, 0.0521, 0), 13025)
  assert.equal(previewBaseAmount(1.005, 1, 2), 1.01)
  assert.equal(previewBaseAmount(10, null, 0), null)
})

test('여행 상태와 다음 갈 곳', () => {
  const trip = { start_date: '2026-10-03', end_date: '2026-10-05' }
  assert.deepEqual(tripStatus(trip, '2026-10-01'), { phase: 'upcoming', daysUntil: 2, totalDays: 3 })
  assert.deepEqual(tripStatus(trip, '2026-10-03'), { phase: 'ongoing', dayNumber: 1, totalDays: 3 })
  assert.deepEqual(tripStatus(trip, '2026-10-05'), { phase: 'ongoing', dayNumber: 3, totalDays: 3 })
  assert.deepEqual(tripStatus(trip, '2026-10-06'), { phase: 'past', daysSince: 1, totalDays: 3 })
  assert.deepEqual(tripStatus({ start_date: null, end_date: null }), { phase: 'undated' })
  // 기기 날짜 기준
  assert.equal(localDate(new Date(2026, 0, 2, 0, 30)), '2026-01-02')

  const days = [
    {
      date: '2026-10-03',
      items: [
        { id: 2, position: 1, visited_at: null },
        { id: 1, position: 0, visited_at: '2026-10-03T01:00:00Z' },
        { id: 3, position: 2, visited_at: null },
      ],
    },
  ]
  assert.equal(findNextPlace(days, '2026-10-03')?.id, 2)
  assert.equal(findNextPlace(days, '2026-10-04'), null)
})

test('오류 해석과 문구', () => {
  const info = parseApiError(409, { detail: 'x', code: 'category_in_use', count: 4 })
  assert.equal(info.code, 'category_in_use')
  assert.match(messageForError(info), /4곳/)
  assert.equal(parseApiError(422, { detail: [{ msg: 'Value error, text must not be empty' }] }).detail,
    'Value error, text must not be empty')
  assert.equal(parseApiError(429, '<html>', '120').meta.retry_after, 120)
  assert.equal(messageForError(parseApiError(500, '<html>'), 'fb'), 'fb')
})

test('로그인 결과 구분', () => {
  const reason = (status: number, body: unknown, online = true, gaveUp = false) => {
    const result = classifyLoginError(parseApiError(status, body), online, gaveUp)
    return result.ok ? 'ok' : result.reason
  }
  assert.equal(reason(401, { detail: 'Invalid passcode', code: 'wrong_passcode' }), 'wrong_passcode')
  assert.equal(reason(429, { code: 'too_many_attempts', retry_after: 90 }), 'too_many_attempts')
  assert.equal(reason(503, { code: 'db_unavailable' }), 'server_waking')
  assert.equal(reason(0, null), 'server_waking')
  assert.equal(reason(0, null, false), 'unreachable')
  assert.equal(reason(502, '<html>', true, true), 'unreachable')
})

test('깨우기: 3초 간격, 3분에서 포기', async () => {
  let clock = 0
  let calls = 0
  const options = { now: () => clock, sleep: async (ms: number) => void (clock += ms) }
  const gaveUp = await retryUntil({ ...options, attempt: async () => ((calls += 1), null) })
  assert.equal(gaveUp, null)
  assert.equal(calls, 60)
  assert.ok(clock < 180_000)

  calls = 0
  const ok = await retryUntil({ ...options, attempt: async () => ((calls += 1) === 3 ? 'ready' : null) })
  assert.equal(ok, 'ready')
  assert.equal(calls, 3)
  assert.equal(await retryUntil({ ...options, attempt: async () => 'x', isCancelled: () => true }), null)
})

// --- 기기 사본 ------------------------------------------------------------------

function memoryStorage(capacity = Infinity) {
  const map = new Map<string, string>()
  const storage: StorageLike = {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      const used = [...map].reduce((sum, [key, value]) => sum + (key === k ? 0 : value.length), 0)
      if (used + v.length > capacity) throw new Error('QuotaExceededError')
      map.set(k, v)
    },
    removeItem: (k) => void map.delete(k),
    key: (i) => [...map.keys()][i] ?? null,
    get length() {
      return map.size
    },
  }
  return { map, storage }
}

const bundle = (id: number, pad = ''): TripBundle =>
  ({
    version: 1,
    trip: { id, name: `t${id}${pad}` },
    days: [], participants: [], people: [], choices: [], currencies: [], expenses: [],
    expense_summary: {}, checklist: [], notes: [], saved_places: [],
  }) as unknown as TripBundle

test('사본: 최근 5개, 지운 여행 정리', () => {
  const { storage } = memoryStorage()
  const store = createOfflineStore(() => storage, () => 1000)
  for (let id = 1; id <= 6; id += 1) store.saveBundle(bundle(id))
  assert.equal(store.readBundle(1), null)
  assert.equal(store.readBundle(6)?.savedAt, 1000)
  store.saveTripList([{ id: 6, name: 'a' } as TripListItem])
  assert.equal(store.readBundle(5), null)
  assert.ok(store.readBundle(6))
})

test('사본: 깨짐, 모르는 버전, 옛 저장 모양', () => {
  const { map, storage } = memoryStorage()
  const store = createOfflineStore(() => storage)
  map.set('travel:copy:v1:bundle:1', '{broken')
  assert.equal(store.readBundle(1), null)
  assert.equal(map.has('travel:copy:v1:bundle:1'), false)
  map.set('travel:copy:v1:bundle:2', JSON.stringify({ savedAt: 1, data: { ...bundle(2), version: 2 } }))
  assert.equal(store.readBundle(2), null)
  store.saveBundle(bundle(3))
  store.saveBundle({ ...bundle(3), version: 2 as 1 })
  assert.equal(store.readBundle(3), null)
  map.set('travel:copy:v0:trips', 'old')
  store.saveBundle(bundle(4))
  assert.equal(map.has('travel:copy:v0:trips'), false)
})

test('사본: 공간 초과면 오래된 것부터 버린다', () => {
  const size = JSON.stringify({ savedAt: 1, data: bundle(1, 'x'.repeat(500)) }).length
  const { storage } = memoryStorage(size * 2 + 100)
  const store = createOfflineStore(() => storage, () => 1)
  for (let id = 1; id <= 3; id += 1) store.saveBundle(bundle(id, 'x'.repeat(500)))
  assert.equal(store.readBundle(1), null)
  assert.ok(store.readBundle(2))
  assert.ok(store.readBundle(3))
  // 하나도 안 들어가면 조용히 포기
  const tiny = createOfflineStore(() => memoryStorage(10).storage)
  tiny.saveBundle(bundle(1))
  assert.equal(tiny.readBundle(1), null)
})

test('사본: 지운 뒤 늦게 온 응답은 저장하지 않는다. 막힌 저장소에서도 예외 없음', () => {
  const { map, storage } = memoryStorage()
  const store = createOfflineStore(() => storage)
  map.set('travel:me', '1')
  store.saveBundle(bundle(1))
  assert.equal(store.hasCopy(), true)
  store.clear()
  store.saveBundle(bundle(1))
  assert.equal(store.hasCopy(), false)
  assert.equal(map.get('travel:me'), '1')
  store.enable()
  store.saveBundle(bundle(1))
  assert.equal(store.hasCopy(), true)

  const blocked = createOfflineStore(() => {
    throw new Error('SecurityError')
  })
  blocked.saveBundle(bundle(1))
  blocked.clear()
  assert.equal(blocked.readBundle(1), null)
})

test('되돌리기 목록은 최근 것부터', () => {
  const store = createUndoStore(2)
  store.push('item', 1, 'a')
  store.push('expense', 1, 'b')
  store.push('item', 2, 'c')
  assert.deepEqual(store.list().map((e) => e.key), ['item:2', 'expense:1'])
  store.remove('item:2')
  assert.equal(store.list()[0].label, 'b')
})

test('뒤로 가기 층: 시트, 탭, 화면 순', () => {
  const tab = openLayer([], 'tab', 'money')
  assert.equal(tab.type, 'push')
  const layers = tab.type === 'push' ? tab.layers : []
  const sheet = openLayer(layers, 'expense')
  const both = sheet.type === 'push' ? sheet.layers : []
  assert.deepEqual(closeLayer(both, 'expense'), { type: 'back', steps: 1 })
  assert.deepEqual(closeLayer(both, 'tab'), { type: 'back', steps: 2 })
  assert.equal(openLayer(both, 'tab', 'map').type, 'replace')
  assert.equal(closeLayer([], 'tab').type, 'none')
  assert.deepEqual(readLayers(null), [])
})

test('맨 위 층 바꾸기와 탭 위의 층 수', () => {
  assert.deepEqual(swapLayer([{ name: 'add' }], 'tab', 'find'), { type: 'replace', layers: [{ name: 'tab', value: 'find' }] })
  assert.equal(swapLayer([], 'tab', 'find').type, 'push')
  assert.equal(layersAboveTab([]), 0)
  assert.equal(layersAboveTab([{ name: 'reorder' }]), 1)
  assert.equal(layersAboveTab([{ name: 'tab', value: 'find' }, { name: 'find-list' }, { name: 'reg' }]), 2)
})


test('일정에 넣을 자리: 덜 돌아가는 곳, 공항 뒤에는 넣지 않는다', () => {
  const at = (title: string, lat: number, lng: number, place_category: string | null = null) =>
    ({ title, lat, lng, place_category }) as unknown as Parameters<typeof bestSpot>[0][number]
  assert.equal(bestSpot([], { lat: 1, lng: 1 }).at, 0)
  const day = [at('가', 34.6, 135.5), at('나', 34.7, 135.5)]
  assert.equal(bestSpot(day, { lat: 34.65, lng: 135.5 }).at, 1)
  assert.equal(bestSpot(day, { lat: null, lng: null }).at, 2)
  const out = [at('시내', 34.66, 135.5), at('공항', 34.43, 135.24, '국제공항')]
  assert.equal(bestSpot(out, { lat: 34.42, lng: 135.23 }).at, 1)
})

test('지도: 혼자 먼 곳은 맞춤에서 빼고 화면 밖이면 가장자리에 둔다', () => {
  const city = [0, 1, 2, 3].map((i) => ({ lat: 34.66 + i * 0.005, lng: 135.5 }))
  assert.equal(corePoints([...city, { lat: 34.43, lng: 135.24 }]).length, 4)
  assert.equal(edgeSpot(city[0], city[0], 13, 390, 500), null)
  const spot = edgeSpot({ lat: 34.43, lng: 135.24 }, city[0], 13, 390, 500)!
  assert.ok(spot.x >= 0 && spot.x <= 390 && spot.y >= 0 && spot.y <= 500)
})

test('이름표: 아래가 막히면 다른 쪽에 놓고, 꼭 갈 곳은 작은 점을 덮는다', () => {
  const at = (id: number, lat: number, rank: number, r: number, name: string) => ({ id, name, lat, lng: 135.5, r, rank })
  // 확대 14에서 위도 0.0015도는 약 21px
  const labels = placeLabels([at(1, 34.67, 1, 11, '오사카성'), at(2, 34.6685, 9, 11, '')], 14)
  assert.equal(labels.get(1), 'above')
  assert.equal(labels.has(2), false)
})

test('전체 보기 맞춤: 혼자 먼 공항은 빼고, 하루 전체가 먼 날(다른 도시)은 남긴다', () => {
  const at = (dayIndex: number, lat: number, lng: number) => ({ dayIndex, lat, lng })
  const city = (day: number, lat: number, lng: number) => [0, 1, 2].map((i) => at(day, lat + i * 0.005, lng))
  const airport = at(0, 34.4347, 135.244)
  const osaka = [...city(0, 34.68, 135.5), ...city(1, 34.67, 135.51), ...city(2, 34.66, 135.5)]
  assert.deepEqual(coreByDay([airport, ...osaka]), osaka)
  // 오사카가 많아 도쿄가 가운데값에서 멀어도 도쿄의 날은 빠지지 않는다
  const tokyo = city(3, 35.68, 139.76)
  assert.deepEqual(coreByDay([airport, ...osaka, ...tokyo]), [...osaka, ...tokyo])
})

test('이름표: 여러 날의 같은 곳은 하나만 붙인다', () => {
  const hotel = (id: number, lat: number) => ({ id, name: '난바 숙소', lat, lng: 135.5, r: 11, rank: 1 })
  assert.equal(placeLabels([hotel(1, 34.665), hotel(2, 34.665), hotel(3, 34.6651)], 14).size, 1)
  assert.equal(placeLabels([hotel(1, 34.665), hotel(2, 34.7)], 14).size, 2)
})

test('볼 수 있는 여행만 남기고 목록의 본 시각은 그대로 둔다', () => {
  const { storage } = memoryStorage()
  let clock = 1000
  const store = createOfflineStore(() => storage, () => clock)
  store.saveTripList([1, 2, 3].map((id) => ({ id, name: `여행 ${id}` })) as Parameters<typeof store.saveTripList>[0])
  for (const id of [1, 2, 3]) store.saveBundle(bundle(id))
  clock = 5000
  store.keepOnly([2])
  assert.equal(store.readBundle(1), null)
  assert.equal(store.readBundle(3), null)
  assert.ok(store.readBundle(2))
  assert.deepEqual(store.readTripList()?.data.map((t) => t.id), [2])
  assert.equal(store.readTripList()?.savedAt, 1000)
})

test('앞단이 막은 요청만 다시 보내고, 계속 막히면 그 오류를 던진다', async () => {
  const blockedError = { headers: { 'cf-mitigated': 'challenge' } }
  const blocked = (err: unknown) => isBlocked((err as typeof blockedError).headers)
  const slept: number[] = []
  const run = (answers: unknown[]) => {
    let calls = 0
    const send = async () => {
      const answer = answers[Math.min(calls++, answers.length - 1)]
      if (typeof answer === 'string') return answer
      throw answer
    }
    return resendWhileBlocked(send, blocked, [1, 2], async (ms) => void slept.push(ms)).then(
      (value) => ({ value, calls }),
      (error: unknown) => ({ error, calls }),
    )
  }
  assert.deepEqual(await run([blockedError, 'ok']), { value: 'ok', calls: 2 })
  assert.deepEqual(await run([blockedError]), { error: blockedError, calls: 3 })
  const own = { headers: { 'retry-after': '60' } }
  assert.deepEqual(await run([own]), { error: own, calls: 1 })
  assert.deepEqual(slept, [1, 1, 2])
  assert.equal(isBlocked(undefined), false)
})
