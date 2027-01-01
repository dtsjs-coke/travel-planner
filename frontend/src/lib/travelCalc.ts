/** 화면에서 쓰는 순수 계산. 서버를 부르지 않는다. */

// --- 거리 ---------------------------------------------------------------------

export interface LatLng {
  lat: number | null
  lng: number | null
}

/** 직선거리에 곱해 실제 이동 거리를 어림한다. */
export const DETOUR_FACTOR = 1.3

export function straightDistanceM(a: LatLng, b: LatLng): number | null {
  if (a.lat === null || a.lng === null || b.lat === null || b.lng === null) return null
  const rad = Math.PI / 180
  const dLat = (b.lat - a.lat) * rad
  const dLng = (b.lng - a.lng) * rad
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** 이동 거리 어림값(m). 좌표가 없으면 null. */
export function estimateTravelM(a: LatLng, b: LatLng): number | null {
  const straight = straightDistanceM(a, b)
  return straight === null ? null : straight * DETOUR_FACTOR
}

/** 850 -> "850m", 1234 -> "1.2km", 15600 -> "16km" */
export function formatDistance(meters: number): string {
  const tens = Math.round(meters / 10) * 10
  if (tens < 1000) return `${tens}m`
  const km = meters / 1000
  return km < 10 ? `${km.toFixed(1)}km` : `${Math.round(km)}km`
}

// --- 금액 ---------------------------------------------------------------------

export const MAX_AMOUNT = 1e12

export type AmountParse =
  | { ok: true; value: number }
  | { ok: false; reason: 'empty' | 'not_a_number' | 'too_many_decimals' | 'too_large' }

/** 입력 글자를 금액으로. `decimals`는 통화의 자릿수(원 0, 달러 2). 쉼표와 공백은 무시한다. */
export function parseAmount(input: string, decimals: number): AmountParse {
  const text = input.normalize('NFKC').replace(/[,\s]/g, '')
  if (!text) return { ok: false, reason: 'empty' }
  const match = /^(\d*)(?:\.(\d*))?$/.exec(text)
  if (!match || !(match[1] || match[2])) return { ok: false, reason: 'not_a_number' }
  // 끝의 0은 자릿수로 세지 않는다("100.0"원은 100원).
  if ((match[2] ?? '').replace(/0+$/, '').length > decimals) return { ok: false, reason: 'too_many_decimals' }
  const value = Number(text)
  if (value > MAX_AMOUNT) return { ok: false, reason: 'too_large' }
  return { ok: true, value }
}

/** 서버와 같은 반올림(5는 올림). 0.5 경계에서 이진 소수 오차를 없앤다. */
export function roundHalfUp(value: number, decimals: number): number {
  const scale = 10 ** decimals
  return Math.round(Number((value * scale).toPrecision(15))) / scale
}

/** 저장 전에 보여 줄 정산 금액. 환율(`쓴 통화 1 = 정산 통화 fxRate`)이 없으면 null. */
export function previewBaseAmount(amount: number, fxRate: number | null, baseDecimals: number): number | null {
  if (fxRate === null || !Number.isFinite(fxRate) || fxRate <= 0 || !Number.isFinite(amount)) return null
  return roundHalfUp(amount * fxRate, baseDecimals)
}

// --- 날짜 ---------------------------------------------------------------------

/** 기기 시간대의 "YYYY-MM-DD". `toISOString()`은 UTC라 쓰지 않는다. */
export function localDate(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** b - a (일). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000)
}

export type TripStatus =
  | { phase: 'undated' }
  | { phase: 'upcoming'; daysUntil: number; totalDays: number }
  | { phase: 'ongoing'; dayNumber: number; totalDays: number }
  | { phase: 'past'; daysSince: number; totalDays: number }

export function tripStatus(
  trip: { start_date: string | null; end_date: string | null },
  today: string = localDate(),
): TripStatus {
  const start = trip.start_date ?? trip.end_date
  const end = trip.end_date ?? trip.start_date
  if (!start || !end) return { phase: 'undated' }
  const totalDays = daysBetween(start, end) + 1
  if (today < start) return { phase: 'upcoming', daysUntil: daysBetween(today, start), totalDays }
  if (today > end) return { phase: 'past', daysSince: daysBetween(end, today), totalDays }
  return { phase: 'ongoing', dayNumber: daysBetween(start, today) + 1, totalDays }
}

/** 다음 갈 곳: 오늘 날짜에서 `visited_at`이 없는 첫 장소. 없으면 null. */
export function findNextPlace<I extends { position: number; visited_at: string | null; departure_from_id?: number | null }>(
  days: { date: string; items: I[] }[],
  today: string = localDate(),
): I | null {
  const day = days.find((d) => d.date === today)
  if (!day) return null
  return [...day.items].sort((a, b) => a.position - b.position).find((item) => !item.departure_from_id && !item.visited_at) ?? null
}
