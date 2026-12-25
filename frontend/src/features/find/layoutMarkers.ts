/** 표식 겹침 처리(명세 부록 C). 화면을 만지지 않는 순수 함수라 따로 시험할 수 있다. */
export interface Spot {
  key: string
  name: string
  lat: number
  lng: number
  /** 그 종류 안에서 몇 번째로 인기 있는가(0부터). 담은 곳은 0 */
  rank: number
  saved: boolean
}
export type Side = 'right' | 'left' | 'below' | 'above'
export type Box = [number, number, number, number]
/** 지금 보이는 지도. `covers`는 지도 위를 덮은 것(지역 칸, 확대 단추 등)의 화면 px */
export interface View {
  width: number
  height: number
  center: { lat: number; lng: number }
  covers: Box[]
}
export interface MarkerLayout {
  /** dx, dy는 겹쳐서 비켜 그린 거리(px). 0이면 제자리 */
  big: { key: string; label: string | null; side: Side; dx: number; dy: number; at: { lat: number; lng: number } }[]
  small: string[]
  /** 못 그린 곳을 묶은 "+N". dx, dy는 묶음 가운데에서 비켜난 거리(px) */
  heaps: { lat: number; lng: number; dx: number; dy: number; at: { lat: number; lng: number }; keys: string[] }[]
  /** 반경 글자를 놓을 `tagSpots`의 차례. 없으면 -1 */
  tag: number
}

/** 종류마다 이 순위까지(와 담은 곳)는 겹치면 옆으로 비켜서라도 크게 그린다. */
const FAMOUS = 3
const NUDGES = [18, 26, 34]
/** 이 순위까지는 이름표 자리도 먼저 잡아 둔다(뒤의 표식이 덮지 않게). */
const NAMED = 2

const cut = (s: string, n: number) => ([...s].length > n ? [...s].slice(0, n).join('') + '…' : s)
const around = (x: number, y: number, w: number, h: number): Box => [x - w, y - h, x + w, y + h]
const hits = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]

/**
 * 화면을 만지지 않는다. 큰 자리와 이름표는 고른 곳, 담은 곳, 각 종류의 1위, 2위… 순서로 준다.
 * `view`를 주면 덮인 자리와 화면 밖을 피한다. 끌기만 해도 덮인 자리가 달라지므로 지도가 멈출 때마다 부른다.
 */
export function layoutMarkers(
  spots: Spot[],
  zoom: number,
  center: { lat: number; lng: number },
  selectedKey: string | null,
  textWidth: (text: string) => number,
  view?: View,
  tagSpots: { lat: number; lng: number }[] = [],
): MarkerLayout {
  const world = 256 * 2 ** zoom
  const px = (p: { lat: number; lng: number }) => {
    const s = Math.sin((p.lat * Math.PI) / 180)
    return { x: world * (p.lng / 360 + 0.5), y: world * (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) }
  }
  const ll = (x: number, y: number) => ({
    lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / world))) * 180) / Math.PI,
    lng: (x / world - 0.5) * 360,
  })
  const c = px(center)
  const mid = view && px(view.center)
  const left = mid ? mid.x - view.width / 2 : -Infinity
  const top = mid ? mid.y - view.height / 2 : -Infinity
  const screen: Box = view ? [left, top, left + view.width, top + view.height] : [-Infinity, -Infinity, Infinity, Infinity]
  const covers: Box[] = view ? view.covers.map((b) => [b[0] + left, b[1] + top, b[2] + left, b[3] + top]) : []
  /** 화면 안에 다 들어오고 덮이지 않는가 */
  const open = (r: Box) => r[0] >= screen[0] && r[1] >= screen[1] && r[2] <= screen[2] && r[3] <= screen[3] && !covers.some((t) => hits(r, t))
  const onScreen = (q: { x: number; y: number }) => q.x >= screen[0] && q.x <= screen[2] && q.y >= screen[1] && q.y <= screen[3]

  const all = spots
    .map((p) => {
      const at = px(p)
      return { p, x: at.x, y: at.y, tx: at.x, ty: at.y, on: p.key === selectedKey }
    })
    .sort((a, b) => Number(b.on) - Number(a.on) || Number(b.p.saved) - Number(a.p.saved) || a.p.rank - b.p.rank)
  type Q = (typeof all)[number]
  const apart = (list: { x: number; y: number }[], q: { x: number; y: number }, gap: number) =>
    list.every((o) => Math.hypot(o.x - q.x, o.y - q.y) > gap)

  // 이름표 자리: 오른쪽, 왼쪽, 아래, 위 가운데 빈 곳. 없으면 붙이지 않는다(고른 곳은 꼭 붙인다).
  const labelAt = (q: Q, used: Box[]) => {
    const text = cut(q.p.name, q.on ? 16 : 10)
    const w = textWidth(text) + 4
    const r = q.on ? 27 : 15
    const sides: [Side, Box][] = [
      ['right', [q.x + r + 4, q.y - 9, q.x + r + 4 + w, q.y + 9]],
      ['left', [q.x - r - 4 - w, q.y - 9, q.x - r - 4, q.y + 9]],
      ['below', [q.x - w / 2, q.y + r + 2, q.x + w / 2, q.y + r + 20]],
      ['above', [q.x - w / 2, q.y - r - 19, q.x + w / 2, q.y - r - 1]],
    ]
    const found =
      sides.find(([, box]) => open(box) && !used.some((t) => hits(box, t))) ??
      (q.on ? (sides.find(([, box]) => open(box)) ?? sides[2]) : undefined)
    return found && { text, side: found[0], box: found[1] }
  }

  // 1) 큰 표식: 서로 29px, 가운데 표시와 25px 넘게 떨어질 때만. 덮인 자리와 먼저 잡은 이름표 위에는 놓지 않는다.
  const big: Q[] = []
  const named = new Map<Q, NonNullable<ReturnType<typeof labelAt>>>()
  const reserved: Box[] = []
  const free = (box: Box) => !reserved.some((t) => hits(box, t))
  const fits = (q: { x: number; y: number }) => {
    const box = around(q.x, q.y, 14, 14)
    return apart(big, q, 29) && apart([c], q, 25) && free(box) && (!onScreen(q) || open(box))
  }
  const markBox = (q: Q) => around(q.x, q.y, q.on ? 22 : 14, q.on ? 22 : 14)
  for (const q of all) {
    const famous = q.p.saved || q.p.rank < FAMOUS
    let placed = q.on || fits(q)
    if (!placed && famous && onScreen(q)) {
      // 유명한 곳은 가운데에서 바깥쪽 방향부터 비켜 놓을 자리를 찾는다.
      const out = Math.atan2(q.ty - c.y, q.tx - c.x)
      const turns = [0, 1, -1, 2, -2, 3, -3, 4].map((i) => out + (i * Math.PI) / 4)
      const at = NUDGES.flatMap((r) => turns.map((t) => ({ x: q.tx + r * Math.cos(t), y: q.ty + r * Math.sin(t) }))).find(fits)
      if (at) {
        q.x = at.x
        q.y = at.y
        placed = true
      }
    }
    if (!placed) continue
    big.push(q)
    if (q.on || ((q.p.saved || q.p.rank < NAMED) && onScreen(q))) {
      const label = labelAt(q, [...big.map(markBox), ...reserved, around(c.x, c.y, 13, 13)])
      if (label) {
        named.set(q, label)
        reserved.push(label.box)
      }
    }
  }

  // 2) 작은 표식, 그래도 자리가 없으면 46px 안에서 묶음
  const small: Q[] = []
  const heaps: { x: number; y: number; n: Q[] }[] = []
  const bigSet = new Set(big)
  for (const q of all) {
    if (bigSet.has(q)) continue
    const room = big.every((b) => Math.hypot(b.x - q.x, b.y - q.y) > (b.on ? 30 : 20)) && apart(small, q, 14) && apart([c], q, 18)
    if (room && free(around(q.x, q.y, 7, 7))) {
      small.push(q)
      continue
    }
    const near = heaps.find((h) => Math.hypot(h.x - q.x, h.y - q.y) < 46)
    if (near) {
      near.n.push(q)
      near.x += (q.x - near.x) / near.n.length
      near.y += (q.y - near.y) / near.n.length
    } else heaps.push({ x: q.x, y: q.y, n: [q] })
  }

  const taken: Box[] = [...big.map(markBox), around(c.x, c.y, 13, 13), ...reserved]
  const clear = (r: Box) => !taken.some((t) => hits(r, t))

  // 3) 반경 글자: 표식, 덮인 곳과 겹치지 않는 첫 자리
  const tagBox = (i: number) => {
    const p = px(tagSpots[i])
    return around(p.x, p.y, 28, 14)
  }
  let tag = tagSpots.findIndex((_, i) => clear(tagBox(i)) && open(tagBox(i)))
  // 빈 자리가 없으면 표식과는 겹치더라도 덮이지 않는 곳에 놓는다. 그것도 없으면 그리지 않는다.
  if (tag < 0) tag = tagSpots.findIndex((_, i) => open(tagBox(i)) && free(tagBox(i)))
  if (tag >= 0) taken.push(tagBox(tag))

  // 4) 셋 이상 묶이면 "+N", 둘 이하면 그냥 작은 표식으로
  const out: MarkerLayout = { big: [], small: small.map((q) => q.p.key), heaps: [], tag }
  for (const h of heaps) {
    if (h.n.length < 3) {
      out.small.push(...h.n.map((q) => q.p.key))
      continue
    }
    const w = textWidth(`+${h.n.length}`) + 16
    const seen = onScreen(h)
    const at = rings().find(([dx, dy]) => {
      const box = around(h.x + dx, h.y + dy, w / 2, 13)
      return clear(box) && (!seen || open(box))
    })
    if (!at) continue // 놓을 자리가 없으면 그리지 않는다. 수는 종류 단추와 목록에 있다
    taken.push(around(h.x + at[0], h.y + at[1], w / 2, 13))
    out.heaps.push({ ...ll(h.x, h.y), dx: at[0], dy: at[1], at: ll(h.x + at[0], h.y + at[1]), keys: h.n.map((q) => q.p.key) })
  }

  // 5) 남은 이름표
  for (const q of big) {
    let label = named.get(q)
    if (!label) {
      label = labelAt(q, taken)
      if (label) taken.push(label.box)
    }
    out.big.push({ key: q.p.key, label: label?.text ?? null, side: label?.side ?? 'below', dx: q.x - q.tx, dy: q.y - q.ty, at: q.x === q.tx && q.y === q.ty ? { lat: q.p.lat, lng: q.p.lng } : ll(q.x, q.y) })
  }
  return out
}

/** 묶음 자리에서 10px씩 130px까지, 30도씩 돌며 찾는다 */
function rings(): [number, number][] {
  const out: [number, number][] = [[0, 0]]
  for (let r = 10; r <= 130; r += 10)
    for (let a = 0; a < 360; a += 30) out.push([r * Math.cos((a * Math.PI) / 180), r * Math.sin((a * Math.PI) / 180)])
  return out
}
