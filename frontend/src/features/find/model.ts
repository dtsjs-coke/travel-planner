/** 주변 찾기의 셈: 원, 찾은 결과와 담은 곳 합치기, 종류별 수. 화면을 만지지 않는다. */
import { straightDistanceM } from '../../lib/travelCalc.ts'
import type { Choice, NearbyKey, NearbyPlace, NearbyResult, SavedPlace } from '../../types/models'

export const RADII = [0.5, 1, 1.5, 2, 3, 4, 5, 7, 10, 15, 20]
export const NEARBY_KEYS: NearbyKey[] = ['heritage', 'museum', 'park', 'market', 'nature', 'sight']

export interface Point {
  lat: number
  lng: number
}
export interface Circle extends Point {
  km: number
}
/** 종류 하나를 마지막으로 찾은 원과 받은 곳. `truncated`면 20곳에서 잘렸다. */
export interface Run {
  circle: Circle
  places: NearbyPlace[]
  truncated: boolean
  /** 중심이 찾은 반경보다 먼데도 온 곳(원에 걸친 호수, 강 등). 값은 그때 찾은 원 */
  spans: Record<string, Circle>
}
export type Results = Partial<Record<NearbyKey, Run>>

export const distance = (a: Point, b: Point) => straightDistanceM(a, b) ?? 0

export function inside(p: { lat: number | null; lng: number | null }, c: Circle | null): boolean {
  return !!c && p.lat !== null && p.lng !== null && distance({ lat: p.lat, lng: p.lng }, c) <= c.km * 1000
}

/** `outer` 원이 `inner` 원을 다 담는가 */
export const covers = (outer: Circle, inner: Circle) => distance(outer, inner) + inner.km * 1000 <= outer.km * 1000 + 1

/** 지금 원이 마지막으로 모두 찾은 원 밖으로 나갔는가(다시 찾기를 권한다) */
export const needSearch = (circle: Circle | null, base: Circle | null) => !!circle && !!base && !covers(base, circle)

/** 중심 거리의 반올림 차이는 걸친 것으로 치지 않는다(m) */
const SPAN_SLACK = 10

/**
 * 중심은 지금 원 밖이지만 원에 걸쳐 있다고 볼 수 있는가. 찾았던 원을 지금 원이 다 담을 때만 안다.
 * 원을 줄이거나 옮기면 걸치는지 알 수 없어 뺀다.
 */
export function spanning(run: Run, place: NearbyPlace, circle: Circle | null): boolean {
  const at = run.spans[place.place_id]
  return !!at && !!circle && !inside(place, circle) && covers(circle, at)
}

/** 지금 원에서 보일 찾은 곳인가 */
export const shown = (run: Run, place: NearbyPlace, circle: Circle | null) => inside(place, circle) || spanning(run, place, circle)

/** 응답을 지금까지의 결과에 합친다. 더 작은 원으로 다시 찾으면 앞의 것을 남겨, 원을 다시 키워도 보인다. */
export function mergeResults(prev: Results, asked: NearbyKey[], circle: Circle, result: NearbyResult): Results {
  const next: Results = { ...prev }
  for (const key of asked) {
    if (result.failed_categories.includes(key)) continue
    const group = result.groups.find((g) => g.category_key === key)
    const places = group?.places ?? []
    const old = prev[key]
    const keep = old && covers(old.circle, circle) ? old.places.filter((p) => !places.some((q) => q.place_id === p.place_id)) : []
    const spans: Record<string, Circle> = {}
    for (const p of keep) if (old?.spans[p.place_id]) spans[p.place_id] = old.spans[p.place_id]
    for (const p of places) if (distance(p, circle) > circle.km * 1000 + SPAN_SLACK) spans[p.place_id] = circle
    next[key] = { circle, places: [...places, ...keep], truncated: group?.truncated ?? false, spans }
  }
  return next
}

/** 지도, 목록, 카드가 함께 쓰는 한 곳 */
export interface Item {
  /** `place_id`, 없으면 `s{담은 곳 id}`. 담기 전후에 같아서 고른 상태가 이어진다 */
  key: string
  name: string
  lat: number | null
  lng: number | null
  kind: Choice
  typeLabel: string | null
  /** 그 종류 안에서 인기 순서(담은 곳은 0) */
  rank: number
  saved?: SavedPlace
  found?: NearbyPlace
  /** 중심은 원 밖이지만 원에 걸친 곳 */
  spanning?: boolean
}

const FALLBACK: Choice = { id: 0, kind: 'place_category', key: 'other', name: '기타', color: '#3b4852', icon: 'dot', sort_order: 999, is_archived: false }

export function placeKinds(choices: Choice[]): Choice[] {
  return choices.filter((c) => c.kind === 'place_category' && !c.is_archived).sort((a, b) => a.sort_order - b.sort_order || a.id - b.id)
}

export const isNearbyKind = (kind: Choice) => NEARBY_KEYS.includes(kind.key as NearbyKey)
export const otherKind = (kinds: Choice[]) => kinds.find((k) => k.key === 'other') ?? FALLBACK

export function savedItem(p: SavedPlace, kinds: Choice[]): Item {
  return {
    key: p.place_id ?? `s${p.id}`,
    name: p.title,
    lat: p.lat,
    lng: p.lng,
    kind: kinds.find((k) => k.id === p.category_id) ?? otherKind(kinds),
    typeLabel: p.place_category,
    rank: 0,
    saved: p,
  }
}

/** 담은 곳 + 지금 원 안의 찾은 곳(같은 `place_id`는 담은 것 하나만). `savedOnly`면 찾은 곳을 뺀다. */
export function allItems(saved: SavedPlace[], kinds: Choice[], results: Results, circle: Circle | null, savedOnly: boolean): Item[] {
  const items = saved.map((p) => savedItem(p, kinds))
  // 담은 곳도 찾은 결과에서 걸친 곳이면 목록에 남긴다(담았다고 사라지지 않게).
  for (const item of items) {
    item.spanning = NEARBY_KEYS.some((key) => {
      const run = results[key]
      const found = run?.places.find((p) => p.place_id === item.key)
      return !!run && !!found && spanning(run, found, circle)
    })
  }
  if (savedOnly) return items
  const seen = new Set(items.map((i) => i.key))
  for (const key of NEARBY_KEYS) {
    const kind = kinds.find((k) => k.key === key)
    if (!kind) continue
    const run = results[key]
    run?.places.forEach((p, rank) => {
      if (seen.has(p.place_id) || !shown(run, p, circle)) return
      seen.add(p.place_id)
      items.push({ key: p.place_id, name: p.name, lat: p.lat, lng: p.lng, kind, typeLabel: p.type_label, rank, found: p, spanning: spanning(run, p, circle) })
    })
  }
  return items
}

/** 목록과 수에 드는 곳: 기본 종류는 원 안(위치 없는 담은 곳 포함), 직접 만든 종류와 기타는 모두 */
export function counted(item: Item, circle: Circle | null, searched: boolean, savedOnly: boolean): boolean {
  return savedOnly || !searched || item.lat === null || !!item.spanning || inside(item, circle) || !isNearbyKind(item.kind)
}

export const SPAN_TEXT = '이 근처까지 걸친 곳'

/** 원 둘레의 점 */
export function onCircle(c: Circle, degrees: number): Point {
  const rad = (degrees * Math.PI) / 180
  const d = c.km / 111.195
  return { lat: c.lat - d * Math.sin(rad), lng: c.lng + (d * Math.cos(rad)) / Math.cos((c.lat * Math.PI) / 180) }
}

/** 고른 색: 다른 종류가 쓰는 색은 뺀다(고치는 중인 색은 남긴다). 다 쓰였으면 여섯 색을 모두 보인다. */
export const FREE_COLORS = [['#c2187e', '분홍'], ['#5a6600', '올리브'], ['#7d6e57', '모래'], ['#0b4f3a', '진초록'], ['#7b1e4b', '자주'], ['#3b4852', '먹색']] as const

export function colorChoices(kinds: Choice[], editing: Choice | null): [string, string][] {
  const used = new Set(kinds.filter((k) => k.id !== editing?.id).map((k) => k.color?.toLowerCase()))
  const own: [string, string][] = editing?.color && !FREE_COLORS.some(([c]) => c === editing.color?.toLowerCase()) ? [[editing.color.toLowerCase(), '지금 색']] : []
  const free = FREE_COLORS.map(([c, n]) => [c, n] as [string, string])
  const open = [...own, ...free].filter(([c]) => !used.has(c) || c === editing?.color?.toLowerCase())
  return (open.length ? open : free).slice(0, 6)
}
