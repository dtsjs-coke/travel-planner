/**
 * 누른 자리에서 고를 표식을 정한다. 지도 표식은 누르는 상자가 서로 겹치므로
 * 어느 상자가 눌렸는지가 아니라 누른 자리로 판단한다. 화면을 만지지 않는 순수 함수.
 */
export interface Target {
  id: string
  x: number
  y: number
  /** 작은 점: 큰 표식보다 뒤로 밀린다 */
  small?: boolean
}
export interface LabelBox {
  id: string
  box: [number, number, number, number]
}

/** 그려진 모양 위를 눌렀다고 보는 거리(px) */
const ON_MARK = 14
const ON_DOT = 7
/** 작은 점에 얹는 거리(px) */
const BEHIND = 6
/** 이보다 멀면 아무것도 고르지 않는다 */
const REACH = 32

export function nearestAt(p: { x: number; y: number }, targets: Target[], labels: LabelBox[] = []): string | null {
  let on: [string, number] | null = null
  let near: [string, number] | null = null
  for (const t of targets) {
    const d = Math.hypot(t.x - p.x, t.y - p.y)
    const score = d + (t.small ? BEHIND : 0)
    if (d <= (t.small ? ON_DOT : ON_MARK) && (!on || score < on[1])) on = [t.id, score]
    if (score <= REACH && (!near || score < near[1])) near = [t.id, score]
  }
  if (on) return on[0]
  const label = labels.find(({ box: [l, t, r, b] }) => p.x >= l && p.x <= r && p.y >= t && p.y <= b)
  return label?.id ?? near?.[0] ?? null
}

/** 화면에서 이만큼 안이면 같은 자리(같은 건물). 손으로 가려 누를 수 없다 */
const SAME_SPOT = 4

/** 겹친 더미에서 이미 고른 곳이 있으면 그다음 것, 아니면 `id` 그대로 */
export function nextInStack(id: string, picked: string | null, targets: Target[]): string {
  const at = targets.find((t) => t.id === id)
  if (!at) return id
  const stack = targets.filter((t) => Math.hypot(t.x - at.x, t.y - at.y) <= SAME_SPOT)
  const now = stack.findIndex((t) => t.id === picked)
  return now < 0 ? id : stack[(now + 1) % stack.length].id
}
