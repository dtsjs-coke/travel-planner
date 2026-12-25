/** 지도 위 배치 셈(8.2). 구글 지도 객체 없이 시험할 수 있게 숫자만 다룬다. */
import { straightDistanceM } from '../../lib/travelCalc.ts'
import type { LatLng } from '../shell/mapTypes'

/** 확대 수준 `zoom`에서의 세계 좌표(px, 메르카토르) */
export function project({ lat, lng }: LatLng, zoom: number) {
  const scale = 256 * 2 ** zoom
  const sin = Math.min(0.9999, Math.max(-0.9999, Math.sin((lat * Math.PI) / 180)))
  return { x: ((lng + 180) / 360) * scale, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale }
}

/** 공항처럼 혼자 먼 곳은 빼고 맞춘다: 가운데값에서의 거리가 가운데값의 5배와 6km를 모두 넘는 곳 */
export function corePoints<P extends LatLng>(points: P[]): P[] {
  if (points.length < 3) return points
  const mid = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]
  const center = { lat: mid(points.map((p) => p.lat)), lng: mid(points.map((p) => p.lng)) }
  const distance = points.map((p) => straightDistanceM(center, p) ?? 0)
  const limit = Math.max(mid(distance) * 5, 6000)
  const keep = points.filter((_, i) => distance[i] <= limit)
  return keep.length > 1 ? keep : points
}

/** 전체 보기의 맞춤 대상. 혼자 먼 곳은 빼되, 하루가 통째로 빠지는 날은 그대로 둔다(도시를 옮기는 여행). */
export function coreByDay<P extends LatLng & { dayIndex: number }>(points: P[]): P[] {
  const core = new Set(corePoints(points))
  const covered = new Set([...core].map((p) => p.dayIndex))
  return points.filter((p) => core.has(p) || !covered.has(p.dayIndex))
}

/** 여러 날에 들르는 같은 곳(숙소 등): 이름이 같고 50m 안 */
export function samePlace(a: LatLng & { name: string }, b: LatLng & { name: string }): boolean {
  return a.name === b.name && (straightDistanceM(a, b) ?? Infinity) < 50
}

export interface LabelInput extends LatLng {
  id: number
  name: string
  /** 표식 반지름 */
  r: number
  /** 작을수록 먼저 자리를 준다 */
  rank: number
}

export type LabelSide = 'below' | 'above' | 'right' | 'left'

type Box = [number, number, number, number]

const hits = ([l, t, r, b]: Box, [x, y, w, h]: Box) => l < w && r > x && t < h && b > y

/** 13px 굵은 글자의 어림 너비. 한글은 넓고 숫자와 빈칸은 좁다 */
const textWidth = (name: string) => [...name].slice(0, 14).reduce((n, c) => n + (c.charCodeAt(0) > 0x2e80 ? 12 : 7.5), 4)

/**
 * 이름표 자리를 아래, 위, 오른쪽, 왼쪽 차례로 찾고 모두 겹치면 뺀다. 고른 곳과 꼭 갈 곳(rank 1 이하)은
 * 작은 점은 덮어도 된다. 같은 곳의 이름은 하나만 붙인다. 이름을 보일 id와 방향을 돌려준다(rank 0은 늘 보인다).
 */
export function placeLabels(items: LabelInput[], zoom: number): Map<number, LabelSide> {
  const markers = items.map((p) => {
    const { x, y } = project(p, zoom)
    return { id: p.id, small: p.r <= 6, box: [x - p.r, y - p.r, x + p.r, y + p.r] as Box }
  })
  const labels: Box[] = []
  const shown = new Map<number, LabelSide>()
  const named: LabelInput[] = []
  for (const p of [...items].sort((a, b) => a.rank - b.rank)) {
    if (!p.name || named.some((n) => samePlace(n, p))) continue
    const { x, y } = project(p, zoom)
    const w = textWidth(p.name)
    const sides: [LabelSide, Box][] = [
      ['below', [x - w / 2, y + p.r + 2, x + w / 2, y + p.r + 19]],
      ['above', [x - w / 2, y - p.r - 26, x + w / 2, y - p.r - 9]],
      ['right', [x + p.r + 4, y - 8, x + p.r + 4 + w, y + 9]],
      ['left', [x - p.r - 4 - w, y - 8, x - p.r - 4, y + 9]],
    ]
    const free = (box: Box, overDots: boolean) =>
      !labels.some((o) => hits(box, o)) && !markers.some((m) => m.id !== p.id && !(overDots && m.small) && hits(box, m.box))
    const found =
      sides.find(([, box]) => free(box, false)) ??
      (p.rank <= 1 ? sides.find(([, box]) => free(box, true)) : undefined) ??
      (p.rank === 0 ? sides[0] : undefined)
    if (!found) continue
    labels.push(found[1])
    named.push(p)
    shown.set(p.id, found[0])
  }
  return shown
}

export interface EdgeSpot {
  /** 알약 가운데 자리(지도 왼쪽 위 기준 px) */
  x: number
  y: number
  /** 화살표 방향(도) */
  angle: number
}

/** 화면 밖 장소의 알약 자리. 화면 안이면 null */
export function edgeSpot(point: LatLng, center: LatLng, zoom: number, width: number, height: number, pill = 140): EdgeSpot | null {
  const p = project(point, zoom)
  const c = project(center, zoom)
  const dx = p.x - c.x
  const dy = p.y - c.y
  if (Math.abs(dx) <= width / 2 && Math.abs(dy) <= height / 2) return null
  const scale = Math.min((width / 2 - pill / 2 - 8) / Math.abs(dx || 1), (height / 2 - 40) / Math.abs(dy || 1))
  return { x: width / 2 + dx * scale, y: height / 2 + dy * scale, angle: (Math.atan2(dy, dx) * 180) / Math.PI }
}
