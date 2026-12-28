"""삭제 표시한 행의 정리(v2 명세 5장, ADR-0018). 예약 작업 없이 삭제 요청에서 부른다."""

import datetime as dt

from sqlmodel import Session, delete

from app.models import (
    ChecklistItem,
    Expense,
    ItineraryItem,
    RouteMemo,
    SavedPlace,
    Trip,
    TripNote,
    TripNoteReply,
)

RETENTION_DAYS = 30

# 참조하는 쪽부터 지운다. 여행을 지우면 나머지는 DB의 CASCADE가 처리한다.
_MODELS = (
    TripNoteReply,
    TripNote,
    Expense,
    SavedPlace,
    ChecklistItem,
    RouteMemo,
    ItineraryItem,
    Trip,
)


def purge_expired(db: Session) -> None:
    """`deleted_at`이 30일보다 오래된 행을 실제로 지운다. 커밋은 호출자가 한다."""
    cutoff = dt.datetime.utcnow() - dt.timedelta(days=RETENTION_DAYS)
    for model in _MODELS:
        db.exec(delete(model).where(model.deleted_at < cutoff))
