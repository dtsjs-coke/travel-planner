"""여행별 공유용 코드. 수정 권한과 지출 공개 여부는 요청마다 확인한다.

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


def live_permissions(db: Session, grants: Mapping[int, str]) -> dict[int, tuple[bool, bool]]:
    """유효한 코드에 대해서만 로그인 순으로 (수정 허용, 지출 공개)를 돌려준다."""
    if not grants:
        return {}
    rows = db.exec(
        select(TripViewCode.trip_id, TripViewCode.key, TripViewCode.allow_edit, TripViewCode.show_expenses)
        .join(Trip, Trip.id == TripViewCode.trip_id)
        .where(TripViewCode.trip_id.in_(list(grants)), Trip.deleted_at.is_(None))
    ).all()
    live = {t: (edit, show) for t, key, edit, show in rows if grants.get(t) == key}
    return {t: live[t] for t in grants if t in live}


def _new_values() -> dict:
    return {
        "code": "".join(secrets.choice(ALPHABET) for _ in range(CODE_LENGTH)),
        "key": secrets.token_urlsafe(12),
        "created_at": dt.datetime.utcnow(),
    }


def read_view_code(db: Session, trip_id: int) -> ViewCodeRead:
    row = db.get(TripViewCode, trip_id)
    if row is None:
        return ViewCodeRead(code=None, created_at=None)
    return ViewCodeRead(code=row.code, created_at=row.created_at, show_expenses=row.show_expenses, allow_edit=row.allow_edit)


def _gave_up() -> RuntimeError:
    # DB의 유니크 오류를 그대로 올리면 그 안에 적힌 코드가 로그에 남는다.
    return RuntimeError("could not issue a view code")


def ensure_view_code(db: Session, trip_id: int, *, show_expenses: bool = True, allow_edit: bool = False) -> ViewCodeRead:
    """있으면 있는 코드, 없으면 새 코드(`show_expenses`는 이때만 쓴다). 둘이 동시에 불러도 하나만 남고 같은 것을 받는다."""
    for _ in range(_ATTEMPTS):
        if db.get(TripViewCode, trip_id) is not None:
            return read_view_code(db, trip_id)
        db.add(TripViewCode(trip_id=trip_id, show_expenses=show_expenses, allow_edit=allow_edit, **_new_values()))
        try:
            db.commit()
            return read_view_code(db, trip_id)
        except IntegrityError:  # 다른 요청이 먼저 만들었거나, 다른 여행의 코드와 겹쳤다.
            db.rollback()
    raise _gave_up()


def rotate_view_code(db: Session, trip_id: int) -> ViewCodeRead:
    """새 코드로 바꾼다. 지출을 보일지는 그대로 둔다. 없었으면 만든다."""
    for _ in range(_ATTEMPTS):
        values = _new_values()
        try:
            changed = db.exec(
                update(TripViewCode).where(TripViewCode.trip_id == trip_id).values(**values)
            ).rowcount
            if not changed:
                db.add(TripViewCode(trip_id=trip_id, **values))
            db.commit()
            return read_view_code(db, trip_id)
        except IntegrityError:
            db.rollback()
    raise _gave_up()
