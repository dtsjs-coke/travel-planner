export interface Trip {
  id: number
  name: string
  destination: string | null
  start_date: string | null
  end_date: string | null
  currency: string
  /** 여행 가이드 페이지의 팁/추천 메모(ADR-0015). 여러 줄 자유 텍스트, 최대 5000자. 없으면 null.
   * 두 사람이 공유하는 값이라 DB에 저장된다(브라우저 저장 아님). */
  travel_tips: string | null
  /** 여행지 통화. 새 지출의 기본 통화(`currency`는 정산 통화). */
  local_currency: string | null
  created_at: string
  updated_at: string
}

export interface TripDetail extends Trip {
  days: Day[]
}

export interface Day {
  id: number
  trip_id: number
  date: string
  label: string | null
  sort_order: number
}

/** 여행 기간(PATCH)을 벗어나게 된 기존 Day. `item_count`는 그 Day에 딸린 일정 수로,
 * 삭제 확인 모달에서 "일정 N개도 함께 사라진다"고 경고하는 데 쓴다. */
export interface OutOfRangeDay extends Day {
  item_count: number
}

/** `PATCH /api/trips/{id}` 응답. `TripDetail`의 상위집합이라 날짜를 안 건드리는
 * 호출부는 추가 필드를 무시하면 그대로 동작한다. */
export interface TripUpdateResult extends TripDetail {
  /** 이번 PATCH로 새로 생성된 Day의 id */
  added_day_ids: number[]
  /** 새 기간을 벗어난 기존 Day (서버는 지우지 않음 — 사용자 확인 후 `deleteDay()`로 개별 삭제) */
  out_of_range_days: OutOfRangeDay[]
}

export type ItemSource = 'google_places' | 'manual'

/** 여행(Trip) 단위 준비물 체크리스트 항목. Day에 귀속되지 않는다(ADR-0003). */
export interface ChecklistItem {
  id: number
  trip_id: number
  text: string
  is_checked: boolean
  kind: ChecklistKind
  due_date: string | null
  /** null이면 "같이" */
  assignee_id: number | null
  created_at: string
}

export interface ItineraryItem {
  is_lodging?: boolean
  departure_from_id?: number | null
  archive_group?: string | null
  id: number
  day_id: number
  position: number
  title: string
  category: string | null
  source: ItemSource
  place_id: string | null
  address: string | null
  lat: number | null
  lng: number | null
  start_time: string | null
  end_time: string | null
  notes: string | null
  cost_amount: number | null
  cost_currency: string | null
  /** 결제자 **슬롯 키**("participant_1"/"participant_2") 또는 미지정(null). 표시 이름이 아니다 —
   * 이름은 `/api/settings`(`AppSettings`)에서 조회해 붙인다(ADR-0007). */
  paid_by: string | null
  url: string | null
  /** 사람이 읽는 장소 분류("문화센터"). 등록 시점에 구글이 채워주거나(추가 비용 0), 없으면
   * 사용자가 상세보기에서 직접 입력한다(ADR-0011). */
  place_category: string | null
  /** 지역명("광주광역시 동구"). 사용자가 직접 고칠 수 있다(ADR-0011). */
  region_name: string | null
  /** 필수 방문 표시(ADR-0015). 여행 가이드의 큰 마커/별표 + "필수 명소만" 필터 기준. 기본 false. */
  is_must_visit: boolean
  /** 다녀왔어요를 누른 시각(UTC). */
  visited_at: string | null
  /** 관심 장소에서 넣었을 때. `saved_places`에 없는 id면 "연결 없음". */
  saved_place_id: number | null
  /** 이 장소로 오는 길(ADR-0020). 바로 앞 장소가 `leg_from_id`일 때만 쓴다: `features/plan/route.ts`의 `legOf`. 옛 사본에는 없다. */
  leg_from_id?: number | null
  leg_mode?: LegMode | null
  leg_memo?: string | null
}

export type LegMode = 'walk' | 'rail' | 'bus' | 'taxi' | 'car' | 'flight' | 'ferry'

/** 장소 사이의 메모(ADR-0020). 자리는 `features/plan/route.ts`의 `memoSlots`가 정한다. */
export interface RouteMemo {
  id: number
  day_id: number
  /** 이 장소 바로 뒤. 그날에 없는 장소면 `position`번째 장소 뒤 */
  after_item_id: number | null
  position: number
  text: string
  /** "09:05:00" */
  time: string | null
  created_at: string
  updated_at: string
}

/** 마스터 환경설정의 참가자 한 명. `key`는 저장/전송에, `name`은 표시에 쓴다. */
export interface Participant {
  key: string
  name: string
}

export interface AppSettings {
  participants: Participant[]
  /** 일정 AI 정렬 기능 온/오프(ADR-0012). 꺼져 있으면 Day 편집 화면의 "AI 정렬" 진입점을
   * 프론트가 먼저 숨기고, 서버도 같은 값으로 관련 API를 403으로 막는다. */
  route_sort_enabled: boolean
  /** AI 번역(유료 · Gemini) 온/오프(ADR-0014). 기본 false. 꺼져 있으면 서버가 403으로 막는다. */
  ai_translate_enabled: boolean
}

export interface ParticipantTotal {
  participant: Participant
  paid: number
  item_count: number
}

/** "from_participant가 to_participant에게 amount를 주면 정산 끝". */
export interface Transfer {
  from_participant: Participant
  to_participant: Participant
  amount: number
}

export interface CurrencyBucket {
  currency: string
  amount: number
  item_count: number
}

/** `GET /api/trips/{trip_id}/settlement` 응답. 저장되지 않고 매번 계산된다(ADR-0006).
 *
 * `transfer`가 null이면 정산할 것이 없다는 뜻(에러 아님). `unassigned_*`/`excluded_currencies`는
 * 정산에서 제외된 지출이라 화면에 반드시 안내해야 한다(결제자 미지정 / 통화 혼합).
 */
export interface SettlementResult {
  trip_id: number
  currency: string
  participants: Participant[]
  per_person: ParticipantTotal[]
  total: number
  per_person_share: number
  transfer: Transfer | null
  unassigned_amount: number
  unassigned_item_count: number
  excluded_currencies: CurrencyBucket[]
  has_mixed_currency: boolean
}

// --- v2 (명세 16장) -----------------------------------------------------------
// 날짜 "YYYY-MM-DD", 시각(*_at)은 UTC "...Z", 금액은 통화의 보통 단위 숫자.

export type ChoiceKind = 'payment_method' | 'expense_category' | 'place_category'
export type FxSource = 'same' | 'auto' | 'manual' | 'charged' | 'none'
export type NoteKind = 'booking' | 'transport' | 'food' | 'caution' | 'other'
export type NearbyKey = 'heritage' | 'museum' | 'park' | 'market' | 'nature' | 'sight'
export type ChecklistKind = 'pack' | 'todo'

/** `GET /api/trips` 한 건 */
export type TripListItem = Trip & { place_count: number; day_count: number }

export interface Person {
  id: number
  name: string
  is_member: boolean
  is_archived: boolean
}

export interface Choice {
  id: number
  kind: ChoiceKind
  key: string | null
  name: string
  color: string | null
  icon: string | null
  sort_order: number
  is_archived: boolean
}

export interface Currency {
  code: string
  name: string
  symbol: string | null
  decimals: number
  is_builtin: boolean
  is_archived: boolean
}

export interface ExpenseLeg {
  from_item_id: number
  to_item_id: number
}

export interface Expense {
  id: number
  trip_id: number
  title: string
  amount: number
  currency: string
  base_amount: number | null
  base_currency: string
  fx_rate: number | null
  fx_source: FxSource
  spent_on: string
  payer_id: number | null
  shares: { person_id: number; amount: number | null }[]
  payment_method_id: number | null
  category_id: number | null
  memo: string | null
  itinerary_item_id: number | null
  leg?: ExpenseLeg | null
  created_at: string
  updated_at: string
}

export interface ChoiceTotal {
  choice_id: number | null
  amount: number
  count: number
}

export interface ExpenseSummary {
  base_currency: string
  total: number
  count: number
  people: { person_id: number; in_trip: boolean; paid: number; share: number; net: number }[]
  transfers: { from_person_id: number; to_person_id: number; amount: number }[]
  by_category: ChoiceTotal[]
  by_payment_method: ChoiceTotal[]
  by_date: { date: string; amount: number; count: number }[]
  by_currency: { currency: string; amount: number; base_amount: number; count: number }[]
  excluded: {
    no_payer: { count: number; amount: number }
    no_rate: { count: number; by_currency: { currency: string; amount: number; count: number }[] }
  }
}

export interface ExpenseList {
  expenses: Expense[]
  summary: ExpenseSummary
}

export interface NoteReply {
  id: number
  note_id: number
  text: string
  author_id: number | null
  created_at: string
}

export interface TripNote {
  id: number
  trip_id: number
  kind: NoteKind
  title: string
  body: string | null
  url: string | null
  is_pinned: boolean
  author_id: number | null
  booking_date: string | null
  booking_time: string | null
  booking_code: string | null
  replies: NoteReply[]
  created_at: string
  updated_at: string
}

export interface NearbyPlace {
  source: 'google_places'
  place_id: string
  name: string
  address: string | null
  lat: number
  lng: number
  type_label: string | null
  region: string | null
  /** nearby에서는 항상 숫자. 링크 후보는 중심을 모르면 null */
  distance_m: number | null
}

export interface NearbyResult {
  groups: { category_key: NearbyKey; truncated: boolean; places: NearbyPlace[] }[]
  failed_categories: NearbyKey[]
  usage: { used_today: number; limit_per_day: number }
}

export interface ResolvedLink {
  name: string | null
  lat: number | null
  lng: number | null
  precision: 'pin' | 'view' | null
  candidates: NearbyPlace[]
  url: string
}

export type SavedPlaceSource = 'google_places' | 'link' | 'map' | 'manual'

export interface SavedPlace {
  id: number
  trip_id: number
  category_id: number
  title: string
  source: SavedPlaceSource
  place_id: string | null
  address: string | null
  place_category: string | null
  region_name: string | null
  lat: number | null
  lng: number | null
  url: string | null
  memo: string | null
  added_by_id: number | null
  itinerary_items: { item_id: number; day_id: number; date: string }[]
  created_at: string
  updated_at: string
}

export interface TripBundle {
  shared_edit?: boolean
  version: 1
  generated_at: string
  trip: Trip
  /** `memos`는 옛 사본에 없다 */
  days: (Day & { items: ItineraryItem[]; memos?: RouteMemo[]; archived_items?: ItineraryItem[]; archived_memos?: RouteMemo[] })[]
  participants: number[]
  people: Person[]
  choices: Choice[]
  currencies: Currency[]
  expenses: Expense[]
  expense_summary: ExpenseSummary
  /** 동행에게 지출을 보이지 않기로 했다(지출은 빈 채로 온다) */
  expenses_hidden?: boolean
  checklist: ChecklistItem[]
  notes: TripNote[]
  saved_places: SavedPlace[]
}

export type DeleteResult = { result: 'deleted' | 'archived' }
export type ChoiceDeleteResult = DeleteResult & { moved: number }
