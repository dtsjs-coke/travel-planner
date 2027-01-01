/**
 * 백엔드 에러 문구(영어, ADR-0002) → 한국어 안내 매핑.
 *
 * 백엔드는 API 계약 언어 일관성을 위해 `detail`을 전부 영어로 유지하기로 했고, 사용자에게
 * 보여줄 한국어 문구는 프론트가 매핑하기로 정해져 있었다
 * (`docs/adr/0002-day-unique-constraint-and-conflict-handling.md`의
 * "왜 에러 문구를 영어로 두는가" 참고). 이 파일이 그 매핑 테이블이다.
 *
 * 매칭 규칙:
 * - pydantic validation 에러(422)는 `detail`이 `[{"msg": "Value error, <메시지>", ...}]`
 *   형태로 오므로, 매칭 전에 "Value error, " 접두사를 벗겨낸다(`stripValueErrorPrefix`).
 *   `HTTPException`의 `detail`(단순 문자열)에는 이 접두사가 없으므로 그대로 통과한다.
 * - 동적 값이 섞이지 않은 정적 문구는 `EXACT_MESSAGES`에서 문자 그대로 일치하는 것만 매칭한다.
 * - 상한값(개수/일수/글자수)처럼 동적 값이 메시지 안에 섞인 경우는 `DYNAMIC_MESSAGE_RULES`의
 *   정규식으로 매칭해 그 값만 그대로 살려 한국어 문장에 끼워 넣는다. 값 자체는 백엔드 상수라
 *   나중에 바뀌어도(예: MAX_TRIP_DAYS 조정) 이 파일을 고칠 필요가 없다.
 * - 응답 안에 임의의 원문(예: 구글 API 응답 본문)이 그대로 섞여 오는 문구는 정확히 매칭할 수
 *   없으므로 접두사만으로 판별한다.
 * - 매핑에 없는 문구는 `null`을 반환한다 — 호출자(`extractErrorMessage`)가 영어 원문 또는
 *   자신의 fallback 문구로 폴백한다. 매핑 누락이 "에러가 아예 안 보임"이 되지 않게 하기 위함.
 */

import type { ApiErrorInfo } from './apiError.ts'

const VALUE_ERROR_PREFIX = 'Value error, '

function stripValueErrorPrefix(message: string): string {
  return message.startsWith(VALUE_ERROR_PREFIX) ? message.slice(VALUE_ERROR_PREFIX.length) : message
}

/** 동적 값이 섞이지 않은, 문자 그대로 일치하는 문구. */
const EXACT_MESSAGES: Record<string, string> = {
  'Restore archived stops to another day first': '이날 보관한 장소가 있어요. 다른 날짜의 보관함에서 먼저 꺼내 주세요.',
  'Unpin lodging first': '먼저 숙소 고정을 풀어 주세요.',
  'Lodging is pinned': '고정된 숙소는 옮길 수 없어요. 일정을 새로 불러와 주세요.',
  'Already restored': '이미 복원한 경로예요. 일정을 새로 불러와 주세요.',
  'Select movable stops from this day': '일정이 바뀌었어요. 새로 불러온 뒤 보관할 장소를 다시 골라 주세요.',
  // --- 인증 (app/auth.py, app/deps.py) ---
  'Invalid passcode': '접속코드가 맞지 않아요.',
  'Not authenticated': '다시 로그인해 주세요.',

  // --- 존재하지 않는 리소스 (여러 라우터 공통) ---
  'Trip not found': '지워진 여행이에요. 목록에서 다시 골라 주세요.',
  'Day not found': '없어진 날짜예요. 새로고침한 뒤 다시 해 주세요.',
  'Item not found': '지워졌거나 옮긴 장소예요. 새로고침한 뒤 확인해 주세요.',
  'Memo not found': '지워진 메모예요. 새로고침한 뒤 확인해 주세요.',
  'Checklist item not found': '지워진 할 일이에요. 새로고침한 뒤 확인해 주세요.',

  // --- 여행 기간 검증 (app/services/trip_days.py: validate_date_range) ---
  'end_date must be on or after start_date': '끝나는 날은 시작하는 날보다 앞설 수 없어요.',

  // --- Day 중복/동시 수정 충돌 (ADR-0002, app/routers/days.py, app/routers/trips.py) ---
  'this trip already has a day with that date': '이미 있는 날짜예요.',
  "another request just changed this trip's days; refresh and try again":
    '방금 다른 사람이 날짜를 고쳤어요. 새로고침한 뒤 다시 해 주세요.',

  // --- 일정 이동/정렬 (app/routers/items.py) ---
  'target day must belong to the same trip as the item': '같은 여행 안의 날짜로만 옮길 수 있어요.',
  'ordered_item_ids must match exactly the items in this day':
    '그사이 일정이 바뀌어서 순서를 바꾸지 못했어요. 새로고침한 뒤 다시 해 주세요.',

  // --- 여행/일정 이름·제목 (app/schemas.py) ---
  'name must not be null': '여행 이름을 적어 주세요.',
  'title must not be empty': '장소 이름을 적어 주세요.',

  // --- 체크리스트 (app/schemas.py) ---
  'text must not be empty': '내용을 적어 주세요.',
  'is_checked must not be null': '체크를 저장하지 못했어요. 새로고침한 뒤 다시 해 주세요.',

  // --- 비용 (app/schemas.py: _normalize_cost_amount) ---
  'cost_amount must be a finite number': '금액은 숫자로 적어 주세요.',
  'cost_amount must not be negative': '금액은 0보다 작을 수 없어요.',

  // --- 마스터 환경설정 (app/services/app_settings.py) ---
  'participant names must be different from each other': '두 사람의 이름은 서로 달라야 해요.',

  // --- 구글 장소 검색 서버 설정 (app/services/google_places.py) ---
  'GOOGLE_PLACES_SERVER_KEY is not configured':
    '지금은 장소를 찾을 수 없어요. 잠시 뒤에 다시 해 주세요.',

  // --- AI 여행 추천 (app/routers/ai_suggestion.py, app/services/ai_trip_suggestion.py, ADR-0009) ---
  'GEMINI_API_KEY is not configured':
    'AI 기능이 아직 준비되지 않았어요.',
  'AI suggestion failed for all plans': 
    'AI가 답하지 않아 여행을 만들지 못했어요. 잠시 뒤에 다시 하거나, 빈 일정으로 시작해 주세요.',

  // --- 일정 AI 정렬 (app/routers/itinerary_sort.py, app/schemas.py, ADR-0012/0013) ---
  'itinerary sort is disabled in app settings':
    '설정에서 일정 순서 정리가 꺼져 있어요.',
  'all day_ids must belong to this trip':
    '그사이 날짜가 바뀌었어요. 새로고침한 뒤 다시 해 주세요.',
  'day_ids must not be empty': '순서를 바꿀 날짜를 골라 주세요.',
  'style must be one of: nearest, farthest, balanced':
    '순서를 정하지 못했어요. 새로고침한 뒤 다시 해 주세요.',

  // --- AI 번역 (app/routers/ai_translate.py, app/schemas.py, ADR-0014) ---
  'ai translate is disabled in app settings': '설정에서 AI 번역이 꺼져 있어요.',
  'ai translate daily limit reached': '오늘 번역 횟수를 다 썼어요. 내일 다시 해 주세요.',
  'AI translation failed': '번역하지 못했어요. 잠시 뒤에 다시 해 주세요.',
  'source and target must be different': '두 언어가 같아요. 하나를 바꿔 주세요.',
  'ai_translate_enabled must not be null':
    '설정을 저장하지 못했어요. 새로고침한 뒤 다시 해 주세요.',
}

/** 상한값 등 동적 값이 메시지 안에 섞여 있어 정규식으로 값만 뽑아 문장에 끼워 넣는 경우. */
const DYNAMIC_MESSAGE_RULES: Array<{
  pattern: RegExp
  translate: (match: RegExpMatchArray) => string
}> = [
  // app/services/trip_days.py: validate_date_range()
  // f"trip cannot span more than {MAX_TRIP_DAYS} days"
  {
    pattern: /^trip cannot span more than (\d+) days$/,
    translate: (m) => `여행은 ${m[1]}일까지 정할 수 있어요.`,
  },
  // app/routers/trips.py: update_trip() — 여행이 보유할 수 있는 총 Day 개수 상한
  // f"trip cannot hold more than {MAX_TRIP_TOTAL_DAYS} days (delete out-of-range days first)"
  {
    pattern: /^trip cannot hold more than (\d+) days \(delete out-of-range days first\)$/,
    translate: (m) =>
      `날짜는 ${m[1]}개까지 둘 수 있어요. 여행 기간 밖의 날짜를 먼저 지워 주세요.`,
  },
  // app/routers/checklist.py: create_checklist_item()
  // f"trip cannot hold more than {MAX_TRIP_CHECKLIST_ITEMS} checklist items"
  {
    pattern: /^trip cannot hold more than (\d+) checklist items$/,
    translate: (m) => `할 일은 ${m[1]}개까지 적을 수 있어요.`,
  },
  // app/schemas.py: _validate_name_length() / _normalize_checklist_text()
  // f"{field_label} must be at most {max_length} characters" (field_label: name/title/text)
  {
    pattern: /^(name|title|text) must be at most (\d+) characters$/,
    translate: (m) => {
      const fieldLabel: Record<string, string> = {
        name: '여행 이름',
        title: '장소 이름',
        text: '내용',
      }
      return `${fieldLabel[m[1]] ?? m[1]}: ${m[2]}자까지 적을 수 있어요.`
    },
  },
  // app/schemas.py: TripUpdate travel_tips 검증 (ADR-0015)
  // f"travel_tips must be at most {MAX_TRIP_TRAVEL_TIPS_LENGTH} characters"
  {
    pattern: /^travel_tips must be at most (\d+) characters$/,
    translate: (m) => `팁과 메모는 ${m[1]}자까지 적을 수 있어요.`,
  },
  // app/schemas.py: AppSettingsUpdate._validate_participants()
  // f"participant name for '{key}' must not be empty"
  {
    pattern: /^participant name for '.+' must not be empty$/,
    translate: () => '이름을 적어 주세요.',
  },
  // f"participant name for '{key}' must be at most {MAX_PARTICIPANT_NAME_LENGTH} characters"
  {
    pattern: /^participant name for '.+' must be at most (\d+) characters$/,
    translate: (m) => `이름은 ${m[1]}자까지 적을 수 있어요.`,
  },
  // f"unknown participant key '{key}' (allowed: {allowed})" — 정상 사용에서는 도달하지
  // 않지만(프론트가 항상 알려진 키만 보냄), 방어적으로 매핑해둔다.
  {
    pattern: /^unknown participant key '.+' \(allowed: .+\)$/,
    translate: () => '모르는 사람이에요. 새로고침한 뒤 다시 해 주세요.',
  },
  // app/schemas.py: _normalize_paid_by() — f"paid_by must be one of: {allowed} (or null)"
  {
    pattern: /^paid_by must be one of: .+ \(or null\)$/,
    translate: () => '돈 낸 사람을 저장하지 못했어요. 새로고침한 뒤 다시 해 주세요.',
  },
  // app/services/google_places.py: 구글 API 응답 원문(response.text)이 뒤에 그대로 붙으므로
  // 정확히 매칭할 수 없다 — 접두사만으로 판별한다.
  // f"Google Places search failed: {response.text}" / f"Google Place details failed: {response.text}"
  {
    pattern: /^Google Places? (search|details) failed:/,
    translate: () => '구글에서 장소를 찾지 못했어요. 잠시 뒤에 다시 해 주세요.',
  },

  // --- AI 여행 추천 (app/schemas.py: AI 전용 상한 검증, ADR-0009 결정 3) ---
  // f"ai suggestion cannot span more than {AI_SUGGESTION_MAX_DAYS} days"
  {
    pattern: /^ai suggestion cannot span more than (\d+) days$/,
    translate: (m) => `AI 추천은 ${m[1]}일까지의 여행만 만들 수 있어요.`,
  },
  // f"at most {AI_SUGGESTION_MAX_CITIES} cities are allowed in total"
  {
    pattern: /^at most (\d+) cities are allowed in total$/,
    translate: (m) => `도시는 ${m[1]}곳까지 고를 수 있어요.`,
  },
  // f"at most {AI_SUGGESTION_MAX_COUNTRIES} countries are allowed"
  {
    pattern: /^at most (\d+) countries are allowed$/,
    translate: (m) => `나라는 ${m[1]}곳까지 고를 수 있어요.`,
  },
  // f"plan_count must be between {min} and {AI_SUGGESTION_MAX_PLANS}"
  {
    pattern: /^plan_count must be between (\d+) and (\d+)$/,
    translate: (m) => `추천은 ${m[1]}개에서 ${m[2]}개까지 받을 수 있어요.`,
  },
  // --- AI 번역 (app/schemas.py: TranslateRequest, ADR-0014) ---
  {
    pattern: /^target must be one of: .+$/,
    translate: () => '번역할 언어를 다시 골라 주세요.',
  },
  {
    pattern: /^source must be 'auto' or one of: .+$/,
    translate: () => '원문 언어를 다시 골라 주세요.',
  },
  // f"extra_notes must be at most {max} characters"
  {
    pattern: /^extra_notes must be at most (\d+) characters$/,
    translate: (m) => `추가 요청은 ${m[1]}자까지 적을 수 있어요.`,
  },
]

/**
 * 백엔드 에러 문구를 한국어로 번역한다. 매핑이 없으면 `null`을 반환한다(호출자가 영어 원문
 * 또는 자체 fallback으로 폴백해야 함).
 *
 * @param rawMessage `HTTPException`의 `detail` 문자열, 또는 pydantic validation 배열
 *                    (`detail: [{msg, ...}]`)에서 뽑은 `msg` 값
 */
export function translateErrorDetail(rawMessage: string): string | null {
  const message = stripValueErrorPrefix(rawMessage)
  if (message in EXACT_MESSAGES) {
    return EXACT_MESSAGES[message]
  }
  for (const rule of DYNAMIC_MESSAGE_RULES) {
    if (rule.pattern.test(message)) {
      return rule.translate(message.match(rule.pattern)!)
    }
  }
  return null
}

/** 남은 시간을 쉬운 말로. 90 -> "2분", 40 -> "40초". */
export function formatWait(seconds: number): string {
  if (seconds < 60) return `${Math.max(1, Math.ceil(seconds))}초`
  const minutes = Math.ceil(seconds / 60)
  if (minutes < 60) return `${minutes}분`
  return `${Math.ceil(minutes / 60)}시간`
}

/** `code`가 있는 새 오류의 안내 문구(v2 명세 1장). */
const CODE_MESSAGES: Record<string, (meta: ApiErrorInfo['meta']) => string> = {
  view_only: () => '보기만 할 수 있어요.',
  expense_link_changed: () => '지출이 바뀌었어요. 목록을 다시 확인하고 연결해 주세요.',
  wrong_passcode: () => '접속코드가 맞지 않아요.',
  too_many_attempts: (m) =>
    m.retry_after
      ? `여러 번 틀려서 잠시 막혔어요. ${formatWait(m.retry_after)} 뒤에 다시 해 주세요.`
      : '여러 번 틀려서 잠시 막혔어요. 조금 뒤에 다시 해 주세요.',
  db_unavailable: () => '서버를 깨우는 중이에요. 잠시 뒤에 다시 해 주세요.',
  category_in_use: (m) =>
    m.count
      ? `이 종류에 담긴 장소가 ${m.count}곳 있어요. 옮길 종류를 골라 주세요.`
      : '이 종류에 담긴 장소가 있어요. 옮길 종류를 골라 주세요.',
  builtin_locked: () => '기본 항목은 지울 수 없어요.',
  currency_in_use: () => '지출이 있는 여행은 정산 통화를 바꿀 수 없어요.',
  person_locked: () => '처음 두 사람은 지우거나 숨길 수 없어요.',
  invalid_reference: () => '고른 항목을 찾을 수 없어요. 새로고침한 뒤 다시 해 주세요.',
  too_many_decimals: () => '이 통화에서 쓸 수 없는 소수점 자리예요.',
  amount_too_large: () => '금액이 너무 커요.',
  duplicate_name: () => '같은 이름이 이미 있어요.',
  limit_reached: (m) =>
    m.limit ? `더 만들 수 없어요. 최대 ${m.limit}개예요.` : '더 만들 수 없어요.',
  unsupported_link: () => '구글 지도 링크만 읽을 수 있어요. 다른 링크는 주소 칸에 그대로 저장해 주세요.',
  daily_limit_reached: (m) => {
    const reset = m.reset_at ? new Date(m.reset_at) : null
    if (!reset || Number.isNaN(reset.getTime())) return '오늘 찾기 횟수를 다 썼어요. 내일 다시 해 주세요.'
    const time = `${reset.getMonth() + 1}월 ${reset.getDate()}일 ${reset.getHours()}시`
    return `오늘 찾기 횟수를 다 썼어요. ${time}부터 다시 쓸 수 있어요.`
  },
  places_failed: () => '구글에서 장소를 불러오지 못했어요. 잠시 뒤에 다시 해 주세요.',
}

/** 화면에 보여 줄 문구. code -> 옛 영문 문구 -> fallback 순으로 고른다. */
export function messageForError(info: ApiErrorInfo, fallback = '잠시 뒤에 다시 해 주세요.'): string {
  if (info.code && info.code in CODE_MESSAGES) return CODE_MESSAGES[info.code](info.meta)
  if (info.status === 0) return '서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.'
  if (info.status >= 502 && info.status <= 504 && !info.detail) {
    return '서버를 깨우는 중이에요. 잠시 뒤에 다시 해 주세요.'
  }
  return translateErrorDetail(info.detail) ?? fallback
}
