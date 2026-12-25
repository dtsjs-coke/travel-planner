export interface Span {
  top: number
  bottom: number
  left: number
  right: number
  /** `data-toast-avoid` 안의 것 */
  card?: boolean
  /** 굴리는 화면 안에 있다(지금은 다 보여서 굴러가지 않더라도) */
  soft?: boolean
}

/**
 * 알림의 `bottom`(화면 아래에서 px). 아래부터 올라가며 아무것도 덮지 않는 첫 자리를 찾고,
 * 화면 꼭대기까지 자리가 없으면 `fallback()`.
 */
export function placeAbove(box: { height: number; left: number; right: number }, taken: Span[], screen: number, gap: number, fallback: () => number): number {
  const across = taken.filter((t) => t.left < box.right && t.right > box.left)
  let edge = screen - gap
  while (edge - box.height >= 8) {
    const hit = across.filter((t) => t.top < edge && t.bottom > edge - box.height)
    if (!hit.length) return Math.round(screen - edge)
    edge = Math.min(...hit.map((t) => t.top)) - 2
  }
  return fallback()
}
