"""여행별 보기용 접속코드(ADR-0019, 명세 `docs/plans/2026-12-25_view-code-spec.md` 2장).

코드는 `routers/view_code.py`로만 나간다. 로그, 오류 응답, 묶음에 넣지 않는다.
"""

import datetime as dt
import re
import secrets
from collections.abc import Mapping

from sqlalchemy import update
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, select

from app.models import Trip, TripViewCode
from app.schemas import ViewCodeRead

ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz"  # 헷갈리는 0, 1, i, l, o를 뺐다.
CODE_LENGTH = 8
_ATTEMPTS = 5
_SEPARATORS = re.compile(r"[\s\u2010-\u2015\u2212-]+")  # 띄어쓰기와 하이픈(휴대폰이 바꾸는 긴 줄표 포함)
_CODE = re.compile(f"[{ALPHABET}]{{{CODE_LENGTH}}}")


def normalize_view_code(text: str) -> str | None:
    """사람이 적은 코드를 저장된 모양으로. 코드일 수 없는 글이면 None(DB에 묻지 않는다)."""
    code = _SEPARATORS.sub("", text).lower()
    return code if _CODE.fullmatch(code) else None


def find_view_code(db: Session, text: str) -> TripViewCode | None:
    """적은 코드로 볼 수 있는 여행. 지운 여행의 코드는 듣지 않는다."""
    code = normalize_view_code(text)
    if code is None:
        return None
    return db.exec(
        select(TripViewCode)
        .join(Trip, Trip.id == TripViewCode.trip_id)
        .where(TripViewCode.code == code, Trip.deleted_at.is_(None))
    ).first()


def live_trip_ids(db: Session, grants: Mapping[int, str]) -> tuple[int, ...]:
    """토큰에 적힌 {여행: key} 중 지금도 볼 수 있는 여행. 코드를 바꾸면 key가 달라져 빠진다."""
    if not grants:
        return ()
    keys = dict(
        db.exec(
            select(TripViewCode.trip_id, TripViewCode.key)
            .join(Trip, Trip.id == TripViewCode.trip_id)
            .where(TripViewCode.trip_id.in_(list(grants)), Trip.deleted_at.is_(None))
        ).all()
    )
    return tuple(trip_id for trip_id, key in grants.items() if keys.get(trip_id) == key)


def _new_values() -> dict:
    return {
        "code": "".join(secrets.choice(ALPHABET) for _ in range(CODE_LENGTH)),
        "key": secrets.token_urlsafe(12),
        "created_at": dt.datetime.utcnow(),
    }


def _read(values: Mapping) -> ViewCodeRead:
    return ViewCodeRead(code=values["code"], created_at=values["created_at"])


def _gave_up() -> RuntimeError:
    # DB의 유니크 오류를 그대로 올리면 그 안에 적힌 코드가 로그에 남는다.
    return RuntimeError("could not issue a view code")


def ensure_view_code(db: Session, trip_id: int) -> ViewCodeRead:
    """있으면 있는 코드, 없으면 새 코드. 둘이 동시에 불러도 하나만 남고 같은 것을 받는다."""
    for _ in range(_ATTEMPTS):
        row = db.get(TripViewCode, trip_id)
        if row is not None:
            return _read(row.model_dump())
        values = _new_values()
        db.add(TripViewCode(trip_id=trip_id, **values))
        try:
            db.commit()
            return _read(values)
        except IntegrityError:  # 다른 요청이 먼저 만들었거나, 다른 여행의 코드와 겹쳤다.
            db.rollback()
    raise _gave_up()


def rotate_view_code(db: Session, trip_id: int) -> ViewCodeRead:
    """새 코드로 바꾼다. 없었으면 만든다."""
    for _ in range(_ATTEMPTS):
        values = _new_values()
        try:
            changed = db.exec(
                update(TripViewCode).where(TripViewCode.trip_id == trip_id).values(**values)
            ).rowcount
            if not changed:
                db.add(TripViewCode(trip_id=trip_id, **values))
            db.commit()
            return _read(values)
        except IntegrityError:
            db.rollback()
    raise _gave_up()
