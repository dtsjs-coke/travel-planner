"""앱 전역 설정(`AppSettings` 싱글턴 행) 읽기/쓰기.

담는 것은 두 종류다:

- 참가자 두 명의 **표시 이름**. `ItineraryItem.paid_by`에는 이름이 아니라 슬롯 키
  (`participant_1`/`participant_2`)가 저장되므로, 이름 변경은 **이 행 하나만 갱신**하면
  끝나고 지출 데이터는 손대지 않는다 (ADR-0007).
- **기능 토글** (`route_sort_enabled`, `ai_translate_enabled`). 설정 항목이 늘면 key-value가
  아니라 컬럼을 추가한다는 ADR-0007의 결정을 그대로 따른다. 무료 기능 토글은 기본 켜짐,
  **유료 기능 토글은 기본 꺼짐**이다(ADR-0014).
"""

import datetime as dt
from dataclasses import dataclass

from sqlalchemy.exc import IntegrityError
from sqlmodel import Session

from app.models import AppSettings, Person
from app.services.people import member_people, name_taken
from app.services.settlement import PARTICIPANT_1, PARTICIPANT_2, Participant

# 싱글턴 행의 고정 PK. "설정은 하나뿐"을 코드가 아니라 기본키로 강제한다 —
# 조건 없는 `SELECT ... LIMIT 1`을 쓰면 언젠가 두 번째 행이 생겨도 아무도 눈치채지 못한다.
SETTINGS_ROW_ID = 1

# 기능 토글(bool) 컬럼 목록. 토글이 늘면 여기와 모델/스키마/마이그레이션에 추가한다.
# 부분 갱신·"바뀐 게 없으면 쓰지 않음" 판정이 이 목록을 돌기 때문에 토글별 분기가 필요 없다.
_FLAG_COLUMNS: tuple[str, ...] = ("route_sort_enabled", "ai_translate_enabled")

# 참가자 슬롯 키 → `AppSettings`의 이름 컬럼. 이 매핑이 키와 저장 위치를 잇는 유일한 지점이다.
_KEY_TO_NAME_COLUMN: dict[str, str] = {
    PARTICIPANT_1: "participant_1_name",
    PARTICIPANT_2: "participant_2_name",
}


class DuplicateParticipantNameError(ValueError):
    """두 참가자의 이름이 같아지는 변경. 라우터가 422로 바꾼다."""


@dataclass(frozen=True)
class AppSettingsState:
    """마스터 환경설정의 현재 값 전체. 라우터 응답(`AppSettingsRead`)과 1:1이다.

    모델(`AppSettings`) 행을 그대로 돌려주지 않는 이유: 행이 아직 없을 때도 **기본값으로
    동작**해야 하는데(아래 `load_app_settings` 참고), 그 경우 DB에 붙어 있지 않은 ORM 객체를
    라우터까지 흘려보내면 "저장된 행"과 "기본값 객체"를 호출자가 구분해야 한다.
    """

    participants: list[Participant]
    route_sort_enabled: bool
    ai_translate_enabled: bool


def _current_names(row: AppSettings, members: list[Person]) -> dict[str, str]:
    """슬롯 키 → 이름. 정본은 `person`이고 `app_settings` 컬럼은 되돌렸을 때를 위한 사본이다."""
    names = {key: getattr(row, column) for key, column in _KEY_TO_NAME_COLUMN.items()}
    names.update({p.member_key: p.name for p in members if p.member_key in names})
    return names


def _to_state(row: AppSettings, members: list[Person]) -> AppSettingsState:
    names = _current_names(row, members)
    return AppSettingsState(
        participants=[Participant(key=key, name=name) for key, name in names.items()],
        **{column: getattr(row, column) for column in _FLAG_COLUMNS},
    )


def load_app_settings(db: Session) -> AppSettingsState:
    """현재 설정 전체. 설정 행이 아직 없으면 모델 기본값을 쓴다.

    **읽기만 하고 행을 만들지 않는다.** 이 함수는 정산 조회·기능 토글 확인 등 읽기 경로에서도
    불리는데, 조회가 조용히 INSERT를 하면 읽기 요청이 쓰기 트랜잭션이 되고 동시 조회 두 건이
    PK 충돌로 500이 될 수 있다. 행은 실제로 값을 바꿀 때(`update_app_settings`)만 만든다.
    """
    row = db.get(AppSettings, SETTINGS_ROW_ID) or AppSettings()
    return _to_state(row, member_people(db))


def load_participants(db: Session) -> list[Participant]:
    """현재 참가자(슬롯 키 + 이름) 목록. 정산 계산이 쓰는 좁은 뷰."""
    return load_app_settings(db).participants


def _get_or_create_row(db: Session) -> AppSettings:
    row = db.get(AppSettings, SETTINGS_ROW_ID)
    if row is not None:
        return row

    row = AppSettings(id=SETTINGS_ROW_ID)
    db.add(row)
    try:
        db.commit()
    except IntegrityError:
        # 두 요청이 동시에 첫 행을 만들려 한 경우. PK가 고정이라 한쪽만 성공하고,
        # 진 쪽은 상대가 넣은 행(기본값이므로 내용이 같다)을 다시 읽어서 이어가면 된다.
        db.rollback()
        row = db.get(AppSettings, SETTINGS_ROW_ID)
        if row is None:
            raise
    return row


def update_app_settings(
    db: Session,
    *,
    participants: dict[str, str],
    route_sort_enabled: bool | None = None,
    ai_translate_enabled: bool | None = None,
) -> AppSettingsState:
    """설정을 부분 갱신한다. 주지 않은 항목은 그대로 둔다.

    `participants`는 스키마(`AppSettingsUpdate`)에서 이미 검증/정규화된 {슬롯 키: 이름} 맵이다
    (빈 값·공백·모르는 키·길이 초과는 여기 오기 전에 422로 걸린다). 토글 인자
    (`route_sort_enabled`, `ai_translate_enabled`)는 `None`이면 "안 바꿈"이다(스키마가
    명시적 null을 이미 422로 막는다).

    두 사람의 이름이 같아지면 `DuplicateParticipantNameError`를 던진다. 데이터가 깨지는
    건 아니지만("희경이 희경에게 5,000원 송금") 화면이 무의미해지고, 사용자가 의도했을 리 없다.
    """
    row = _get_or_create_row(db)
    members = member_people(db)

    # 부분 갱신을 "적용한 결과"를 먼저 만들어서 검사한 뒤에 반영한다. 컬럼을 하나씩 바꿔가며
    # 검사하면 순서에 따라 통과/거부가 갈린다(예: 두 이름을 서로 맞바꾸는 요청).
    current = _current_names(row, members)
    resulting = {**current, **participants}

    if len({name.casefold() for name in resulting.values()}) != len(resulting):
        raise DuplicateParticipantNameError("participant names must be different from each other")
    member_ids = tuple(p.id for p in members)
    for key, name in participants.items():
        if name != current[key] and name_taken(db, name, exclude_ids=member_ids):
            raise DuplicateParticipantNameError("another person already uses that name")

    requested_flags = {
        "route_sort_enabled": route_sort_enabled,
        "ai_translate_enabled": ai_translate_enabled,
    }
    resulting_flags = {
        column: getattr(row, column) if requested_flags[column] is None else requested_flags[column]
        for column in _FLAG_COLUMNS
    }

    names_unchanged = resulting == current and all(
        getattr(row, column) == resulting[key] for key, column in _KEY_TO_NAME_COLUMN.items()
    )
    flags_unchanged = all(getattr(row, column) == resulting_flags[column] for column in _FLAG_COLUMNS)
    if names_unchanged and flags_unchanged:
        # 바뀐 게 없으면 쓰지 않는다(빈 PATCH도 여기로 온다). 200 + 현재 값.
        return _to_state(row, members)

    for key, column in _KEY_TO_NAME_COLUMN.items():
        setattr(row, column, resulting[key])
    for person in members:
        if person.member_key in resulting:
            person.name = resulting[person.member_key]
            db.add(person)
    for column, value in resulting_flags.items():
        setattr(row, column, value)
    row.updated_at = dt.datetime.utcnow()
    db.add(row)
    db.commit()
    db.refresh(row)
    return _to_state(row, member_people(db))


def mirror_member_name(db: Session, member_key: str, name: str) -> None:
    """`PATCH /api/people/{id}`로 두 사람 이름을 바꿀 때 사본 컬럼도 맞춘다. 커밋은 호출자가 한다."""
    column = _KEY_TO_NAME_COLUMN.get(member_key)
    if column is None:
        return
    row = db.get(AppSettings, SETTINGS_ROW_ID)
    if row is None:
        row = AppSettings(id=SETTINGS_ROW_ID)
        for person in member_people(db):
            if person.member_key in _KEY_TO_NAME_COLUMN:
                setattr(row, _KEY_TO_NAME_COLUMN[person.member_key], person.name)
    setattr(row, column, name)
    row.updated_at = dt.datetime.utcnow()
    db.add(row)
