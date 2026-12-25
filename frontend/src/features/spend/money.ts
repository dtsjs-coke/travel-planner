/** 지출 화면의 통화, 금액 글, 기기 기억. 합계와 정산은 서버 `expense_summary`를 그대로 쓴다. */
import type { Currency, TripBundle } from '../../types/models'

export interface Cur {
  code: string
  name: string
  decimals: number
  /** 화면에 보여 주는 환율 단위(100엔 = 920원) */
  per: number
}

const PER: Record<string, number> = { JPY: 100, VND: 1000, IDR: 1000 }

/** "다른 돈"에서 더할 때의 짧은 이름. 없으면 코드 */
export const SHORT_NAMES: Record<string, string> = {
  KRW: '원', JPY: '엔', USD: '달러', EUR: '유로', CNY: '위안', TWD: '대만 달러', HKD: '홍콩 달러', THB: '바트', VND: '동',
  PHP: '필리핀 페소', SGD: '싱가포르 달러', GBP: '파운드', AUD: '호주 달러', CAD: '캐나다 달러', CHF: '스위스 프랑', MYR: '링깃',
  IDR: '루피아', NZD: '뉴질랜드 달러', CZK: '코루나', HUF: '포린트', TRY: '리라', AED: '디르함', MOP: '파타카',
  MXN: '멕시코 페소', INR: '루피', LAK: '킵', KHR: '리엘',
}

export function curOf(currencies: Currency[], code: string): Cur {
  const found = currencies.find((c) => c.code === code)
  return {
    code,
    name: found?.name ?? SHORT_NAMES[code] ?? code,
    decimals: found?.decimals ?? (['KRW', 'JPY', 'VND'].includes(code) ? 0 : 2),
    per: PER[code] ?? 1,
  }
}

export function num(value: number, decimals = 0): string {
  return value.toLocaleString('ko-KR', { maximumFractionDigits: decimals })
}

/** 달러, 유로처럼 소수를 쓰는 통화는 소수가 있을 때 자릿수를 채운다(12.50달러) */
export function money(value: number, cur: Cur): string {
  const digits = Number.isInteger(value) ? 0 : cur.decimals
  return `${value.toLocaleString('ko-KR', { minimumFractionDigits: digits, maximumFractionDigits: cur.decimals })}${cur.name}`
}

/** 정산 통화의 금액 글 */
export function baseMoney(bundle: TripBundle): (value: number) => string {
  const cur = curOf(bundle.currencies, bundle.expense_summary.base_currency)
  return (value) => money(value, cur)
}

export function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    // 저장소가 막혀 있으면 다음에 처음 값으로 시작한다.
  }
}
