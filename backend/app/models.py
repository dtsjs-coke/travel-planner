import datetime as dt

from sqlalchemy import BigInteger, Column, ForeignKey, Index, Integer, UniqueConstraint, false, true
from sqlmodel import Field, SQLModel


class AppSettings(SQLModel, table=True):
    """앱 전역 설정 — **항상 최대 한 행**(`id=1`)만 존재하는 싱글턴 테이블.

    `app/config.py`의 `Settings`(pydantic-settings)와 혼동하지 말 것. 그쪽은 `.env`/환경변수라
    **재배포해야 바뀌고 배포 환경마다 달라지는 값**(DB URL, 시크릿, CORS)이다. 이 테이블은
    반대로 **두 사용자가 화면에서 실시간으로 바꾸는 값**이라 DB에 있어야 한다(ADR-0007).

    참가자 이름은 여행(Trip)별이 아니라 앱 전역이다 — 같은 두 사람이 모든 여행을 함께 쓰므로
    여행마다 이름을 따로 두면 이름 변경이 여행 수만큼의 조작이 된다.

    설정 항목이 늘면 컬럼을 추가한다. key-value 테이블로 만들지 않은 이유는 ADR-0007 참고.
    """

    __tablename__ = "app_settings"

    # `id`는 항상 1이다(싱글턴). 서비스 레이어(`services/app_settings.py`)가 이 값을 고정해서
    # 읽고 쓰므로, 두 요청이 동시에 첫 행을 만들려 해도 두 번째는 PK 충돌로 실패하고 재조회한다.
    id: int | None = Field(default=None, primary_key=True)
    # 참가자 슬롯 "participant_1" / "participant_2"의 현재 표시 이름.
    # 아래 기본값이 이 앱에서 참가자 이름의 유일한 기본값 정의다 — 행이 아직 없을 때
    # `load_participants()`가 이 모델을 그대로 인스턴스화해서 기본값을 얻는다(중복 정의 방지).
    participant_1_name: str = "희경"
    participant_2_name: str = "재승"
    # "일정 AI 정렬"(ADR-0012) 온/오프. 외부 API를 전혀 쓰지 않는 순수 계산 기능이라 비용은
    # 없지만, 사용자가 화면에서 끌 수 있어야 한다는 요구가 있었다. 꺼져 있으면 프론트가
    # 버튼을 숨기는 것과 **별개로 서버가 403으로 막는다**(UI 숨김은 API 차단이 아니다).
    # 기본값 True: 이 토글은 "새로 켜는 스위치"가 아니라 **끄는 스위치**다(기능이 무료라
    # 기본으로 꺼두면 새 환경에서 기능이 고장난 것처럼 보인다).
    route_sort_enabled: bool = True
    # "여행 도구함 > AI 번역"(ADR-0014) 온/오프. 이 앱에서 **호출할 때마다 돈이 드는** 기능이라
    # 위 `route_sort_enabled`와 기본값이 반대다 — 유료 기능 토글은 **켜는 스위치**다(기본 False).
    # 새 환경(로컬 DB 재생성, 운영 첫 배포)에서 아무도 모르게 과금이 시작되는 일을 막는다.
    # 꺼져 있으면 프론트 숨김과 별개로 서버가 403으로 막는다(route_sort_enabled와 같은 정책).
    ai_translate_enabled: bool = False
    updated_at: dt.datetime = Field(default_factory=dt.datetime.utcnow)


class Trip(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    name: str
    destination: str | None = None
    start_date: dt.date | None = None
    end_date: dt.date | None = None
    currency: str = "KRW"
    # "여행 가이드" 페이지의 팁/추천 메모(ADR-0015). 여행 전체에 대한 **자유 텍스트 한 덩어리**
    # ("칼사다 돌길 미끄러움", "렐루 서점 사전 예약 필수" 등). 희경·재승이 같이 보는 값이라
    # 브라우저 저장이 아니라 DB에 둔다. NULL = 아직 안 적음. 길이 상한은 schemas.py
    # (`MAX_TRIP_TRAVEL_TIPS_LENGTH`)에서 입력 검증으로만 건다(컬럼 제약 없음 — 기존 notes와 같은 정책).
    travel_tips: str | None = None
    # v2: 삭제 표시(30일 뒤 실제 삭제, ADR-0018)와 여행지 통화. `currency`는 정산 통화다.
    deleted_at: dt.datetime | None = None
    local_currency: str | None = None
    created_at: dt.datetime = Field(default_factory=dt.datetime.utcnow)
    updated_at: dt.datetime = Field(default_factory=dt.datetime.utcnow)


class Day(SQLModel, table=True):
    # 한 여행 안에서 같은 날짜의 Day는 하나뿐이다. 애플리케이션 레벨(diff_days_for_range의
    # "이미 있는 날짜는 추가하지 않음")만으로는 동시 요청을 막지 못한다 — 두 트랜잭션이
    # 서로의 커밋 전 상태를 읽고 각자 "이 날짜엔 Day가 없다"고 판단하면 같은 날짜가 2번 INSERT된다.
    # 두 사람이 함께 쓰는 공유 여행 계획이라 실제로 가능한 경로라서 DB 레벨로 못박는다.
    __table_args__ = (UniqueConstraint("trip_id", "date", name="uq_day_trip_id_date"),)

    id: int | None = Field(default=None, primary_key=True)
    trip_id: int = Field(
        sa_column=Column(Integer, ForeignKey("trip.id", ondelete="CASCADE"), nullable=False)
    )
    date: dt.date
    label: str | None = None
    sort_order: int = 0


class ChecklistItem(SQLModel, table=True):
    """여행 단위 준비물/할 일 체크리스트 항목 ("여권 챙기기", "환전 해오기" 등).

    Day가 아니라 Trip에 직접 매달린다 — 여행 전체에 걸친 준비물이라 특정 날짜에
    귀속시킬 대상이 아니고, Day에 붙이면 기간 PATCH로 Day가 범위 밖이 됐을 때
    준비물이 사라지거나 숨는 문제가 생긴다(ADR-0001 참고).

    정렬 컬럼(`position`/`sort_order`)을 두지 않는다. 이번 스코프에 순서 변경 기능이
    없어서 항상 생성 순서로만 조회하며, 그 순서는 `id` 오름차순과 같다.
    (근거와 나중에 정렬이 필요해질 때의 확장 방법은 ADR-0003 참고.)
    """

    __tablename__ = "checklist_item"

    id: int | None = Field(default=None, primary_key=True)
    trip_id: int = Field(
        sa_column=Column(Integer, ForeignKey("trip.id", ondelete="CASCADE"), nullable=False)
    )
    text: str
    is_checked: bool = False
    deleted_at: dt.datetime | None = None
    kind: str = Field(default="pack", sa_column_kwargs={"server_default": "pack"})  # "pack" | "todo"
    due_date: dt.date | None = None
    assignee_id: int | None = Field(default=None, foreign_key="person.id")  # NULL = "같이"
    created_at: dt.datetime = Field(default_factory=dt.datetime.utcnow)


class ItineraryItem(SQLModel, table=True):
    __tablename__ = "itinerary_item"

    is_lodging: bool = False
    departure_from_id: int | None = None  # 전날 숙소의 id. 이 행은 다음 날의 출발 전용이다.
    archive_group: str | None = Field(default=None, max_length=32)

    id: int | None = Field(default=None, primary_key=True)
    day_id: int = Field(
        sa_column=Column(Integer, ForeignKey("day.id", ondelete="CASCADE"), nullable=False)
    )
    position: int = 0
    title: str
    # **주의: 이 컬럼은 "장소 분류"가 아니다.** AI 추천이 만든 항목에는 동선 역할 코드
    # (`arrival`/`departure`/`lodging`/`activity`/`meal`/`cafe`)가 들어 있고(ADR-0009/0010),
    # 수동 항목에는 아무것도 안 들어 있다. 사람이 읽는 장소 분류는 아래 `place_category`다.
    category: str | None = None
    source: str = "manual"  # "google_places" | "manual"
    place_id: str | None = None
    address: str | None = None
    lat: float | None = None
    lng: float | None = None
    start_time: dt.time | None = None
    end_time: dt.time | None = None
    notes: str | None = None

    # --- 상세보기용 장소 정보 (ADR-0011) ------------------------------------------
    # 둘 다 "Places에서 받아 채우되 **사용자가 덮어쓸 수 있는**" 값이다. 그래서 출처를
    # 구분하는 플래그를 두지 않는다 — 서버는 장소를 **등록할 때만** 채우므로 사용자가 고친
    # 값이 나중에 덮여쓰일 일이 없고, 화면도 "누가 넣었는지"에 따라 다르게 보여줄 이유가 없다.
    # Places가 못 주는 지역/카테고리는 드물지 않은 정상 상황이라 NULL을 허용한다.
    # 둘 다 **검색 응답에 이미 실려 오는(= 추가 비용 0)** 값이다. 영업시간은 더 비싼
    # 요금 티어라 기능째로 철회했다(ADR-0011 "철회 기록") — 다시 넣자는 얘기가 나오면
    # 여기에 컬럼을 더하기 전에 그 섹션을 먼저 읽을 것.
    # `place_category`는 "일정 AI 정렬"(ADR-0013)이 **그 Day의 숙소를 찾는 유일한 신호**이기도
    # 하다(라벨에 "호텔"/"게스트하우스" 등이 들어 있으면 숙박시설로 본다). 상세보기에서
    # 사용자가 고칠 수 있는 값이므로, 자동 판별이 틀렸을 때는 이 값을 고치는 것이 탈출구다.
    place_category: str | None = None  # 사람이 읽는 분류 라벨 ("문화센터", "한식당")
    region_name: str | None = None  # "광주광역시 동구"

    # "필수 방문" 표시(ADR-0015). 여행 가이드 페이지에서 큰 마커/별표 + "필수 명소만" 필터의 기준.
    # 두 사람이 공유하는 계획 데이터라 DB에 둔다. NOT NULL + 기본 False — "모른다"는 상태가
    # 따로 없고(표시 안 했으면 필수 아님), 기존 행은 마이그레이션의 server_default로 False가 된다.
    is_must_visit: bool = False

    # (`route_role` 컬럼이 여기 있었다 — ADR-0012의 "사용자가 시작/끝점을 핀으로 고정" 방식.
    #  ADR-0013에서 그 방식 자체가 폐기되어 마이그레이션 `e57c1b0a92d4`로 드롭했다.
    #  그날의 양 끝은 이제 **현재 순서의 처음/마지막**과 **숙박시설 개수**로 결정된다.)

    cost_amount: float | None = None
    cost_currency: str | None = None
    # 이 비용을 결제한 사람의 **참가자 슬롯 키**("participant_1"/"participant_2").
    # NULL = 미지정(정산에서 제외). 표시 이름이 아니라 키를 저장하는 이유는 ADR-0007 참고 —
    # 이름은 `AppSettings`에서 언제든 바뀔 수 있는 런타임 값이라, 여기에 이름을 넣으면
    # 이름을 바꿀 때마다 이 컬럼 전체를 다시 써야 한다.
    # 허용값(PARTICIPANT_KEYS)은 애플리케이션 레벨(schemas.py)에서만 검증한다 — 슬롯이 늘거나
    # 줄 일이 없어 CHECK 제약의 이득이 거의 없고, 모르는 값은 정산에서 "미지정"으로 안전하게
    # 퇴화한다.
    paid_by: str | None = None
    url: str | None = None
    deleted_at: dt.datetime | None = None
    visited_at: dt.datetime | None = None
    saved_place_id: int | None = Field(
        default=None,
        sa_column=Column(
            Integer,
            ForeignKey("saved_place.id", ondelete="SET NULL", name="fk_itinerary_item_saved_place"),
            nullable=True,
        ),
    )
    # 이 장소로 오는 길(ADR-0020). `leg_from_id`가 그날 바로 앞 장소와 같을 때만 쓴다. 순서가 바뀌면
    # 저절로 쓰이지 않고 되돌리면 다시 쓰인다. 그래서 FK를 걸지 않고, 남은 값도 지우지 않는다.
    leg_from_id: int | None = None
    leg_mode: str | None = None  # LegMode. NULL = 앱이 거리로 정한다
    leg_memo: str | None = None
    created_at: dt.datetime = Field(default_factory=dt.datetime.utcnow)
    updated_at: dt.datetime = Field(default_factory=dt.datetime.utcnow)


# --- v2: 사람, 통화, 고르는 목록, 지출, 관심 장소, 정보 모음 (ADR-0016/0018) --------
# 컬럼 정의의 정본은 마이그레이션이다. 여기를 고치면 `alembic check`로 확인할 것.


def _fk(target: str, *, ondelete: str | None = None, **column_kwargs) -> Column:
    return Column(Integer, ForeignKey(target, ondelete=ondelete), **column_kwargs)


class Person(SQLModel, table=True):
    __table_args__ = (UniqueConstraint("member_key", name="uq_person_member_key"),)

    id: int | None = Field(default=None, primary_key=True)
    member_key: str | None = None  # 원래 두 사람만 "participant_1" / "participant_2"
    name: str
    archived_at: dt.datetime | None = None
    created_at: dt.datetime = Field(default_factory=dt.datetime.utcnow)


class TripParticipant(SQLModel, table=True):
    __tablename__ = "trip_participant"

    trip_id: int = Field(sa_column=_fk("trip.id", ondelete="CASCADE", primary_key=True))
    person_id: int = Field(sa_column=_fk("person.id", primary_key=True))


class Currency(SQLModel, table=True):
    code: str = Field(primary_key=True)
    name: str
    symbol: str | None = None
    decimals: int
    is_builtin: bool = False
    archived_at: dt.datetime | None = None
    created_at: dt.datetime = Field(default_factory=dt.datetime.utcnow)


class Choice(SQLModel, table=True):
    __table_args__ = (UniqueConstraint("kind", "key", name="uq_choice_kind_key"),)

    id: int | None = Field(default=None, primary_key=True)
    kind: str  # "payment_method" | "expense_category" | "place_category"
    key: str | None = None  # 기본 항목만
    name: str
    color: str | None = None
    icon: str | None = None
    sort_order: int = 0
    archived_at: dt.datetime | None = None
    created_at: dt.datetime = Field(default_factory=dt.datetime.utcnow)


class Expense(SQLModel, table=True):
    __table_args__ = (
        UniqueConstraint("legacy_item_id", name="uq_expense_legacy_item_id"),
        UniqueConstraint("client_id", name="uq_expense_client_id"),
        Index("ix_expense_trip_id", "trip_id"),
    )

    id: int | None = Field(default=None, primary_key=True)
    trip_id: int = Field(sa_column=_fk("trip.id", ondelete="CASCADE", nullable=False))
    title: str
    amount_minor: int = Field(sa_column=Column(BigInteger, nullable=False))
    currency: str = Field(foreign_key="currency.code")
    base_currency: str = Field(foreign_key="currency.code")
    fx_rate: float | None = None  # 외화 1단위가 정산 통화로 얼마인지
    fx_source: str  # "same" | "auto" | "manual" | "charged" | "none"
    base_amount_minor: int | None = Field(default=None, sa_column=Column(BigInteger, nullable=True))
    spent_on: dt.date
    payer_id: int | None = Field(default=None, foreign_key="person.id")
    payment_method_id: int | None = Field(default=None, foreign_key="choice.id")
    category_id: int | None = Field(default=None, foreign_key="choice.id")
    memo: str | None = None
    itinerary_item_id: int | None = Field(
        default=None, sa_column=_fk("itinerary_item.id", ondelete="SET NULL", nullable=True)
    )
    legacy_item_id: int | None = Field(
        default=None, sa_column=_fk("itinerary_item.id", ondelete="SET NULL", nullable=True)
    )
    client_id: str | None = None
    created_at: dt.datetime = Field(default_factory=dt.datetime.utcnow)
    updated_at: dt.datetime = Field(default_factory=dt.datetime.utcnow)
    deleted_at: dt.datetime | None = None


class ExpenseLeg(SQLModel, table=True):
    """지출 하나를 출발·도착 장소에 연결한다. 장소가 사라져도 실제 지출은 남는다."""

    __tablename__ = "expense_leg"

    expense_id: int = Field(sa_column=_fk("expense.id", ondelete="CASCADE", primary_key=True))
    from_item_id: int = Field(sa_column=_fk("itinerary_item.id", ondelete="CASCADE", nullable=False))
    to_item_id: int = Field(sa_column=_fk("itinerary_item.id", ondelete="CASCADE", nullable=False))


class ExpenseShare(SQLModel, table=True):
    __tablename__ = "expense_share"

    expense_id: int = Field(sa_column=_fk("expense.id", ondelete="CASCADE", primary_key=True))
    person_id: int = Field(sa_column=_fk("person.id", primary_key=True))


class SavedPlace(SQLModel, table=True):
    __tablename__ = "saved_place"
    __table_args__ = (Index("ix_saved_place_trip_id", "trip_id"),)

    id: int | None = Field(default=None, primary_key=True)
    trip_id: int = Field(sa_column=_fk("trip.id", ondelete="CASCADE", nullable=False))
    category_id: int = Field(foreign_key="choice.id")
    title: str
    source: str  # "google_places" | "link" | "map" | "manual"
    place_id: str | None = None
    address: str | None = None
    place_category: str | None = None
    region_name: str | None = None
    lat: float | None = None
    lng: float | None = None
    url: str | None = None
    memo: str | None = None
    added_by_id: int | None = Field(default=None, foreign_key="person.id")
    created_at: dt.datetime = Field(default_factory=dt.datetime.utcnow)
    updated_at: dt.datetime = Field(default_factory=dt.datetime.utcnow)
    deleted_at: dt.datetime | None = None


class RouteMemo(SQLModel, table=True):
    """일정의 장소 사이에 끼워 넣는 메모(ADR-0020). 앞 장소를 따라다닌다.

    그날에 `after_item_id`의 장소가 없으면(지웠거나 맨 앞에 넣음) `position`번째 장소 뒤에 둔다.
    """

    __tablename__ = "route_memo"
    __table_args__ = (Index("ix_route_memo_day_id", "day_id"),)

    id: int | None = Field(default=None, primary_key=True)
    day_id: int = Field(sa_column=_fk("day.id", ondelete="CASCADE", nullable=False))
    after_item_id: int | None = Field(
        default=None, sa_column=_fk("itinerary_item.id", ondelete="SET NULL", nullable=True)
    )
    position: int = 0  # 0 = 하루의 맨 앞
    text: str
    time: dt.time | None = None
    created_at: dt.datetime = Field(default_factory=dt.datetime.utcnow)
    updated_at: dt.datetime = Field(default_factory=dt.datetime.utcnow)
    deleted_at: dt.datetime | None = None


class TripNote(SQLModel, table=True):
    __tablename__ = "trip_note"
    __table_args__ = (Index("ix_trip_note_trip_id", "trip_id"),)

    id: int | None = Field(default=None, primary_key=True)
    trip_id: int = Field(sa_column=_fk("trip.id", ondelete="CASCADE", nullable=False))
    kind: str
    title: str
    body: str | None = None
    url: str | None = None
    is_pinned: bool = False
    author_id: int | None = Field(default=None, foreign_key="person.id")
    booking_date: dt.date | None = None
    booking_time: dt.time | None = None
    booking_code: str | None = None
    created_at: dt.datetime = Field(default_factory=dt.datetime.utcnow)
    updated_at: dt.datetime = Field(default_factory=dt.datetime.utcnow)
    deleted_at: dt.datetime | None = None


class TripNoteReply(SQLModel, table=True):
    __tablename__ = "trip_note_reply"
    __table_args__ = (Index("ix_trip_note_reply_note_id", "note_id"),)

    id: int | None = Field(default=None, primary_key=True)
    note_id: int = Field(sa_column=_fk("trip_note.id", ondelete="CASCADE", nullable=False))
    text: str
    author_id: int | None = Field(default=None, foreign_key="person.id")
    created_at: dt.datetime = Field(default_factory=dt.datetime.utcnow)
    deleted_at: dt.datetime | None = None


class TripViewCode(SQLModel, table=True):
    """여행 하나의 보기용 접속코드(ADR-0019). 행이 있으면 켜진 것이다.

    `trip`의 열로 두지 않는다. 여행 응답과 기기 사본에 코드가 섞여 나가지 않게 하려는 것이다.
    """

    __tablename__ = "trip_view_code"
    __table_args__ = (UniqueConstraint("code", name="uq_trip_view_code_code"),)

    trip_id: int = Field(sa_column=_fk("trip.id", ondelete="CASCADE", primary_key=True))
    code: str = Field(repr=False)
    key: str = Field(repr=False)  # 코드를 바꿀 때마다 달라진다. 동행의 토큰에 넣어 확인한다.
    show_expenses: bool = Field(default=True, sa_column_kwargs={"server_default": true()})  # 코드를 바꿔도 남는다
    allow_edit: bool = Field(default=False, sa_column_kwargs={"server_default": false()})
    created_at: dt.datetime = Field(default_factory=dt.datetime.utcnow)


class ApiUsage(SQLModel, table=True):
    __tablename__ = "api_usage"

    day: dt.date = Field(primary_key=True)
    feature: str = Field(primary_key=True)
    count: int = 0
