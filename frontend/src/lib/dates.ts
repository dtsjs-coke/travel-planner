/** 화면의 날짜 글. 입력은 "YYYY-MM-DD"이고 `toISOString()`은 쓰지 않는다. 셈은 `travelCalc.ts`. */
import { daysBetween, localDate } from './travelCalc.ts'

const WEEK = '일월화수목금토'

export function parseDate(value: string): Date {
  const [y, m, d] = value.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function addDays(value: string, n: number): string {
  const date = parseDate(value)
  date.setDate(date.getDate() + n)
  return localDate(date)
}

/** "1/16" */
export function monthDay(value: string): string {
  const d = parseDate(value)
  return `${d.getMonth() + 1}/${d.getDate()}`
}

/** "토" */
export function weekday(value: string): string {
  return WEEK[parseDate(value).getDay()]
}

/** "1월 16일 토요일" */
export function longDate(value: string): string {
  const d = parseDate(value)
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${weekday(value)}요일`
}

/** "2027.1.15 금 ~ 1.18 월". 날짜가 없으면 빈 글. */
export function rangeText(start: string | null, end: string | null): string {
  const from = start ?? end
  const to = end ?? start
  if (!from || !to) return ''
  const a = parseDate(from)
  const b = parseDate(to)
  const head = `${a.getFullYear()}.${a.getMonth() + 1}.${a.getDate()} ${weekday(from)}`
  if (from === to) return head
  const year = a.getFullYear() === b.getFullYear() ? '' : `${b.getFullYear()}.`
  return `${head} ~ ${year}${b.getMonth() + 1}.${b.getDate()} ${weekday(to)}`
}

/** 4 -> "3박 4일" */
export function nightsText(totalDays: number): string {
  return totalDays === 1 ? '당일치기' : `${totalDays - 1}박 ${totalDays}일`
}

/** "오늘", "어제", "3일 전", "12/22" */
export function agoText(value: string, today = localDate()): string {
  const n = daysBetween(value, today)
  return n <= 0 ? '오늘' : n === 1 ? '어제' : n < 7 ? `${n}일 전` : monthDay(value)
}

/** 위쪽 띠의 `savedAt`: "오늘 13:05", "어제 22:10", "12/20" */
export function savedAtText(savedAt: number, now = new Date()): string {
  const date = new Date(savedAt)
  const day = localDate(date)
  const n = daysBetween(day, localDate(now))
  if (n > 1 || n < 0) return monthDay(day)
  const time = `${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`
  return `${n === 0 ? '오늘' : '어제'} ${time}`
}
