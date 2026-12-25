/** 날짜 색(명세 4.2). 10일차부터 처음으로 돌아가며 항상 숫자를 함께 보인다. */
export const DAY_COLORS = [
  '#0b3f91', '#0e8449', '#c44f00', '#0f7ab8', '#8442a6', '#6b3f0c', '#5a6600', '#c2187e', '#7d6e57',
] as const

/** `index`는 0부터(1일차 = 0). */
export function dayColor(index: number): string {
  return DAY_COLORS[((index % 9) + 9) % 9]
}
