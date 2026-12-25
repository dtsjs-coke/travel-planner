# v2 서버 명세 (2026-12-24)

- 요구사항: [`docs/proposals/2026-12-24_requirements-v2.md`](../proposals/2026-12-24_requirements-v2.md)
- 결정 근거: [ADR-0016](../adr/0016-expense-people-and-settlement-v2.md)(지출·사람·정산), [ADR-0017](../adr/0017-nearby-attractions-data-source.md)(주변 명소), [ADR-0018](../adr/0018-soft-delete-and-offline-copy.md)(삭제 되돌리기·오프라인)
- 상태: 설계 확정, 구현 전. 화면 모양은 이 문서의 범위가 아니다.

## 1. 구현 규칙

1. 새 의존성은 없다. 시험은 표준 라이브러리 `unittest`와 FastAPI `TestClient`로 `backend/tests/`에 둔다.
2. 새 라우터는 모두 `dependencies=[Depends(require_session)]`를 붙인다. 예외는 `/api/health/ready`뿐이다.
3. PATCH는 보낸 필드만 바꾼다(`model_dump(exclude_unset=True)`). NOT NULL 컬럼에 명시적 `null`이 오면 422, nullable 컬럼이면 "지움"이다.
4. 문자열은 앞뒤 공백을 자른다. nullable 문자열의 빈 값은 `null`로 저장한다. 기존 `_normalize_optional_text`를 쓴다.
5. 링크는 `http://` 또는 `https://`로 시작하고 2,000자 이하만 받는다(`javascript:` 차단). 새 필드에만 적용하고 기존 `itinerary_item.url` 검증은 바꾸지 않는다.
6. 한 요청의 변경은 커밋 한 번으로 끝낸다.
7. `person_id`, `choice_id`, `itinerary_item_id`처럼 다른 행을 가리키는 값은 저장 전에 존재 여부, 보관 여부, 종류(kind), 같은 여행인지를 확인한다. 어긋나면 422 `invalid_reference`다. 수정할 때 이미 저장된 값과 같으면 보관된 항목이어도 통과시킨다.
8. 마이그레이션 세 개는 부록 A의 코드를 그대로 쓴다. SQLite와 Postgres에서 시험을 마친 코드다.

### 오류 형식

기존 오류(`{"detail": "영문"}`)는 바꾸지 않는다. 새 오류에는 `code`를 더한다. `app/errors.py`에 `ApiError(status, code, detail, headers=None, **meta)`를 만들고 `main.py`에 핸들러를 등록한다.

```json
{"detail": "category is used by 4 places", "code": "category_in_use", "count": 4}
```

| 상태 | code | 언제 |
|---|---|---|
| 401 | `wrong_passcode` | 로그인 비밀번호가 틀림 |
| 429 | `too_many_attempts` | 로그인 실패가 많음. `Retry-After` 헤더와 `retry_after` 초 |
| 503 | `db_unavailable` | DB 연결 실패. `Retry-After: 2` |
| 409 | `category_in_use` | 장소가 담긴 카테고리를 옮길 곳 없이 지움. `count` |
| 409 | `builtin_locked` | 지울 수 없는 기본 항목 |
| 409 | `currency_in_use` | 지출이 있는 여행의 정산 통화를 바꿈 |
| 409 | `person_locked` | 원래 두 사람을 지우거나 보관하려 함 |
| 422 | `invalid_reference` | 없는 사람, 보관된 항목, 다른 여행의 장소 등. `field` |
| 422 | `too_many_decimals` | 통화 자릿수보다 긴 소수 |
| 422 | `amount_too_large` | 정산 금액이 저장 범위를 넘음 |
| 422 | `duplicate_name` | 같은 이름의 사람이나 항목이 이미 있음 |
| 422 | `limit_reached` | 여행당 개수 상한. `limit` |
| 422 | `unsupported_link` | 지도 링크가 아니거나 허용하지 않는 주소 |
| 429 | `daily_limit_reached` | 구글 호출 하루 상한. `reset_at`은 풀리는 시각(다음 한국 자정, `Z` 붙은 UTC) |
| 502 | `places_failed` | 구글 호출 실패. 구글 응답 본문은 싣지 않는다 |

## 2. 접속 안정화

### 2.1 DB 연결 (`app/db.py`)

`create_engine(..., pool_pre_ping=True)`를 넣는다. Neon은 5분 쉬면 멈추고 연결이 끊긴다. 로컬 Postgres에서 연결을 강제로 끊어 보니 지금 설정은 `OperationalError`, `pool_pre_ping=True`는 정상이었다. Neon 문서도 이 설정을 권한다.

`sqlalchemy.exc.OperationalError`와 `InterfaceError` 핸들러를 두어 500 대신 503 `db_unavailable`로 바꾼다. 원래 예외는 서버 로그에 남긴다.

### 2.2 서버 깨우기

`GET /api/health`는 그대로 둔다. `GET /api/health/ready`를 새로 만든다. 로그인 없이 부를 수 있고 `SELECT 1`을 실행해 Neon까지 깨운다. 성공은 200 `{"status": "ok"}`, 실패는 503이다.

프론트 규칙:
- 앱이 열리는 순간 부른다. 실패하면 3초 간격으로 최대 3분까지 다시 부른다(아래 앞단 막힘 1~2분 + 켜지는 1분).
- **200만 보지 말고 본문의 `status === "ok"`까지 확인한다.** Render는 깨어나는 동안 브라우저에 안내 페이지(HTML)를 줄 수 있다.
- **앞단 막힘(2026-12-25 추가)**: Render 앞의 Cloudflare가 가끔 1~2분씩 모든 요청에 "사람인지 확인" 페이지(429, `cf-mitigated: challenge`)를 준다. 직접 불러도, Vercel을 거쳐도 같았다. 우리 서버의 429(시도 제한)와 구분하고, 저장과 로그인은 1, 3, 5초 뒤 다시 보낸다(서버에 닿기 전에 막힌 것이라 두 번 저장되지 않는다). 그래도 막히면 "서버를 깨우는 중"으로 알린다.
- `/api/auth/me`가 401이면 로그인 화면, 연결 실패나 5xx이면 "서버를 깨우는 중"이다. 지금 `checkSession`은 둘을 구분하지 않는다.

### 2.3 같은 주소의 `/api`

Vercel 환경 변수 `VITE_API_BASE_URL`에 Render 주소가 들어 있어 배포 번들이 그 주소를 직접 부른다. 환경 변수를 고치는 대신 코드에서 고정한다. 설정을 잘못 넣어도 다시 어긋나지 않고, 사용자가 할 일이 없다.

```ts
// frontend/src/api/client.ts
export const API_BASE_URL = import.meta.env.DEV
  ? (import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000')
  : ''
```

이 배포 뒤 모두 한 번은 다시 로그인해야 한다. 쿠키의 주소가 바뀌기 때문이다.

**시간 제한**: Vercel이 외부 주소로 넘기는 요청의 제한은 120초이고 넘으면 `ROUTER_EXTERNAL_TARGET_ERROR`가 난다(https://vercel.com/docs/limits). Render는 15분 쉬면 꺼지고 다시 켜지는 데 약 1분 걸린다(https://render.com/docs/free). 60초로 잰 콜드스타트는 제한 안에 든다. 다만 AI 추천은 자체로 최대 75초를 쓰므로 콜드스타트와 겹치면 135초가 되어 끊긴다. **AI 추천은 `ready` 확인 뒤에만 요청한다.**

**프록시 캐시**: 2026-04-06 이후 만든 Vercel 프로젝트는 원본 서버의 캐시 헤더를 기본으로 따른다(https://vercel.com/docs/routing/rewrites). 이 프로젝트가 여기 해당한다. 한 사람의 응답이 저장되지 않도록 둘 다 적용한다.
- 백엔드: `/api/` 응답 모두에 `Cache-Control: private, no-store`를 붙이는 미들웨어.
- `frontend/vercel.json`: `"headers": [{"source": "/api/(.*)", "headers": [{"key": "x-vercel-enable-rewrite-caching", "value": "0"}]}]`

### 2.4 로그인 (`app/auth.py`)

- 비밀번호 비교는 `hmac.compare_digest`(UTF-8 바이트)로 한다.
- 실패 응답: 401, `{"detail": "Invalid passcode", "code": "wrong_passcode"}`. `detail`은 옛 프론트를 위해 그대로 둔다.
- **무차별 대입 제한은 필요하다.** 주소가 공개돼 있고 비밀번호 하나로 모든 자료가 열린다.
  - 같은 IP에서 10분 동안 10회 실패하면 429. IP는 `x-forwarded-for`의 첫 값이다.
  - 전체에서 1시간 동안 100회 실패하면 새 로그인을 모두 429로 막는다. IP 헤더는 꾸밀 수 있어 이쪽이 실제 방어선이다. 이미 로그인한 기기는 영향이 없다.
  - 성공하면 그 IP의 기록을 지운다. 기록은 프로세스 메모리에 두고, IP 목록은 1,000개를 넘으면 오래된 것부터 버린다.
- `logout`의 `delete_cookie`에 만들 때와 같은 `secure`, `samesite`, `httponly`를 준다. 지금은 빠져 있어 다른 사이트로 취급되는 상황에서 쿠키가 안 지워질 수 있다.
- `SameSite`는 이번 배포에서 `none`을 유지한다. 옛 번들이 아직 Render 주소를 직접 부르기 때문이다. 정리 배포(13장)에서 `lax`로 바꾼다.

## 3. 데이터 모델

### 3.1 새 테이블

`PK`는 정수 자동 증가다. DB의 시각은 모두 기존과 같은 시간대 없는 UTC다. **응답에는 `Z`를 붙여 내보낸다**(`"2026-10-03T04:10:00.000Z"`, `schemas.py`의 `UtcDateTime`). 없으면 브라우저가 현지 시각으로 읽어 9시간 어긋난다.

**person**: 앱 전체 사람 명단

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| id | int | PK | |
| member_key | str | NULL, UNIQUE | 원래 두 사람만 `participant_1`, `participant_2` |
| name | str | NOT NULL | 1~20자. 보관되지 않은 사람끼리 중복 금지(서버 검증) |
| archived_at | datetime | NULL | 값이 있으면 새로 고를 수 없음 |
| created_at | datetime | NOT NULL | |

**trip_participant**: `trip_id`(FK trip, CASCADE)와 `person_id`(FK person)의 복합 PK

**currency**

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| code | str | PK | 대문자 3자 |
| name, symbol | str | NOT NULL / NULL | "엔", "¥" |
| decimals | int | NOT NULL | 0~3. 만든 뒤 변경 불가 |
| is_builtin | bool | NOT NULL | KRW, USD, JPY, EUR |
| archived_at, created_at | datetime | NULL / NOT NULL | |

**choice**: 고르는 목록

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| id | int | PK | |
| kind | str | NOT NULL | `payment_method`, `expense_category`, `place_category` |
| key | str | NULL, (kind, key) UNIQUE | 기본 항목만 |
| name | str | NOT NULL | 1~20자. 같은 kind의 보관되지 않은 항목끼리 중복 금지 |
| color | str | NULL | `#rrggbb` |
| icon | str | NULL | `^[a-z0-9-]{1,30}$`. 그림은 프론트가 정함 |
| sort_order | int | NOT NULL | |
| archived_at, created_at | datetime | NULL / NOT NULL | |

마이그레이션의 색과 아이콘 이름은 디자인 명세 4.3의 확정값이다. 배포한 뒤에 바꾸려면 새 마이그레이션이 필요하다.

**expense**

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| id | int | PK | |
| trip_id | int | FK trip CASCADE, NOT NULL, 인덱스 | |
| title | str | NOT NULL | 1~150자. 일정 제목을 그대로 옮겨 오므로 일정과 같은 상한 |
| amount_minor | bigint | NOT NULL | 쓴 통화의 최소 단위 |
| currency | str | FK currency, NOT NULL | |
| base_currency | str | FK currency, NOT NULL | 저장 당시 여행의 정산 통화 |
| fx_rate | float | NULL | **외화 1단위가 정산 통화로 얼마인지.** 1엔이 9.35원이면 9.35 |
| fx_source | str | NOT NULL | `same`, `auto`, `manual`, `charged`, `none` |
| base_amount_minor | bigint | NULL | 고정된 정산 금액. NULL이면 환율 미정 |
| spent_on | date | NOT NULL | |
| payer_id | int | FK person, NULL | NULL이면 낸 사람 미정 |
| payment_method_id, category_id | int | FK choice, NULL | |
| memo | str | NULL | 500자 이하 |
| itinerary_item_id | int | FK itinerary_item SET NULL, NULL | 연결한 장소 |
| legacy_item_id | int | FK itinerary_item SET NULL, UNIQUE, NULL | 옛 금액의 출처. API로 내보내지 않음 |
| client_id | str | UNIQUE, NULL | 중복 저장 방지용 UUID |
| created_at, updated_at, deleted_at | datetime | 마지막만 NULL | |

**expense_share**: `expense_id`(FK expense, CASCADE)와 `person_id`(FK person)의 복합 PK. 금액은 저장하지 않는다.

**saved_place**

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| id, trip_id | int | PK / FK trip CASCADE, 인덱스 | 여행별로 담는다 |
| category_id | int | FK choice, NOT NULL | 카테고리는 앱 전체가 함께 쓴다 |
| title | str | NOT NULL | 1~150자 |
| source | str | NOT NULL | `google_places`, `link`, `map`, `manual` |
| place_id, address, place_category, region_name | str | NULL | 기존 일정과 같은 뜻 |
| lat, lng | float | NULL | 둘 다 있거나 둘 다 없음 |
| url, memo | str | NULL | memo 2,000자 이하 |
| added_by_id | int | FK person, NULL | |
| created_at, updated_at, deleted_at | datetime | | |

**trip_note**: 정보 모음

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| id, trip_id | int | PK / FK trip CASCADE, 인덱스 | |
| kind | str | NOT NULL | `booking`, `transport`, `food`, `caution`, `other` |
| title | str | NOT NULL | 1~100자 |
| body, url | str | NULL | body 5,000자 이하 |
| is_pinned | bool | NOT NULL | |
| author_id | int | FK person, NULL | |
| booking_date, booking_time, booking_code | date, time, str | NULL | 예약번호 60자 이하 |
| created_at, updated_at, deleted_at | datetime | | |

**trip_note_reply**: `id`, `note_id`(FK trip_note CASCADE, 인덱스), `text`(1~300자), `author_id`(FK person, NULL), `created_at`, `deleted_at`

**api_usage**: `day`(date)와 `feature`(str)의 복합 PK, `count`(int)

### 3.2 기존 테이블에 더하는 컬럼

| 테이블 | 컬럼 | 설명 |
|---|---|---|
| trip | `deleted_at` | |
| trip | `local_currency` str NULL | 여행지 통화. 새 지출의 기본 통화. `trip.currency`는 정산 통화로 그대로 둔다 |
| itinerary_item | `deleted_at`, `visited_at` datetime NULL | 다녀왔어요 |
| itinerary_item | `saved_place_id` FK saved_place SET NULL | 관심 장소에서 넣었을 때 |
| checklist_item | `deleted_at` | |
| checklist_item | `kind` str NOT NULL 기본 `pack` | `pack` 준비물, `todo` 할 일. 기존 행은 `pack` |
| checklist_item | `due_date` date NULL, `assignee_id` FK person NULL | 담당 NULL은 "같이" |

`cost_amount`, `cost_currency`, `paid_by`, `app_settings.participant_*_name`은 지우지 않는다.

## 4. 마이그레이션

| 순서 | 리비전 | 내용 |
|---|---|---|
| 1 | `c8e4a1d05f21` | 되돌리기·다녀옴·여행지 통화 컬럼 |
| 2 | `d1f7b2c96e34` | 사람, 참여자, 통화, 목록, 지출과 기존 금액 이전 |
| 3 | `e9a3c5d7b042` | 준비물 확장, 정보 모음, 관심 장소, 호출 수 |

### 금액 이전 규칙

- `cost_amount`가 있는 일정마다 지출 하나를 만든다. 내용은 일정 제목, 날짜는 그날, 나눌 사람은 두 사람 모두다.
- `cost_currency`가 비어 있으면 여행의 통화로 본다. 지금 정산 규칙과 같다.
- 통화가 여행의 통화와 다르면 환율 미정으로 옮긴다. 환율을 지어내지 않는다.
- `paid_by`가 비었거나 모르는 값이면 낸 사람 미정이다.
- 목록에 없는 통화 코드는 등록하고 진행한다. 음수, 무한대, 1조 초과는 옮기지 않고 로그에 남긴다. **예외를 던지지 않는다.** 원본 컬럼이 남아 있으므로 잃는 것이 없고, 예외를 던지면 서버가 뜨지 않는다.

### 시험한 것과 하지 않은 것

| 시험 | SQLite 3.49 | Postgres 19 |
|---|---|---|
| 기존 데이터에 적용, 이상한 값 포함 11건 | 통과 | 통과. 결과 동일 |
| 되돌렸다가 다시 적용 | 통과 | 통과 |
| 빈 DB에 처음부터 적용 | 통과 | 빈 여행으로는 따로 하지 않음 |
| 적용된 DB에서 옛 백엔드 동작 | 통과 | 통과 |

운영 Neon의 Postgres 버전과 실제 데이터로는 시험하지 않았다. Postgres에서는 세 개가 한 트랜잭션이라 중간에 실패하면 모두 취소된다.

### 배포와 되돌리기

1. 두 사람이 쓰지 않는 시간에 백엔드를 먼저 배포한다. 배포 전에 Neon에서 브랜치를 하나 만들어 백업으로 둔다(사용자 작업).
2. Render 로그에서 `[v2] expenses moved=3 skipped=0`을 확인한다. 숫자가 다르면 프론트 배포를 멈추고 원인을 본다.
3. 프론트를 배포한다.
4. **되돌릴 때 옛 커밋을 그대로 배포하면 안 된다.** `Can't locate revision`으로 서버가 뜨지 않는 것을 확인했다. `backend/alembic/versions/`는 두고 `backend/app/`만 되돌린 커밋을 배포한다. 운영에서 `alembic downgrade`는 쓰지 않는다. 새로 넣은 지출이 사라진다.

## 5. 삭제와 되돌리기

| 대상 | 삭제 | 되돌리기 |
|---|---|---|
| 여행 | `DELETE /api/trips/{id}` | `POST /api/trips/{id}/restore` |
| 일정 | `DELETE /api/items/{id}` | `POST /api/items/{id}/restore` |
| 준비물 | `DELETE /api/checklist/{id}` | `POST /api/checklist/{id}/restore` |
| 지출 | `DELETE /api/expenses/{id}` | `POST /api/expenses/{id}/restore` |
| 정보 카드 | `DELETE /api/notes/{id}` | `POST /api/notes/{id}/restore` |
| 답글 | `DELETE /api/note-replies/{id}` | `POST /api/note-replies/{id}/restore` |
| 관심 장소 | `DELETE /api/saved-places/{id}` | `POST /api/saved-places/{id}/restore` |

- 삭제는 204. 이미 지운 것을 또 지워도 204다. 행이 아예 없으면 404다.
- 복원은 200과 그 항목. 지워지지 않은 것을 복원해도 200이다. 복원은 개수 상한을 검사하지 않는다.
- 지운 항목은 조회와 PATCH에서 404다. 지운 여행 아래의 목록, 추가, 수정, 복원, 묶음 조회도 404다. 여행을 먼저 복원해야 한다.
- **일정 복원 위치**: 지울 때 `position`을 그대로 두고 나머지만 0부터 다시 매긴다. 복원하면 `min(position, 남은 개수)`에 끼워 넣고 뒤를 하나씩 민다. 한 커밋으로 한다.
- **일정을 지워도 연결된 지출은 남는다.** 화면에 "지출은 남겨 뒀어요"라고 알린다. 응답의 `itinerary_item_id`는 지운 일정이면 `null`로 보이고, 복원하면 다시 나온다.
- 날짜 삭제(`DELETE /api/days/{id}`)는 바로 지워지고 되돌릴 수 없다. 화면이 먼저 확인받는다.
- `services/trash.py`의 `purge_expired(db)`를 각 삭제 요청에서 부른다. `deleted_at`이 30일보다 오래된 행을 실제로 지운다.

### 지운 것을 걸러야 하는 기존 위치

| 파일 | 위치 |
|---|---|
| `routers/items.py` | `_next_position`, `list_items`, `create_item`의 여행, `update_item`, `delete_item`의 나머지 목록, `move_item`의 대상과 나머지 목록, `reorder_items` |
| `routers/trips.py` | `list_trips`, `get_trip`, `update_trip`, `delete_trip`, 범위 밖 날짜의 일정 수 |
| `routers/days.py` | `create_day`의 여행 |
| `routers/checklist.py` | `_get_trip_or_404`, `_get_item_or_404`, 목록, 개수 상한 |
| `routers/settlement.py` | 여행, 일정 조회 |
| `routers/export.py` | 여행, 일정 조회 |
| `routers/itinerary_sort.py` | 여행 조회(82행) |
| `services/itinerary_sort.py` | `_load_items_by_day` |

`app/deps.py`에 `get_trip_or_404(db, trip_id)`를 두어 여러 라우터의 같은 코드를 모은다.

## 6. 사람

| 메서드와 경로 | 요청 | 응답 |
|---|---|---|
| `GET /api/people` | | 200 `Person[]`. 보관된 사람 포함 |
| `POST /api/people` | `{"name": "민수", "trip_id": 5}` (`trip_id` 선택) | 201 `Person`. `trip_id`가 있으면 참여자로도 넣음 |
| `PATCH /api/people/{id}` | `{"name": "김민수"}` 또는 `{"is_archived": false}` | 200 `Person` |
| `DELETE /api/people/{id}` | | 200 `{"result": "deleted"}` 또는 `{"result": "archived"}` |
| `PUT /api/trips/{id}/participants` | `{"person_ids": [1, 2, 3]}` | 200 `Person[]` |

```json
{"id": 3, "name": "민수", "is_member": false, "is_archived": false}
```

- `is_member`는 원래 두 사람인지다. 이 두 사람은 지우거나 보관할 수 없다(409 `person_locked`). 여행 참여자에서는 뺄 수 있다.
- 삭제할 때 지출, 나눌 사람, 담당, 작성자, 관심 장소 어디에도 없으면 행을 지우고 참여자에서도 뺀다. 하나라도 있으면(지운 항목 포함) 보관한다. 여행 참여자에서는 어느 경우든 뺀다.
- 참여자는 1명 이상이어야 한다. 전체를 한 번에 바꾸는 방식이라 같은 요청을 다시 보내도 결과가 같다.
- 나중에 사람을 넣어도 기존 지출의 나눌 사람은 바뀌지 않는다.
- 이름 중복은 앞뒤 공백과 대소문자를 무시하고, 보관되지 않은 사람끼리만 비교한다.
- 보관된 사람과 같은 이름을 추가하면 새 사람이 된다. 이름이 같은 다른 사람일 수 있어서다(목록 항목은 되살린다, 7장). 화면은 보관된 사람과 이름이 같으면 "예전 사람을 되살릴까요?"를 먼저 묻고, 그렇다면 `PATCH {"is_archived": false}`를 부른다.

### 기존 설정 API와의 호환

`GET /api/settings`의 `participants`는 `member_key`가 있는 두 `person`에서 읽는다. `PATCH /api/settings`는 `person.name`을 바꾸고 `app_settings`의 이름 컬럼에도 같은 값을 쓴다. `PATCH /api/people/{id}`로 두 사람의 이름을 바꿀 때도 마찬가지다. 이름 컬럼은 되돌렸을 때를 위한 사본이다. 응답 모양과 422 규칙은 그대로다.

## 7. 고르는 목록과 통화

| 메서드와 경로 | 요청 | 응답 |
|---|---|---|
| `GET /api/choices?kind=` | `kind` 생략 가능 | 200 `Choice[]`. 보관된 것 포함, `sort_order` 순 |
| `POST /api/choices` | `{"kind": "place_category", "name": "관심 숙소", "color": "#1864ab", "icon": "lodging"}` | 201 `Choice` |
| `PATCH /api/choices/{id}` | `name`, `color`, `icon`, `is_archived` 중 일부 | 200 `Choice` |
| `DELETE /api/choices/{id}?move_to=` | | 200 `{"result": "deleted", "moved": 4}` 또는 `{"result": "archived", "moved": 0}` |
| `GET /api/currencies` | | 200 `Currency[]` |
| `POST /api/currencies` | `{"code": "thb", "name": "바트", "symbol": "฿"}` | 201 `Currency` |
| `PATCH /api/currencies/{code}` | `name`, `symbol` | 200 `Currency` |
| `DELETE /api/currencies/{code}` | | 200 `{"result": "deleted"}` 또는 `{"result": "archived"}` |

목록 삭제 규칙:

| 상황 | 결과 |
|---|---|
| 쓰이지 않음 | 실제로 삭제 |
| 지출 카테고리나 결제 수단이 쓰임, `move_to` 없음 | 보관. 과거 지출에는 이름이 계속 보임 |
| 장소 카테고리가 쓰임, `move_to` 없음 | 409 `category_in_use`와 개수. 화면이 옮길 곳을 묻는다. 개수에는 되돌릴 수 있는 지운 장소도 들어가 화면에 보이는 수보다 클 수 있다 |
| `move_to` 있음 | 모두 옮기고 삭제. 지운 항목이 쓰는 것도 옮긴다. 같은 kind이고 보관되지 않은 것이어야 한다 |
| 장소 카테고리의 기본 항목(`key` 있음), 지출 카테고리 `other` | 409 `builtin_locked`. 이름과 색은 바꿀 수 있음 |

- 새 항목의 `sort_order`는 같은 kind의 최댓값 + 1이다. kind마다 보관되지 않은 항목 50개까지다.
- 보관된 것과 같은 이름을 다시 추가하면 보관된 것을 되살려 201로 준다. 통화 코드도 같다. 이때 통화의 자릿수는 원래 값을 유지한다.
- 통화의 `decimals`를 생략하면 소수를 쓰지 않는 통화(`BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX VND VUV XAF XOF XPF`)는 0, 나머지는 2다. 직접 줄 수도 있다(0~3).
- 이미 있는 코드는 422 `duplicate_name`이다. 기본 통화는 지울 수 없다(409 `builtin_locked`). 지출에서 쓰이거나 여행의 정산 통화 또는 여행지 통화이면 보관한다.

## 8. 지출과 정산

### 8.1 API

| 메서드와 경로 | 응답 |
|---|---|
| `GET /api/trips/{id}/expenses` | 200 `{"expenses": Expense[], "summary": ExpenseSummary}`. 날짜 내림차순, 같은 날은 id 내림차순 |
| `POST /api/trips/{id}/expenses` | 201 `Expense`. 같은 `client_id`가 이미 있으면 200과 기존 지출 |
| `PATCH /api/expenses/{id}` | 200 `Expense` |

지출을 바꾼 뒤 화면은 `GET .../expenses`를 다시 불러 합계를 갱신한다. 합계를 프론트에서 따로 계산하지 않는다.

가장 짧은 요청:

```json
{"title": "라멘", "amount": 3200}
```

모두 채운 요청:

```json
{
  "client_id": "8b1f0f52-6c0e-4d0b-9a55-0d0c9f0f7a11",
  "title": "이치란 라멘", "amount": 3200, "currency": "JPY", "fx_rate": 9.35,
  "spent_on": "2026-10-03", "payer_id": 2, "share_person_ids": [1, 2, 3],
  "payment_method_id": 3, "category_id": 5, "memo": "곱빼기 1", "itinerary_item_id": 88
}
```

응답:

```json
{
  "id": 2, "trip_id": 5, "title": "이치란 라멘",
  "amount": 3200, "currency": "JPY",
  "base_amount": 29920, "base_currency": "KRW", "fx_rate": 9.35, "fx_source": "auto",
  "spent_on": "2026-10-03", "payer_id": 2,
  "shares": [{"person_id": 1, "amount": 9973}, {"person_id": 2, "amount": 9973}, {"person_id": 3, "amount": 9974}],
  "payment_method_id": 3, "category_id": 5, "memo": "곱빼기 1",
  "itinerary_item_id": 88, "created_at": "2026-10-03T04:10:00.000Z", "updated_at": "2026-10-03T04:10:00.000Z"
}
```

환율 미정이면 `base_amount`가 `null`이고 `shares[].amount`도 `null`이다.

### 8.2 생략했을 때의 기본값

| 필드 | 서버 기본값 |
|---|---|
| `currency` | `trip.local_currency`, 없으면 `trip.currency` |
| `spent_on` | 연결한 장소의 날짜, 없으면 한국 시간 오늘(UTC+9 고정) |
| `payer_id`, 결제 수단, 카테고리 | `null` |
| `share_person_ids` | 여행 참여자 전원 |

"낸 사람은 나"와 "직전 값 유지"는 기기가 아는 정보라 프론트가 채워 보낸다. 환율은 지금 쓰는 `fetchRates()`로 구해 `crossRate(rates, 쓴 통화, 정산 통화)` 값을 `fx_rate`로 보낸다. 못 구하면 같은 여행에서 그 통화로 마지막에 쓴 환율을 쓰고, 그것도 없으면 생략한다. 서버는 외부 환율을 부르지 않는다.

### 8.3 금액과 환율

- `amount`는 0 이상 1조 이하다. pydantic `Decimal`로 받는다. 통화 자릿수를 넘는 소수는 422 `too_many_decimals`(원 100.5, 달러 1.234).
- `amount_minor = amount × 10^decimals`. 응답은 다시 나눠 숫자로 준다.
- `base_amount_minor`는 `Decimal(amount_minor) / 10^d1 × Decimal(str(fx_rate)) × 10^d2`를 반올림(`ROUND_HALF_UP`)한다.
  - 3,200엔 × 9.35 = 29,920원
  - 12.50달러 × 1,462.3 = 18,279원 (18,278.75)
  - 250,000동 × 0.0521 = 13,025원
- `fx_rate`는 0보다 크고 10억 이하인 유한수다.
- 계산하거나 직접 넣은 정산 금액이 최소 단위로 10^15를 넘으면 422 `amount_too_large`다(BIGINT 범위 보호).

저장할 때 우선순위:

| 조건 | fx_source | 처리 |
|---|---|---|
| 쓴 통화 = 정산 통화 | `same` | 환율 1. 보낸 환율과 `base_amount`는 무시 |
| `base_amount`를 보냄 (실제 청구액) | `charged` | 그 금액을 고정. `fx_rate`는 역산해 유효숫자 8자리로 저장. 금액이 0이면 `null` |
| `fx_rate`를 보냄 | 보낸 `fx_source`(`auto`나 `manual`). 생략하면 생성은 `auto`, 수정은 `manual` | 계산해 고정 |
| 둘 다 없음 | `none` | 환율 미정 |

PATCH:
- 금액만 바꾸면 저장된 `fx_rate`로 다시 계산한다. 원래 `charged`였으면 `manual`이 된다.
- 통화를 바꾸면서 환율을 안 보내면 환율 미정이 된다.
- `share_person_ids`를 보내면 전체를 바꾼다. 빈 배열은 422다.
- 다른 필드만 바꾸면 환율과 정산 금액은 그대로다.

수정은 지출 행을 잠그고(`SELECT ... FOR UPDATE`) 읽는다. 금액과 환율을 두 사람이 동시에 고쳐도 `base_amount_minor`가 옛 값으로 계산되지 않는다. SQLite에서는 잠금 구문이 무시된다.

여행에 적힌 통화가 `currency` 테이블에 없으면(예전에 자유롭게 입력한 값) 지출을 저장할 때 자동으로 등록한다. 자릿수는 7장의 기본 규칙을 따른다.

나눌 사람과 낸 사람은 여행 참여자이거나 이미 이 지출에 있던 사람이어야 한다. 낸 사람이 나눌 사람에 없어도 된다(대신 내준 돈). 여행당 지출은 1,000건까지다.

### 8.4 정산 계산 (`services/expense_summary.py`, 순수 함수)

```python
def split_even(total: int, person_ids: list[int], expense_id: int) -> dict[int, int]:
    ids = sorted(person_ids)
    n = len(ids)
    quotient, remainder = divmod(total, n)
    start = expense_id % n
    return {p: quotient + (1 if (i - start) % n < remainder else 0) for i, p in enumerate(ids)}


def build_transfers(net: dict[int, int]) -> list[tuple[int, int, int]]:  # (보낼 사람, 받을 사람, 금액)
    net = {p: v for p, v in net.items() if v}
    out = []
    for debtor in sorted(p for p, v in net.items() if v < 0):      # 1) 딱 맞는 짝
        match = next((c for c in sorted(net) if net[c] == -net[debtor]), None)
        if match is not None:
            out.append((debtor, match, -net[debtor]))
            net[debtor] = net[match] = 0
    while any(net.values()):                                      # 2) 큰 금액끼리
        debtor = min(net, key=lambda p: (net[p], p))
        creditor = min(net, key=lambda p: (-net[p], p))
        amount = min(-net[debtor], net[creditor])
        out.append((debtor, creditor, amount))
        net[debtor] += amount
        net[creditor] -= amount
    return out
```

받을 돈 = 낸 돈 − 자기 몫. 환율 미정과 낸 사람 미정은 정산에서 뺀다. 지운 지출은 모든 계산에서 뺀다.

**예제** (1 희경, 2 재승, 3 민수, 정산 통화 원)

| id | 내용 | 정산 금액 | 낸 사람 | 나눌 사람 | 희경 몫 | 재승 몫 | 민수 몫 |
|---|---|---|---|---|---|---|---|
| 1 | 숙소 100,000원 | 100,000 | 희경 | 셋 | 33,333 | 33,334 | 33,333 |
| 2 | 라멘 3,200엔 | 29,920 | 재승 | 셋 | 9,973 | 9,973 | 9,974 |
| 3 | 입장권 12.50달러 | 18,279 | 민수 | 희경, 민수 | 9,139 | | 9,140 |
| 4 | 재승 기념품 50,000원 | 50,000 | 재승 | 재승 | | 50,000 | |

| | 낸 돈 | 자기 몫 | 차이 |
|---|---|---|---|
| 희경 | 100,000 | 52,445 | +47,555 |
| 재승 | 79,920 | 93,307 | −13,387 |
| 민수 | 18,279 | 52,447 | −34,168 |
| 합 | 198,199 | 198,199 | 0 |

송금: 민수가 희경에게 34,168원, 재승이 희경에게 13,387원. 4번은 정산에 영향이 없다.

이 코드로 무작위 20,000건을 돌려 차이의 합이 항상 0이고, 송금을 모두 하면 모두 0이 되며, 횟수가 사람 수 − 1을 넘지 않는 것을 확인했다.

### 8.5 `ExpenseSummary`

```json
{
  "base_currency": "KRW",
  "total": 198199, "count": 4,
  "people": [
    {"person_id": 1, "in_trip": true, "paid": 100000, "share": 52445, "net": 47555},
    {"person_id": 2, "in_trip": true, "paid": 79920, "share": 93307, "net": -13387},
    {"person_id": 3, "in_trip": true, "paid": 18279, "share": 52447, "net": -34168}
  ],
  "transfers": [
    {"from_person_id": 3, "to_person_id": 1, "amount": 34168},
    {"from_person_id": 2, "to_person_id": 1, "amount": 13387}
  ],
  "by_category": [{"choice_id": 8, "amount": 100000, "count": 1}],
  "by_payment_method": [{"choice_id": null, "amount": 198199, "count": 4}],
  "by_date": [{"date": "2026-10-03", "amount": 129920, "count": 2}],
  "by_currency": [{"currency": "JPY", "amount": 3200, "base_amount": 29920, "count": 1}],
  "excluded": {
    "no_payer": {"count": 0, "amount": 0},
    "no_rate": {"count": 0, "by_currency": []}
  }
}
```

(목록은 일부만 적었다.)

- `total`, `count`, `by_category`, `by_payment_method`, `by_date`에는 낸 사람 미정을 포함하고 환율 미정은 뺀다. 그래서 `total = 낸 돈의 합 + no_payer.amount`다.
- 사람별 합계는 `people[].share`(쓴 돈)와 `people[].paid`(낸 돈)다.
- `by_currency`에는 환율 미정도 넣는다. 그때 `base_amount`는 정해진 것만 더한 값이다.
- `people`은 여행 참여자와 지출에 나온 사람의 합집합이다. 빠진 사람은 `in_trip: false`다.
- 카테고리와 결제 수단은 금액 내림차순, 날짜는 오름차순. 고르지 않은 것은 `choice_id: null`이다.

### 8.6 옛 필드로 온 쓰기 (`services/legacy_cost.py`)

`create_item`과 `update_item`은 지금처럼 옛 컬럼에 저장한 뒤, 같은 트랜잭션에서 `sync_legacy_cost(db, item, changed: set[str])`를 부른다. `changed`는 요청에 실제로 들어 있던 필드 이름이다.

1. `cost_amount`, `cost_currency`, `paid_by` 중 바뀐 것이 없으면 끝낸다. 있으면 일정을 flush해 행을 잠근 뒤 다시 읽는다. 옛 화면은 금액과 낸 사람을 따로 보내므로, 두 요청이 겹치면 낸 사람이 빠지거나 지출이 중복 생성되려다 실패한다.
2. `legacy_item_id = item.id`인 지출을 지운 것까지 포함해 찾는다.
3. 일정의 `cost_amount`가 NULL이면, `cost_amount`가 `changed`에 있고 지출이 있을 때 그 지출을 삭제 표시하고 끝낸다.
4. 지출이 없으면 일정의 세 컬럼으로 새로 만든다. 규칙은 마이그레이션과 같다. 나눌 사람은 여행 참여자 전원이다.
5. 지출이 있으면 `changed`에 있는 것만 고친다. 금액은 통화 자릿수로 반올림한다. 지운 지출은 `cost_amount`가 올 때만 되살리고, 다른 필드만 오면 건드리지 않는다. 되살릴 때는 세 값을 모두 옛 컬럼에 맞춘다(지워진 동안 바뀐 낸 사람을 놓치지 않으려고).
6. 금액이 1조를 넘으면 422 `amount_too_large`이고 일정도 저장하지 않는다. 마이그레이션이 건너뛴 옛 값(음수, 1조 초과)이 남은 일정에서 낸 사람만 고치면 지출은 만들지 않고 통과시킨다.

`GET /api/trips/{id}/settlement`는 옛 컬럼을 읽는 지금 코드를 그대로 둔다. 옛 화면은 옛 화면끼리 숫자가 맞는다. 새 프론트는 이 API와 옛 금액 필드를 쓰지 않는다.

`trip.currency`를 PATCH로 바꿀 때 지출(지운 것 포함)이 있으면 409 `currency_in_use`다. 대소문자와 공백만 다른 값은 같은 값으로 보고 통과한다. `null`이나 빈 값은 422다.

## 9. 주변 명소와 링크

### 9.1 `POST /api/places/nearby`

```json
{"lat": 34.6937, "lng": 135.5023, "radius_m": 3000, "categories": ["heritage", "museum"]}
```

- `radius_m`은 300~50,000(구글 상한). `categories`를 생략하면 기본 6종 모두다. 화면의 처음 반경은 3km를 권한다.
- 지역 이름으로 중심을 정하는 것은 기존 `GET /api/places/search`를 쓴다.

```json
{
  "groups": [
    {"category_key": "heritage", "truncated": true, "places": [
      {"source": "google_places", "place_id": "ChIJ...", "name": "오사카 성", "address": "...",
       "lat": 34.6873, "lng": 135.5259, "type_label": "성", "region": "오사카부 오사카시", "distance_m": 2280}
    ]}
  ],
  "failed_categories": [],
  "usage": {"used_today": 12, "limit_per_day": 120}
}
```

(구글 응답 값은 모양을 보이려고 적은 예다.)

처리 순서:
1. 필요한 호출 수(카테고리 수)를 하루 상한에서 먼저 뺀다. 남은 수가 모자라면 호출하지 않고 429 `daily_limit_reached`.
2. 카테고리마다 한 번씩 동시에 부른다. `maxResultCount: 20`, `rankPreference: POPULARITY`, `languageCode: ko`, 필드 마스크는 기존 `SEARCH_FIELD_MASK`(Pro). **이 마스크에 필드를 더하지 않는다.** 평점이나 영업시간을 넣으면 더 비싼 등급이 된다.
3. 일부가 실패하면 200과 `failed_categories`, 모두 실패하면 502 `places_failed`. 실패해도 센 횟수는 돌려놓지 않는다.
4. `truncated`는 구글이 20곳을 준 카테고리에 `true`다. 중복 제거 전 개수로 정한다.
5. 같은 `place_id`가 여러 카테고리에 있으면 market, museum, nature, park, heritage, sight 순으로 앞선 것 하나에만 남긴다.
6. 장소가 아닌 결과는 뺀다(2026-12-25): 글자 없는 이름, `N조메`·`N丁目`, 행정 구역 유형(`tourist_attraction`이 함께 있으면 유지), `point_of_interest` 없이 주소 첫머리가 곧 이름인 것, 중심에서 반경의 2배를 넘는 것(호수와 강은 물가에서 찾아도 중심이 멀 수 있어 제외하지 않음), 같은 카테고리에서 이름이 같고 150m 안인 것.

카테고리와 구글 유형(`services/nearby.py`의 상수 하나):

| key | 이름 | 조건 | 유형 |
|---|---|---|---|
| heritage | 유적지 | includedTypes | historical_landmark, historical_place, castle, monument, cultural_landmark, buddhist_temple, shinto_shrine |
| | | excludedPrimaryTypes | shopping_mall, store, restaurant, cafe, hotel |
| museum | 박물관·미술관 | includedPrimaryTypes | museum, art_museum, history_museum, art_gallery |
| | | includedTypes | museum, art_museum, history_museum, tourist_attraction |
| park | 공원 | includedPrimaryTypes | park, city_park, garden, botanical_garden, national_park, state_park |
| market | 시장 | includedPrimaryTypes | market, farmers_market, flea_market |
| | | excludedTypes | clothing_store, shoe_store, supermarket, discount_store, department_store, convenience_store |
| | | excludedPrimaryTypes | grocery_store |
| nature | 호수·자연 | includedPrimaryTypes | lake, river, beach, island, mountain_peak, nature_preserve, scenic_spot, woods |
| sight | 명소·전망대 | includedPrimaryTypes | tourist_attraction, observation_deck, plaza, amusement_park, zoo, aquarium, ferris_wheel, bridge |
| | | includedTypes | tourist_attraction |

한 카테고리에 조건이 여럿이면 모두 만족하는 곳만 나온다. 2026-12-24에 오사카 3km와 안동 8km에서 12회 호출해 맞췄다(전후 비교는 ADR-0017). 모두 구글 유형 표 A에 있는 것을 확인했다(https://developers.google.com/maps/documentation/places/web-service/place-types).

기존 `search_nearby()`는 AI 추천이 쓰므로 서명을 유지하고, `included_primary_types`, `excluded_types`, `excluded_primary_types`, `max_results` 선택 인자를 더한다. 새 인자를 안 주면 요청 본문이 지금과 같아야 한다.

프론트 규칙:
- 버튼을 눌렀을 때만 부른다. 지도를 끌거나 반경을 움직이는 동안 부르지 않는다.
- 결과는 메모리에만 둔다. `localStorage`나 IndexedDB에 저장하지 않는다(구글 약관).
- 지도 없이 목록만 보이는 화면에는 "Google Maps" 표시를 단다.
- 시장에는 옷 가게나 일반 상점이 조금 섞인다(구글이 `market`으로 등록한 곳). 담기 전에 고르게 한다.
- `truncated`면 "인기 있는 20곳만 보여요"와 함께 한 종류만 다시 찾는 버튼을 준다.

### 9.2 하루 상한 (`services/usage.py`)

| feature | 하루 상한 | 대상 | 월 최대 | 무료 한도 |
|---|---|---|---|---|
| `nearby` | 120 | `POST /api/places/nearby` | 3,720 | 5,000 |
| `places_text` | 100 | `GET /api/places/search`, 링크의 이름 검색 | 3,100 | 5,000 |

날짜는 한국 시간(UTC+9 고정)이다. AI 추천은 여기 세지 않으며 지금의 자체 상한을 그대로 쓴다. `GET /api/places/search`가 상한에 걸리면 429 `daily_limit_reached`이고, 옛 화면에는 영문 `detail`이 보인다.

```python
def reserve(db, feature, n, cap) -> bool:
    # UPDATE 한 문장이라 여러 요청이 겹쳐도 상한을 넘지 않는다. SQLite와 Postgres에서 40개 스레드로 확인했다.
    #   UPDATE api_usage SET count = count + :n
    #   WHERE day = :today AND feature = :f AND count + :n <= :cap
    # 1행이 바뀌면 True. 0행이면 오늘 행을 보고, 정말 자리가 없으면 False.
    # 자리가 있으면(그 사이 다른 요청이 행을 만듦) 처음부터 다시.
    # 행이 없으면 INSERT. 동시에 만든 쪽이 있어 IntegrityError가 나면 롤백하고 처음부터 다시(모두 3번까지).
```

외부 호출 전에 커밋한다. 이 요청의 다른 변경과 섞지 않는다.

### 9.3 `POST /api/places/resolve-link`

구글 지도 링크를 서버가 따라가 위치를 얻는다. **임의 주소는 접속하지 않는다.** 블로그나 숙소 링크는 서버를 거치지 않고 `url`에만 저장하며, 위치는 이름 검색이나 지도에서 찍어 정한다.

```json
{"url": "https://maps.app.goo.gl/AbCdEf"}
```
```json
{"name": "오사카성", "lat": 34.6873, "lng": 135.5259, "precision": "pin", "candidates": [], "url": "https://maps.app.goo.gl/AbCdEf"}
```

접속 규칙:
- `https`만, 포트는 443만, 주소에 사용자 이름이나 비밀번호가 있으면 거부.
- 허용 호스트(완전 일치): `maps.app.goo.gl`, `goo.gl`(경로가 `/maps`로 시작), `maps.google.com`, `www.google.com`과 `google.com`과 `www.google.co.kr`(경로가 `/maps`로 시작).
- `follow_redirects=False`로 직접 따라가며 **매번 호스트를 다시 검사**한다. 최대 4번. 허용하지 않는 곳으로 가면 거기서 멈추고 직전까지의 주소만 해석한다.
- 이미 좌표가 든 주소이면 접속하지 않는다. 제한 시간은 연결과 읽기 각각 5초, 전부 합해 10초. 넘으면 그때까지 얻은 주소만 해석한다. 본문은 읽지 않는다(`client.stream`).
- 쿠키와 키를 보내지 않는다.

위치 해석 순서:
1. `!3d<위도>!4d<경도>`: `precision: "pin"`
2. `q=`, `query=`, `ll=`의 `위도,경도`: `"pin"`
3. `/place/<이름>`, `/search/<이름>`, 또는 `q=`나 `query=`에 좌표가 아닌 글자(휴대폰 공유 링크의 `?q=이름, 주소`): 이름으로 Text Search 한 번(`places_text`에서 셈). 결과를 `candidates`(최대 5곳)로 주고 사용자가 고른다. 좌표는 `null`. 하루 상한에 걸리거나 구글이 실패하면 오류가 아니라 빈 `candidates`이고 4번이나 5번으로 넘어간다
4. `/@위도,경도,`: 화면 중심일 뿐이므로 `"view"`. 지도에서 확인하게 한다. 3번과 함께 있으면 검색의 `bias`로 쓴다
5. 아무것도 없음: 200, 좌표 `null`. 화면은 지도에서 찍도록 안내한다

`!3d!4d`와 `/@`는 구글이 문서로 보장한 형식이 아니다. 실제 공유 링크로는 시험하지 못했으므로, 구현할 때 휴대폰에서 공유한 링크 3개로 확인한다. 해석에 실패해도 등록은 할 수 있어야 한다.

## 10. 관심 장소

| 메서드와 경로 | 요청 | 응답 |
|---|---|---|
| `GET /api/trips/{id}/saved-places` | | 200 `SavedPlace[]` |
| `POST /api/trips/{id}/saved-places` | 아래 | 201 `SavedPlace`. 같은 `place_id`가 이미 담겨 있으면 200과 기존 것 |
| `PATCH /api/saved-places/{id}` | `category_id`, `title`, `memo`, `url`, `lat`, `lng`, `address` | 200 `SavedPlace` |
| `POST /api/saved-places/{id}/add-to-day` | `{"day_id": 41, "position": 2}` (`position` 선택) | 201 `ItineraryItem` |

```json
{"category_id": 20, "title": "관심 숙소 A", "source": "link", "url": "https://example.com/room", "lat": null, "lng": null, "memo": "조식 포함", "added_by_id": 1}
```

- 응답의 `itinerary_items`는 이 장소로 만든 일정이다: `[{"item_id": 88, "day_id": 41, "date": "2026-10-03"}]`. 화면은 "3일차에 넣음"을 이것으로 보인다.
- `add-to-day`는 제목, 장소 정보, 링크, 메모를 복사해 그날에 넣고 `saved_place_id`를 남긴다. 그 뒤로 둘은 따로 고쳐진다. 여러 날에 넣을 수 있다. 일정의 `source`는 `google_places`이면 그대로, 나머지는 `manual`이다. 다른 여행의 날짜이면 422다.
- **넣을 자리**: `add-to-day`와 `POST /api/days/{id}/items`는 `position`(0부터)을 받는다. 그 자리에 넣고 뒤를 하나씩 민다. 없거나 일정 수 이상이면 맨 뒤다. 음수는 422다.
- 관심 장소를 지워도 일정은 남고, 일정을 지워도 관심 장소는 남는다. 지운 장소로 만든 일정에는 `saved_place_id`가 최대 30일 남아 있으므로, 화면은 `saved_places`에 없는 id를 "연결 없음"으로 본다.
- `added_by_id`, 할 일의 `assignee_id`, 카드와 답글의 `author_id`는 보관되지 않은 사람이면 된다. 여행 참여자가 아니어도 된다(돈 계산에 쓰이지 않고, 여행에서 뺀 사람이 남긴 글도 고칠 수 있어야 한다).
- 여행당 300곳까지. 위도 −90~90, 경도 −180~180이고 하나만 보내면 422다.

## 11. 준비 공간

### 할 일·준비물

`POST /api/trips/{id}/checklist`와 `PATCH /api/checklist/{id}`에 `kind`, `due_date`, `assignee_id`를 더한다. 안 보내면 `pack`, `null`, `null`이라 옛 프론트가 그대로 동작한다. 상한은 100개에서 200개로 올린다.

`POST /api/trips/{id}/checklist/bulk`: 기본 준비물 넣기

```json
{"items": [{"text": "여권", "kind": "pack"}, {"text": "환전하기", "kind": "todo"}]}
```
```json
{"created": [{"id": 71, "text": "환전하기", "...": "..."}], "skipped": ["여권"]}
```

공백과 대소문자를 무시하고 같은 글이 이미 있으면 건너뛴다. 한 번에 50개까지. 기본 준비물 목록은 프론트가 갖는다.

### 정보 모음

| 메서드와 경로 | 응답 |
|---|---|
| `GET /api/trips/{id}/notes` | 200 `TripNote[]`. 고정 먼저, 그다음 최신순. 답글은 오래된 순으로 포함 |
| `POST /api/trips/{id}/notes` | 201 `TripNote` |
| `PATCH /api/notes/{id}` | 200 `TripNote` |
| `POST /api/notes/{id}/replies` | 201 `NoteReply` |

```json
{"kind": "booking", "title": "숙소 예약", "body": "체크인 15시", "url": "https://example.com", "author_id": 1,
 "is_pinned": true, "booking_date": "2026-10-03", "booking_time": "15:00", "booking_code": "ABC123"}
```

- 예약 칸은 다른 종류에서도 저장한다. 종류를 바꿔도 값이 사라지지 않게 하기 위해서다. 보일지는 화면이 정한다.
- 여행당 카드 200개, 카드당 답글 50개까지. 답글은 고치지 않고 지우고 다시 쓴다.
- `author_id`를 생략하면 `null`이고 화면은 이름 없이 보인다.
- **`travel_tips`는 그대로 둔다.** 정보 모음 화면이 이 글을 맨 위 카드로 함께 보여 주고, 저장은 기존 `PATCH /api/trips/{id}`로 한다. 카드로 복사하지 않는다. 두 곳에 같은 글이 있으면 어느 쪽이 맞는지 알 수 없다.

## 12. 여행과 묶음 조회

### 12.1 여행

- `POST /api/trips`에 `local_currency`, `participant_ids`를 더한다. 참여자를 생략하면 원래 두 사람이다. `PATCH`에는 `local_currency`를 더한다. 통화는 `currency` 테이블에 있어야 한다. 기존 `currency` 입력도 새 여행부터는 같은 검사를 한다.
- `TripRead`에 `local_currency`를 더한다. 목록 화면용으로 `GET /api/trips` 응답에 `place_count`와 `day_count`도 더한다. 쿼리는 여행 수와 상관없이 3번 이하다.
- AI 추천의 `_create_trip`도 참여자를 넣어야 한다. `services/people.py`의 `add_default_participants(db, trip_id)`를 함께 쓴다.
- `PATCH /api/items/{id}`에 `is_visited: bool`을 더한다. `true`이면 `visited_at`을 지금으로, `false`이면 `null`로 한다. 이미 `true`인 것에 `true`를 보내면 시각을 바꾸지 않는다. 응답에는 `visited_at`과 `saved_place_id`를 더한다.
- `PATCH /api/items/{id}`는 `place_id: str | null`도 받는다. 위치를 바꾸면 화면이 새 번호나 `null`을 함께 보낸다. 옛 번호가 남으면 구글 링크가 옛 장소를 연다.

#### 날짜 옮기기 (`day_shift`)

`PATCH /api/trips/{id}`에 `day_shift: "keep_dates" | "keep_order"`를 더한다. 저장되는 값이 아니라 그 요청의 처리 방식이다. 응답 모양은 같다.

```json
{"start_date": "2026-10-04", "end_date": "2026-10-06", "day_shift": "keep_order"}
```

- `keep_dates`(기본, 생략과 같음): 지금처럼 일정은 날짜에 남는다. 벗어난 날은 `out_of_range_days`로 알린다.
- `keep_order`: `start_date`나 `end_date`를 보냈고 새 기간의 두 날짜가 모두 있을 때만 작동한다. 그 밖에는 `keep_dates`와 같다.
  - 옛 기간의 1일차를 새 시작일에 맞춰 차례로 옮긴다. 옛 기간이 없었으면 있는 날 전부를 첫 날짜부터 센다.
  - 날수가 줄면 빠지는 날의 일정을 새 마지막 날 맨 뒤에 원래 순서대로 붙이고 그 날은 지운다. 빠지는 날의 이름(`label`)은 남지 않는다.
  - 옛 기간 밖에 남아 있던 날은 새 기간 밖이면 그대로 두고 `out_of_range_days`에 싣는다. 새 기간 안이면 그 날짜가 되는 날의 맨 뒤에 합친다.
  - 일정 id, 날짜 이름, 지출과 관심 장소의 연결은 유지한다. 지운 일정도 함께 옮겨 복원하면 옮겨진 날로 간다. 지출의 `spent_on`은 바꾸지 않는다.
  - 커밋은 한 번이다. `added_day_ids`에는 새로 만든 날만 있다. 옮긴 날의 id는 그대로이고 날짜가 바뀐다. 지워진 날의 id는 `days`에서 사라지므로 화면은 `days`를 통째로 바꾼다.

`POST /api/trips/{id}/copy`: 지난 여행 복사

```json
{"name": "오사카 다시", "start_date": "2027-04-01", "include": ["items", "checklist", "saved_places", "notes"]}
```

- 201 `TripDetail`. 기간 길이는 원래와 같다. 원래 기간 안의 날짜만 순서대로 옮긴다.
- 원래 여행에 기간이 없으면 날짜 없이 만들고 `items`는 건너뛴다. 기간이 있는데 `start_date`가 없으면 422다.
- 참여자, 정산 통화, 여행지 통화, 팁은 복사한다. **지출은 복사하지 않는다.**
- 일정: 금액, 낸 사람, 다녀옴을 뺀다. 관심 장소를 함께 복사하면 연결도 새 것으로 잇는다.
- 준비물: 체크와 기한을 비운다. 정보 카드: 예약(`booking`)과 답글을 뺀다.
- 모두 한 트랜잭션이다.

### 12.2 `GET /api/trips/{id}/bundle`

여행 화면은 이것 하나로 그린다.

```json
{
  "version": 1,
  "generated_at": "2026-12-24T07:00:00.000Z",
  "trip": {"id": 5, "name": "오사카", "currency": "KRW", "local_currency": "JPY", "travel_tips": null, "...": "..."},
  "days": [{"id": 41, "date": "2026-10-03", "label": null, "sort_order": 0, "items": []}],
  "participants": [1, 2, 3],
  "people": [], "choices": [], "currencies": [],
  "expenses": [], "expense_summary": {},
  "checklist": [], "notes": [], "saved_places": []
}
```

- `people`, `choices`, `currencies`는 보관된 것까지 모두 준다. 과거 지출의 이름을 보이려면 필요하다.
- 쿼리는 날짜나 일정 수와 상관없이 15번 이하여야 한다. 날짜마다 조회하지 않는다.
- `version`은 모양이 달라질 때 올린다. 프론트는 모르는 버전의 사본을 버린다.
- 금액의 옛 필드(`cost_amount` 등)도 정리 배포까지는 일정에 그대로 들어 있다. 새 화면은 읽지 않는다.

### 12.3 기기 사본 규칙 (프론트)

- 여행 목록과 최근에 본 여행 5개의 묶음을 저장한다. 사본에는 저장 시각을 함께 두고 "몇 시에 본 내용"이라고 보인다.
- 앱을 열면 사본을 먼저 보이고 서버가 깨면 바꾼다. 서버 응답 전에는 편집을 막고 이유를 알린다.
- 로그아웃: 사본과 메모리를 먼저 지우고 `logout`을 부른다. 오프라인이라 실패하면 "로그아웃 대기" 표시를 남기고, 다음에 연결되면 `me`보다 먼저 `logout`을 부른다.
- 401을 받으면 사본을 지우고 로그인 화면으로 간다. 연결 실패나 5xx에서는 지우지 않는다.
- 사이트 자체가 오프라인에서 열리려면 서비스 워커가 필요하다. 화면 파일만 저장하고 `/api`는 저장하지 않는다. 직접 쓴 작은 파일로 충분하며 새 의존성은 필요 없다.

## 13. 정리 배포 (새 프론트가 2주 이상 문제없이 쓰인 뒤, 별도 승인)

- `itinerary_item`의 `cost_amount`, `cost_currency`, `paid_by`와 `expense.legacy_item_id` 삭제. 삭제 전에 옛 금액이 있는 일정과 지출을 다시 대조한다.
- `GET .../settlement`, `services/settlement.py`, `services/legacy_cost.py`, `app_settings`의 이름 컬럼 삭제.
- 쿠키 `SameSite`를 `lax`로 변경.

## 14. 시험 목록

공통: 시험마다 임시 DB에 `alembic upgrade head`를 실행한다. `DATABASE_URL`은 앱을 import하기 전에 정한다. 구글, 제미나이, 링크 접속은 모두 가짜로 바꾸고, 가짜로 바꾸지 않은 외부 접속이 나가면 실패하게 한다.

실행: `backend/`에서 `../venv312/Scripts/python.exe -m unittest discover -s tests -t .`. 이 컴퓨터의 임시 Postgres로 돌리려면 환경 변수 `TEST_POSTGRES_URL`을 준다(예: `postgresql+psycopg://postgres@127.0.0.1:55439/postgres`). 다른 컴퓨터 주소는 거부한다. 겹친 요청 시험(`tests/test_concurrency.py`)은 이때만 돈다.

| 영역 | 확인할 것 |
|---|---|
| 접속 | 틀린 비밀번호 401과 code / 10회 실패 뒤 429와 `Retry-After` / 다른 IP로 나눠도 100회에서 429 / 성공하면 초기화 / DB 실패 503 / 로그아웃 쿠키 속성 / `/api` 응답의 `no-store` |
| 마이그레이션 | 이상한 값이 섞인 11건(빈 통화, 소문자 통화, 다른 통화, 모르는 통화, 소수 원, 음수, 무한대, 0, 금액 없음, 낸 사람 없음, 모르는 사람) / 바꾼 이름 유지 / 설정 행 없음 / 빈 DB / 모델과 마이그레이션 일치(`alembic check`) |
| 옛 프론트 호환 | ① 금액 있는 일정 추가 ② 금액만 수정 ③ 낸 사람만 수정하면 새 화면에서 고친 금액이 유지됨 ④ 금액 지우기 ⑤ 지운 뒤 다시 입력 ⑥ 금액 없이 낸 사람만 있다가 금액 입력 ⑦ 금액과 무관한 수정은 지출을 안 건드림. 그 밖에 옛 정산 응답 모양과 설정 PATCH |
| 삭제 | 7종 삭제, 재삭제, 복원, 재복원 / 5장 표의 조회 위치마다 지운 것이 안 보임 / 일정을 가운데서 지우고 복원하면 원래 자리 / 지운 뒤 순서 변경 / 30일 지난 것만 실제 삭제 / 일정 삭제 뒤 지출 유지 |
| 사람·목록 | 안 쓴 사람 삭제, 쓴 사람 보관 / 원래 두 사람 잠금 / 참여자에서 뺀 사람이 정산에 남음 / 장소 카테고리 409와 `move_to` / 보관된 이름 다시 추가 / 다른 kind로 이동 거부 |
| 지출 | 8.4 예제 숫자 그대로 / 나머지 배분 / 자릿수 오류 / 청구액 입력 / 금액만 수정 / 통화만 수정 / 같은 `client_id` 두 번 / 환율 미정과 낸 사람 미정 집계 / 혼자 쓴 돈 / 다른 여행의 장소 거부 / 무작위 정산 불변식 |
| 장소 찾기 | 요청 본문(유형, 반경, 마스크) / 중복 제거 순서 / `truncated` / 일부 실패 / 상한에서 외부 호출 0회 / 겹친 요청에서도 상한 유지 / AI 추천이 쓰는 기존 호출 본문 불변 |
| 링크 | 허용하지 않은 호스트, `http`, 다른 포트, `google.com.example.com`, `user@`, 내부 IP로 가는 리디렉션, 5번 이상 리디렉션 모두 거부 / 형식별 해석 |
| 묶음 | 쿼리 수 상한 / 지운 것 제외 / 없는 여행 404 / 복사 규칙 |
| Postgres | 배포 전에 한 번, 임시 Postgres에서 마이그레이션과 전체 시험을 실행한다. 겹친 요청(옛 금액과 낸 사람, 지출의 금액과 환율, 나눌 사람 둘, 같은 `client_id`)은 여기서만 확인할 수 있다 |

## 15. 작업 순서

| 번호 | 작업 | 먼저 끝나야 할 것 | 담당 권장 |
|---|---|---|---|
| 1 | 시험 기반(`backend/tests/`), `errors.py`, `deps.get_trip_or_404` | | 주니어 |
| 2 | 접속 안정화(2장 백엔드) | 1 | 주니어 |
| 3 | 부록 A 마이그레이션, `models.py` | 1 | 주니어 |
| 4 | 삭제와 되돌리기(5장, 기존 테이블) | 3 | 주니어 |
| 5 | 사람과 설정 호환(6장), 목록과 통화(7장) | 3 | 주니어 |
| 6 | 정산 순수 함수와 시험(8.4, 8.5) | 1 | 주니어, 시니어 검토 |
| 7 | 지출 API(8.1~8.3) | 5, 6 | 주니어 |
| 8 | 옛 필드 옮겨 적기(8.6) | 7 | 시니어 |
| 9 | 준비 공간(11장) | 4, 5 | 주니어 |
| 10 | 관심 장소(10장) | 4, 5 | 주니어 |
| 11 | 호출 상한, 주변 찾기, 링크(9장) | 3 | 주니어, 링크는 시니어 검토 |
| 12 | 여행 필드, 다녀옴, AI 추천 참여자, 복사(12.1) | 5, 9, 10 | 주니어 |
| 13 | 묶음 조회(12.2) | 7, 9, 10, 12 | 주니어 |
| 14 | Postgres 시험, 유형표 품질 확인(구글 호출 최대 12회) | 13 | 시니어, QA |

6번과 11번은 다른 작업과 겹치지 않아 동시에 할 수 있다. 프론트는 16장 타입으로 먼저 시작할 수 있다.

## 16. 프론트 타입 요약

```ts
// 날짜 "YYYY-MM-DD", 시각(*_at) "2026-10-03T04:10:00.000Z"(UTC, new Date()로 읽으면 현지 시각),
// 시간(start_time, end_time, booking_time)은 보낼 때 "15:00", 받을 때 "15:00:00"(시간대 없음).
// 금액은 통화의 보통 단위(원, 달러)인 숫자.
type ChoiceKind = 'payment_method' | 'expense_category' | 'place_category'
type FxSource = 'same' | 'auto' | 'manual' | 'charged' | 'none'
type NoteKind = 'booking' | 'transport' | 'food' | 'caution' | 'other'
type NearbyKey = 'heritage' | 'museum' | 'park' | 'market' | 'nature' | 'sight'

interface Person { id: number; name: string; is_member: boolean; is_archived: boolean }
interface Choice {
  id: number; kind: ChoiceKind; key: string | null; name: string
  color: string | null; icon: string | null; sort_order: number; is_archived: boolean
}
interface Currency {
  code: string; name: string; symbol: string | null
  decimals: number; is_builtin: boolean; is_archived: boolean
}

interface ExpenseInput {
  title: string
  amount: number
  client_id?: string            // 저장 버튼을 누른 순간 한 번 만들고 재시도에도 같은 값
  currency?: string
  fx_rate?: number | null       // 외화 1단위 = 정산 통화 얼마
  fx_source?: 'auto' | 'manual'
  base_amount?: number | null   // 실제 청구액을 직접 넣을 때
  spent_on?: string
  payer_id?: number | null
  share_person_ids?: number[]
  payment_method_id?: number | null
  category_id?: number | null
  memo?: string | null
  itinerary_item_id?: number | null
}
interface Expense {
  id: number; trip_id: number; title: string
  amount: number; currency: string
  base_amount: number | null; base_currency: string
  fx_rate: number | null; fx_source: FxSource
  spent_on: string; payer_id: number | null
  shares: { person_id: number; amount: number | null }[]
  payment_method_id: number | null; category_id: number | null
  memo: string | null; itinerary_item_id: number | null
  created_at: string; updated_at: string
}
interface ChoiceTotal { choice_id: number | null; amount: number; count: number }
interface ExpenseSummary {
  base_currency: string; total: number; count: number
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

interface ChecklistItem {
  id: number; trip_id: number; text: string; is_checked: boolean
  kind: 'pack' | 'todo'; due_date: string | null; assignee_id: number | null; created_at: string
}
interface NoteReply { id: number; note_id: number; text: string; author_id: number | null; created_at: string }
interface TripNote {
  id: number; trip_id: number; kind: NoteKind; title: string
  body: string | null; url: string | null; is_pinned: boolean; author_id: number | null
  booking_date: string | null; booking_time: string | null; booking_code: string | null
  replies: NoteReply[]; created_at: string; updated_at: string
}

interface NearbyPlace {
  source: 'google_places'; place_id: string; name: string; address: string | null
  lat: number; lng: number; type_label: string | null; region: string | null
  distance_m: number | null     // nearby에서는 항상 숫자. 링크 후보는 중심을 모르면 null
}
interface NearbyResult {
  groups: { category_key: NearbyKey; truncated: boolean; places: NearbyPlace[] }[]
  failed_categories: NearbyKey[]
  usage: { used_today: number; limit_per_day: number }
}
interface ResolvedLink {
  name: string | null; lat: number | null; lng: number | null
  precision: 'pin' | 'view' | null; candidates: NearbyPlace[]; url: string
}
interface SavedPlace {
  id: number; trip_id: number; category_id: number; title: string
  source: 'google_places' | 'link' | 'map' | 'manual'
  place_id: string | null; address: string | null; place_category: string | null; region_name: string | null
  lat: number | null; lng: number | null; url: string | null; memo: string | null
  added_by_id: number | null
  itinerary_items: { item_id: number; day_id: number; date: string }[]
  created_at: string; updated_at: string
}

// 기존 타입에 더해지는 필드
interface TripExtra { local_currency: string | null }
interface TripListExtra { place_count: number; day_count: number }
interface ItineraryItemExtra { visited_at: string | null; saved_place_id: number | null }

// 요청에 더해지는 필드
interface TripUpdateExtra { day_shift?: 'keep_dates' | 'keep_order' }  // PATCH /api/trips/{id}
interface ItemCreateExtra { position?: number }                        // POST /api/days/{id}/items
interface AddToDayInput { day_id: number; position?: number }          // POST /api/saved-places/{id}/add-to-day

interface TripBundle {
  version: 1; generated_at: string
  trip: Trip & TripExtra
  days: (Day & { items: (ItineraryItem & ItineraryItemExtra)[] })[]
  participants: number[]
  people: Person[]; choices: Choice[]; currencies: Currency[]
  expenses: Expense[]; expense_summary: ExpenseSummary
  checklist: ChecklistItem[]; notes: TripNote[]; saved_places: SavedPlace[]
}
```

보내는 값(`?`는 생략 가능). `PATCH`는 바꿀 칸만 보낸다. `null`을 적은 칸만 `null`로 지울 수 있다.

```ts
interface PersonInput { name: string; trip_id?: number | null }          // PATCH: { name?, is_archived? }
interface ParticipantsInput { person_ids: number[] }                     // 1명 이상, 전체 교체
interface ChoiceInput { kind: ChoiceKind; name: string; color?: string | null; icon?: string | null }
                                                                         // PATCH: { name?, color?, icon?, is_archived? }
interface CurrencyInput { code: string; name: string; symbol?: string | null; decimals?: number }
                                                                         // PATCH: { name?, symbol? }
interface TripInput {                                                    // PATCH에는 participant_ids가 없다
  name: string; destination?: string | null; start_date?: string | null; end_date?: string | null
  currency?: string; local_currency?: string | null; participant_ids?: number[]
}
interface TripCopyInput {
  name: string; start_date?: string | null
  include?: ('items' | 'checklist' | 'saved_places' | 'notes')[]         // 생략하면 모두
}
interface ChecklistInput {                                               // PATCH도 같은 칸
  text: string; is_checked?: boolean; kind?: 'pack' | 'todo'
  due_date?: string | null; assignee_id?: number | null
}
interface ChecklistBulkInput { items: ChecklistInput[] }                 // 1~50개
interface ChecklistBulkResult { created: ChecklistItem[]; skipped: string[] }
interface TripNoteInput {                                                // PATCH도 같은 칸
  kind: NoteKind; title: string; body?: string | null; url?: string | null
  is_pinned?: boolean; author_id?: number | null
  booking_date?: string | null; booking_time?: string | null; booking_code?: string | null
}
interface NoteReplyInput { text: string; author_id?: number | null }
interface NearbyInput { lat: number; lng: number; radius_m?: number; categories?: NearbyKey[] }  // 기본 3000m, 6종 모두
interface SavedPlaceInput {                                              // lat과 lng는 함께 보낸다
  category_id: number; title: string; source?: SavedPlace['source']
  place_id?: string | null; place_category?: string | null; region_name?: string | null
  address?: string | null; lat?: number | null; lng?: number | null
  url?: string | null; memo?: string | null; added_by_id?: number | null
}                                                                        // PATCH: category_id, title, address, lat, lng, url, memo
interface ItineraryItemPatchExtra { is_visited?: boolean }
interface DeleteResult { result: 'deleted' | 'archived' }                // 사람, 통화. 목록 항목은 moved: number가 더 있다
interface ExpenseList { expenses: Expense[]; summary: ExpenseSummary }   // GET /api/trips/{id}/expenses
interface PlaceSearchHit {                                               // GET /api/places/search?query= (배열)
  place_id: string; name: string; formatted_address: string | null
  lat: number | null; lng: number | null; types: string[]; category: string | null; region: string | null
}

interface ApiErrorBody {                                                 // 1장의 표. 옛 오류에는 code가 없다
  detail: string | object[]                                              // 입력 형식 오류(422)는 배열
  code?: string; field?: string; limit?: number; count?: number
  retry_after?: number; reset_at?: string
}
```

찾은 명소를 담을 때는 이름이 다른 칸이 있다: `NearbyPlace.name → title`, `type_label → place_category`, `region → region_name`. `source`, `place_id`, `address`, `lat`, `lng`는 그대로다. 카테고리는 `Choice.key === category_key`인 장소 카테고리의 `id`다.

서버에 두지 않고 프론트가 하는 것: 장소 사이 직선거리, "다음 갈 곳"(오늘 날짜에서 `visited_at`이 없는 첫 장소), "나는 누구"(브라우저에 `person.id` 저장), 기본 준비물 목록, 환율 조회.

## 부록 A. 마이그레이션 코드

파일은 `backend/alembic/versions/`에 둔다. 현재 head는 `b7d3e9a41c06`이다.

### `c8e4a1d05f21_v2_soft_delete_and_visited.py`

```python
"""v2-1: soft delete columns, itinerary_item.visited_at, trip.local_currency

Revision ID: c8e4a1d05f21
Revises: b7d3e9a41c06
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = 'c8e4a1d05f21'
down_revision: Union[str, Sequence[str], None] = 'b7d3e9a41c06'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 전부 nullable 컬럼 추가다. 테이블 재작성도 백필도 없고, 옛 코드는 이 컬럼을 모른 채 계속 돈다.
    op.add_column('trip', sa.Column('deleted_at', sa.DateTime(), nullable=True))
    op.add_column('trip', sa.Column('local_currency', sa.String(), nullable=True))
    op.add_column('itinerary_item', sa.Column('deleted_at', sa.DateTime(), nullable=True))
    op.add_column('itinerary_item', sa.Column('visited_at', sa.DateTime(), nullable=True))
    op.add_column('checklist_item', sa.Column('deleted_at', sa.DateTime(), nullable=True))


def downgrade() -> None:
    # 주의: 지운 것으로 표시된 행이 다시 보이게 된다(로컬 전용, 운영에서는 쓰지 않는다).
    with op.batch_alter_table('checklist_item') as b:
        b.drop_column('deleted_at')
    with op.batch_alter_table('itinerary_item') as b:
        b.drop_column('visited_at')
        b.drop_column('deleted_at')
    with op.batch_alter_table('trip') as b:
        b.drop_column('local_currency')
        b.drop_column('deleted_at')
```

### `d1f7b2c96e34_v2_people_choices_expenses.py`

```python
"""v2-2: person, trip_participant, currency, choice, expense, expense_share + 기존 금액 이전

Revision ID: d1f7b2c96e34
Revises: c8e4a1d05f21
"""
import datetime as dt
import math
from decimal import ROUND_HALF_UP, Decimal
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = 'd1f7b2c96e34'
down_revision: Union[str, Sequence[str], None] = 'c8e4a1d05f21'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# 이 파일은 app 코드를 import하지 않는다. 나중에 앱 상수가 바뀌어도 과거 마이그레이션 결과가 같아야 한다.
CURRENCIES = [  # code, name, symbol, decimals
    ('KRW', '원', '₩', 0), ('USD', '달러', '$', 2), ('JPY', '엔', '¥', 0), ('EUR', '유로', '€', 2),
]
CHOICES = [  # kind, key, name, color, icon
    ('payment_method', 'credit_card', '신용카드', None, None),
    ('payment_method', 'debit_card', '체크카드', None, None),
    ('payment_method', 'cash', '현금', None, None),
    ('payment_method', 'transfer', '계좌이체·간편결제', None, None),
    ('expense_category', 'meal', '식사', None, 'bowl'),
    ('expense_category', 'cafe', '카페', None, 'cup'),
    ('expense_category', 'drink', '술', None, 'beer'),
    ('expense_category', 'lodging', '숙소', None, 'bed'),
    ('expense_category', 'transport', '교통', None, 'train'),
    ('expense_category', 'admission', '박물관·입장료', None, 'ticket'),
    ('expense_category', 'activity', '액티비티', None, 'flag'),
    ('expense_category', 'shopping', '기념품·쇼핑', None, 'bag'),
    ('expense_category', 'other', '기타', None, 'dots'),
]


def upgrade() -> None:
    now = dt.datetime.utcnow()
    bind = op.get_bind()

    # 1) 테이블 만들기 (참조되는 쪽부터)
    person = op.create_table(
        'person',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('member_key', sa.String(), nullable=True),
        sa.Column('name', sa.String(), nullable=False),
        sa.Column('archived_at', sa.DateTime(), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.UniqueConstraint('member_key', name='uq_person_member_key'),
    )
    participant = op.create_table(
        'trip_participant',
        sa.Column('trip_id', sa.Integer(), sa.ForeignKey('trip.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('person_id', sa.Integer(), sa.ForeignKey('person.id'), primary_key=True),
    )
    currency = op.create_table(
        'currency',
        sa.Column('code', sa.String(), primary_key=True),
        sa.Column('name', sa.String(), nullable=False),
        sa.Column('symbol', sa.String(), nullable=True),
        sa.Column('decimals', sa.Integer(), nullable=False),
        sa.Column('is_builtin', sa.Boolean(), nullable=False),
        sa.Column('archived_at', sa.DateTime(), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=False),
    )
    choice = op.create_table(
        'choice',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('kind', sa.String(), nullable=False),
        sa.Column('key', sa.String(), nullable=True),
        sa.Column('name', sa.String(), nullable=False),
        sa.Column('color', sa.String(), nullable=True),
        sa.Column('icon', sa.String(), nullable=True),
        sa.Column('sort_order', sa.Integer(), nullable=False),
        sa.Column('archived_at', sa.DateTime(), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.UniqueConstraint('kind', 'key', name='uq_choice_kind_key'),
    )
    expense = op.create_table(
        'expense',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('trip_id', sa.Integer(), sa.ForeignKey('trip.id', ondelete='CASCADE'), nullable=False),
        sa.Column('title', sa.String(), nullable=False),
        sa.Column('amount_minor', sa.BigInteger(), nullable=False),
        sa.Column('currency', sa.String(), sa.ForeignKey('currency.code'), nullable=False),
        sa.Column('base_currency', sa.String(), sa.ForeignKey('currency.code'), nullable=False),
        sa.Column('fx_rate', sa.Float(), nullable=True),
        sa.Column('fx_source', sa.String(), nullable=False),
        sa.Column('base_amount_minor', sa.BigInteger(), nullable=True),
        sa.Column('spent_on', sa.Date(), nullable=False),
        sa.Column('payer_id', sa.Integer(), sa.ForeignKey('person.id'), nullable=True),
        sa.Column('payment_method_id', sa.Integer(), sa.ForeignKey('choice.id'), nullable=True),
        sa.Column('category_id', sa.Integer(), sa.ForeignKey('choice.id'), nullable=True),
        sa.Column('memo', sa.String(), nullable=True),
        sa.Column('itinerary_item_id', sa.Integer(),
                  sa.ForeignKey('itinerary_item.id', ondelete='SET NULL'), nullable=True),
        sa.Column('legacy_item_id', sa.Integer(),
                  sa.ForeignKey('itinerary_item.id', ondelete='SET NULL'), nullable=True),
        sa.Column('client_id', sa.String(), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
        sa.Column('deleted_at', sa.DateTime(), nullable=True),
        sa.UniqueConstraint('legacy_item_id', name='uq_expense_legacy_item_id'),
        sa.UniqueConstraint('client_id', name='uq_expense_client_id'),
    )
    op.create_index('ix_expense_trip_id', 'expense', ['trip_id'])
    share = op.create_table(
        'expense_share',
        sa.Column('expense_id', sa.Integer(), sa.ForeignKey('expense.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('person_id', sa.Integer(), sa.ForeignKey('person.id'), primary_key=True),
    )

    # 2) 기본 목록 넣기. id를 직접 적지 않는다(Postgres 시퀀스가 어긋나면 다음 INSERT가 PK 충돌).
    op.bulk_insert(currency, [
        dict(code=c, name=n, symbol=s, decimals=d, is_builtin=True, archived_at=None, created_at=now)
        for c, n, s, d in CURRENCIES
    ])
    op.bulk_insert(choice, [
        dict(kind=k, key=key, name=n, color=color, icon=icon, sort_order=i, archived_at=None, created_at=now)
        for i, (k, key, n, color, icon) in enumerate(CHOICES)
    ])

    # 3) 사람 두 명: 설정에 저장된 현재 이름을 그대로 옮긴다. 설정 행이 없으면 모델 기본값.
    row = bind.execute(sa.text(
        'SELECT participant_1_name, participant_2_name FROM app_settings WHERE id = 1')).first()
    names = tuple(row) if row else ('희경', '재승')
    op.bulk_insert(person, [
        dict(member_key=f'participant_{i}', name=name, archived_at=None, created_at=now)
        for i, name in enumerate(names, start=1)
    ])
    person_by_key = {k: pid for pid, k in bind.execute(sa.select(person.c.id, person.c.member_key))}

    # 4) 모든 기존 여행에 두 사람을 참여자로
    trips = bind.execute(sa.text('SELECT id, currency FROM trip')).all()
    if trips:
        op.bulk_insert(participant, [
            dict(trip_id=t.id, person_id=pid) for t in trips for pid in person_by_key.values()
        ])

    # 5) 일정에 적힌 금액 -> 지출. 원래 컬럼은 지우지도 고치지도 않는다(원본 백업 겸 되돌리기용).
    base_of = {t.id: (t.currency or '').strip().upper() or 'KRW' for t in trips}
    items = bind.execute(sa.text(
        'SELECT i.id, i.title, i.cost_amount, i.cost_currency, i.paid_by, d.trip_id '
        'FROM itinerary_item i JOIN day d ON d.id = i.day_id '
        'WHERE i.cost_amount IS NOT NULL ORDER BY i.id')).all()
    # DATE는 원문 SQL로 읽으면 SQLite가 문자열을 주므로 타입을 지정해 따로 읽는다.
    day_t = sa.table('day', sa.column('id', sa.Integer), sa.column('date', sa.Date))
    item_t = sa.table('itinerary_item', sa.column('id', sa.Integer), sa.column('day_id', sa.Integer))
    date_of = dict(bind.execute(
        sa.select(item_t.c.id, day_t.c.date).join(day_t, day_t.c.id == item_t.c.day_id)).all())

    decimals = {c: d for c, _n, _s, d in CURRENCIES}
    moved = skipped = 0
    for it in items:
        base = base_of[it.trip_id]
        cur = (it.cost_currency or '').strip().upper() or base
        # 정수로 바꿀 수 없는 값은 옮기지 않고 남겨 둔다. 여기서 예외를 던지면 서버가 뜨지 않는다.
        if not math.isfinite(it.cost_amount) or not 0 <= it.cost_amount <= 1e12:
            print(f'[v2] itinerary_item {it.id}: cost not moved (out of range)')
            skipped += 1
            continue
        for code in (cur, base):  # 목록에 없는 통화가 있으면 FK 실패 대신 등록하고 진행
            if code not in decimals:
                op.bulk_insert(currency, [dict(code=code, name=code, symbol=None, decimals=2,
                                               is_builtin=False, archived_at=None, created_at=now)])
                decimals[code] = 2
        minor = int((Decimal(str(it.cost_amount)) * 10 ** decimals[cur]).quantize(Decimal(1), ROUND_HALF_UP))
        same = cur == base
        bind.execute(sa.insert(expense).values(
            trip_id=it.trip_id, title=it.title, amount_minor=minor, currency=cur, base_currency=base,
            fx_rate=1.0 if same else None, fx_source='same' if same else 'none',
            base_amount_minor=minor if same else None, spent_on=date_of[it.id],
            payer_id=person_by_key.get(it.paid_by), itinerary_item_id=it.id, legacy_item_id=it.id,
            created_at=now, updated_at=now))
        moved += 1
    # 나눌 사람 = 두 사람 모두 (지금까지의 정산 규칙과 같다)
    ids = [r[0] for r in bind.execute(sa.select(expense.c.id))]
    if ids:
        op.bulk_insert(share, [dict(expense_id=e, person_id=p) for e in ids for p in person_by_key.values()])
    print(f'[v2] expenses moved={moved} skipped={skipped}')


def downgrade() -> None:
    # 새 화면에서 넣은 지출이 사라진다. 원래 일정 금액 컬럼은 그대로다. 로컬 전용.
    for t in ('expense_share', 'expense', 'choice', 'currency', 'trip_participant', 'person'):
        op.drop_table(t)
```

### `e9a3c5d7b042_v2_prep_space_and_saved_places.py`

```python
"""v2-3: 준비 공간(checklist 확장, trip_note), 관심 장소(saved_place), api_usage

Revision ID: e9a3c5d7b042
Revises: d1f7b2c96e34
"""
import datetime as dt
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = 'e9a3c5d7b042'
down_revision: Union[str, Sequence[str], None] = 'd1f7b2c96e34'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

PLACE_CATEGORIES = [  # key, name, color, icon
    ('heritage', '유적지', '#7a3b12', 'gate'),
    ('museum', '박물관·미술관', '#6a2fb0', 'frame'),
    ('park', '공원', '#16804c', 'tree'),
    ('market', '시장', '#b85600', 'basket'),
    ('nature', '호수·자연', '#007b9e', 'wave'),
    ('sight', '명소·전망대', '#17389c', 'tower'),
    ('other', '기타', '#3b4852', 'dot'),
]


def upgrade() -> None:
    now = dt.datetime.utcnow()
    choice = sa.table('choice', *[sa.column(c, t) for c, t in (
        ('kind', sa.String), ('key', sa.String), ('name', sa.String), ('color', sa.String),
        ('icon', sa.String), ('sort_order', sa.Integer), ('created_at', sa.DateTime))])
    op.bulk_insert(choice, [
        dict(kind='place_category', key=k, name=n, color=c, icon=i, sort_order=idx, created_at=now)
        for idx, (k, n, c, i) in enumerate(PLACE_CATEGORIES)
    ])

    op.create_table(
        'saved_place',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('trip_id', sa.Integer(), sa.ForeignKey('trip.id', ondelete='CASCADE'), nullable=False),
        sa.Column('category_id', sa.Integer(), sa.ForeignKey('choice.id'), nullable=False),
        sa.Column('title', sa.String(), nullable=False),
        sa.Column('source', sa.String(), nullable=False),
        sa.Column('place_id', sa.String(), nullable=True),
        sa.Column('address', sa.String(), nullable=True),
        sa.Column('place_category', sa.String(), nullable=True),
        sa.Column('region_name', sa.String(), nullable=True),
        sa.Column('lat', sa.Float(), nullable=True),
        sa.Column('lng', sa.Float(), nullable=True),
        sa.Column('url', sa.String(), nullable=True),
        sa.Column('memo', sa.String(), nullable=True),
        sa.Column('added_by_id', sa.Integer(), sa.ForeignKey('person.id'), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
        sa.Column('deleted_at', sa.DateTime(), nullable=True),
    )
    op.create_index('ix_saved_place_trip_id', 'saved_place', ['trip_id'])
    # SQLite는 FK가 붙은 컬럼을 ALTER로 더하지 못해 batch가 표를 다시 만든다(env.py 엔진은 FK 강제가 꺼져 있어
    # 그 과정에서 CASCADE가 일어나지 않는다). Postgres에서는 ALTER TABLE 두 줄이다.
    with op.batch_alter_table('itinerary_item') as b:
        b.add_column(sa.Column('saved_place_id', sa.Integer(), nullable=True))
        b.create_foreign_key('fk_itinerary_item_saved_place', 'saved_place',
                             ['saved_place_id'], ['id'], ondelete='SET NULL')

    with op.batch_alter_table('checklist_item') as b:
        b.add_column(sa.Column('kind', sa.String(), nullable=False, server_default='pack'))
        b.add_column(sa.Column('due_date', sa.Date(), nullable=True))
        b.add_column(sa.Column('assignee_id', sa.Integer(), nullable=True))
        b.create_foreign_key('fk_checklist_item_assignee', 'person', ['assignee_id'], ['id'])

    op.create_table(
        'trip_note',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('trip_id', sa.Integer(), sa.ForeignKey('trip.id', ondelete='CASCADE'), nullable=False),
        sa.Column('kind', sa.String(), nullable=False),
        sa.Column('title', sa.String(), nullable=False),
        sa.Column('body', sa.String(), nullable=True),
        sa.Column('url', sa.String(), nullable=True),
        sa.Column('is_pinned', sa.Boolean(), nullable=False),
        sa.Column('author_id', sa.Integer(), sa.ForeignKey('person.id'), nullable=True),
        sa.Column('booking_date', sa.Date(), nullable=True),
        sa.Column('booking_time', sa.Time(), nullable=True),
        sa.Column('booking_code', sa.String(), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
        sa.Column('deleted_at', sa.DateTime(), nullable=True),
    )
    op.create_index('ix_trip_note_trip_id', 'trip_note', ['trip_id'])
    op.create_table(
        'trip_note_reply',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('note_id', sa.Integer(), sa.ForeignKey('trip_note.id', ondelete='CASCADE'), nullable=False),
        sa.Column('text', sa.String(), nullable=False),
        sa.Column('author_id', sa.Integer(), sa.ForeignKey('person.id'), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('deleted_at', sa.DateTime(), nullable=True),
    )
    op.create_index('ix_trip_note_reply_note_id', 'trip_note_reply', ['note_id'])
    op.create_table(
        'api_usage',
        sa.Column('day', sa.Date(), primary_key=True),
        sa.Column('feature', sa.String(), primary_key=True),
        sa.Column('count', sa.Integer(), nullable=False),
    )


def downgrade() -> None:
    for t in ('api_usage', 'trip_note_reply', 'trip_note'):
        op.drop_table(t)
    with op.batch_alter_table('checklist_item') as b:
        b.drop_constraint('fk_checklist_item_assignee', type_='foreignkey')
        b.drop_column('assignee_id')
        b.drop_column('due_date')
        b.drop_column('kind')
    with op.batch_alter_table('itinerary_item') as b:
        b.drop_constraint('fk_itinerary_item_saved_place', type_='foreignkey')
        b.drop_column('saved_place_id')
    op.drop_table('saved_place')
    op.execute("DELETE FROM choice WHERE kind = 'place_category'")
```
