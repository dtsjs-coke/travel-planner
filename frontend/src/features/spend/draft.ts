/** 지출 적기 시트의 적던 값과 처음 값(명세 12.1). */
import { addDays, monthDay, weekday } from '../../lib/dates'
import { localDate } from '../../lib/travelCalc'
import type { Choice, Expense, ItineraryItem, TripBundle } from '../../types/models'
import { legExpenseTitle, type findLeg } from '../plan/route'
import { read } from './money'

export interface Draft {
  amount: string
  title: string
  currency: string
  /** 손으로 적은 "100엔은 몇 원" 칸. null이면 손대지 않음 */
  rateText: string | null
  /** 카드 명세서에 찍힌 정산 통화 금액 */
  base: string
  payer: number | null
  split: number[]
  method: number | null
  category: number | null
  /** 내용으로 종류를 골라 주는 중. 직접 고르면 false */
  autoCategory: boolean
  date: string
  item: number | null
  memo: string
}

export const methodKey = 'travel:spend:method'
export const currencyKey = (tripId: number) => `travel:spend:cur:${tripId}`

/** 천 단위 쉼표. 적는 도중의 점과 끝의 0은 그대로 둔다. */
export function tidyAmount(text: string, decimals = 2): string {
  const raw = text.normalize('NFKC').replace(/[^\d.]/g, '')
  const [head, ...rest] = raw.split('.')
  const int = head ? Number(head).toLocaleString('ko-KR') : ''
  if (!raw.includes('.')) return int
  // 소수를 안 쓰는 통화에서는 점을 남겨 저장할 때 까닭을 알린다.
  return `${int}.${rest.join('').slice(0, Math.max(decimals, 2))}`
}

export const amountText = (value: number) => tidyAmount(String(value), 3)

export function dateLabel(date: string): string {
  const today = localDate()
  if (date === today) return '오늘'
  if (date === addDays(today, -1)) return '어제'
  return `${monthDay(date)} ${weekday(date)}`
}

/** 낱말로 고르기(샘플의 `CATS`). `Choice.key`로 잇는다. */
const WORDS: [string, RegExp][] = [
  ['meal', /밥|점심|저녁|아침|라멘|라면|우동|소바|초밥|스시|오코노미|타코야키|쿠시카츠|돈카츠|카레|규동|식당|고기|도시락|국수|찜닭|맛집|간식|편의점/],
  ['cafe', /카페|커피|디저트|케이크|빙수|빵|아이스크림|말차/],
  ['drink', /술|맥주|이자카야|하이볼|와인|사케|칵테일/],
  ['lodging', /숙소|호텔|료칸|숙박|게스트하우스|에어비앤비/],
  ['transport', /택시|버스|열차|지하철|전철|기차|항공|비행기|교통|렌터카|주유|통행료|패스/],
  ['admission', /입장|박물관|미술관|전시|전망대|입장권|성 /],
  ['activity', /체험|투어|놀이|유니버설|수족관|온천|스키|크루즈/],
  ['shopping', /기념품|선물|쇼핑|면세|드럭|약국|옷|신발/],
]

const categoryByKey = (choices: Choice[], key: string | undefined) =>
  choices.find((c) => c.kind === 'expense_category' && c.key === key && !c.is_archived)?.id ?? null

export function guessCategory(choices: Choice[], title: string): number | null {
  const text = ` ${title} `
  const own = choices.find((c) => c.kind === 'expense_category' && c.key === null && !c.is_archived && title.includes(c.name))
  return own?.id ?? categoryByKey(choices, WORDS.find(([, re]) => re.test(text))?.[0])
}

export function itemCategory(choices: Choice[], item: ItineraryItem): number | null {
  const text = item.place_category ?? item.category ?? ''
  const rules: [RegExp, string][] = [
    [/박물관|미술관|성$|전망대|절$|신사|동물원|수족관|궁전/, 'admission'],
    [/시장|음식점/, 'meal'],
    [/카페/, 'cafe'],
    [/숙소/, 'lodging'],
    [/역$|공항/, 'transport'],
    [/쇼핑/, 'shopping'],
  ]
  return categoryByKey(choices, rules.find(([re]) => re.test(text))?.[1])
}

export function allItems(bundle: TripBundle) {
  return bundle.days.flatMap((day) => day.items.map((item) => ({ item, date: day.date })))
}

export function newDraft(bundle: TripBundle, me: number | null, itemId: number | null, leg: ReturnType<typeof findLeg> = null): Draft {
  const today = localDate()
  const found = itemId === null ? undefined : allItems(bundle).find((x) => x.item.id === itemId)
  const end = bundle.trip.end_date
  const fallbackDate = end && today > end ? end : today
  const live = bundle.currencies.filter((c) => !c.is_archived).map((c) => c.code)
  const last = read(currencyKey(bundle.trip.id))
  const methods = bundle.choices.filter((c) => c.kind === 'payment_method' && !c.is_archived)
  const lastMethod = Number(read(methodKey))
  const people = [...bundle.participants]
  const category = leg ? categoryByKey(bundle.choices, 'transport') : found ? itemCategory(bundle.choices, found.item) : null
  return {
    amount: '',
    title: leg ? legExpenseTitle(leg.from, leg.to) : found?.item.title ?? '',
    currency: (last && live.includes(last) ? last : null) ?? bundle.trip.local_currency ?? bundle.trip.currency,
    rateText: null,
    base: '',
    payer: me !== null && people.includes(me) ? me : (people[0] ?? null),
    split: people,
    method: (methods.find((c) => c.id === lastMethod) ?? methods.find((c) => c.key === 'credit_card') ?? methods[0])?.id ?? null,
    category,
    autoCategory: !leg && category === null,
    // 지난 날의 장소에서 열면 그날
    date: leg?.day.date ?? (found && found.date <= today ? found.date : fallbackDate),
    item: found?.item.id ?? null,
    memo: '',
  }
}

export function editDraft(expense: Expense): Draft {
  return {
    amount: amountText(expense.amount),
    title: expense.title,
    currency: expense.currency,
    rateText: null,
    base: expense.fx_source === 'charged' && expense.base_amount !== null ? amountText(expense.base_amount) : '',
    payer: expense.payer_id,
    split: expense.shares.map((s) => s.person_id),
    method: expense.payment_method_id,
    category: expense.category_id,
    autoCategory: false,
    date: expense.spent_on,
    item: expense.itinerary_item_id,
    memo: expense.memo ?? '',
  }
}
