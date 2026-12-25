import { daysBetween } from '../../lib/travelCalc'

export const MAX_DAYS = 90

/** 가는 날, 오는 날의 문제. 없으면 빈 글 */
export function dateProblem(start: string, end: string): string {
  if (!start || !end) return '가는 날과 오는 날을 모두 골라 주세요.'
  if (start < '2000-01-01' || end > '2100-12-31') return '연도를 다시 확인해 주세요.'
  if (end < start) return '오는 날이 가는 날보다 빨라요. 오는 날을 다시 골라 주세요.'
  return daysBetween(start, end) >= MAX_DAYS ? `한 번에 ${MAX_DAYS}일까지 만들 수 있어요.` : ''
}
