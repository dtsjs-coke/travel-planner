"""공유한 여행의 내용만 수정할 수 있다. 관리 기능은 기존 require_session으로 보호한다."""

from fastapi import Depends, Request
from sqlmodel import Session, select

from app.auth import Access, get_access
from app.db import get_db
from app.errors import ApiError, invalid_reference
from app.models import (
    ChecklistItem, Day, Expense, ItineraryItem, RouteMemo, SavedPlace, TripNote, TripNoteReply,
)
from app.schemas import ItineraryItemRead


def _trip_id(db: Session, section: str, params: dict) -> int | None:
    """클라이언트가 보낸 본문 대신 요청 대상 행으로 여행을 찾는다."""
    if "trip_id" in params:
        return int(params["trip_id"])
    if "day_id" in params:
        return db.exec(select(Day.trip_id).where(Day.id == int(params["day_id"]))).first()
    if section in ("items", "route"):
        table, param = (ItineraryItem, "item_id") if section == "items" else (RouteMemo, "memo_id")
        query = select(Day.trip_id).join(table, table.day_id == Day.id).where(table.id == int(params[param]))
    elif section == "notes" and "reply_id" in params:
        query = (select(TripNote.trip_id).join(TripNoteReply, TripNoteReply.note_id == TripNote.id)
                 .where(TripNoteReply.id == int(params["reply_id"])))
    else:
        table, param = {
            "expenses": (Expense, "expense_id"),
            "notes": (TripNote, "note_id"),
            "checklist": (ChecklistItem, "item_id"),
            "saved-places": (SavedPlace, "place_id"),
        }[section]
        query = select(table.trip_id).where(table.id == int(params[param]))
    return db.exec(query).first()


def require_trip_write(section: str):
    def check(request: Request, access: Access = Depends(get_access), db: Session = Depends(get_db)):
        if access.can_edit:
            return
        denied = ApiError(403, "view_only", "Access denied for this trip")
        if not access.edit_ids:
            raise denied
        try:
            trip_id = _trip_id(db, section, request.path_params)
        except (KeyError, ValueError, OverflowError):
            raise denied from None
        if trip_id not in access.edit_ids:
            raise denied
        if section == "expenses" and trip_id not in access.expense_ids:
            raise denied
        # 요청에만 쓰는 Session. 관련 사람·종류를 검사하고 옛 비용 필드를 가릴 때 사용한다.
        db.info["shared_trip"] = trip_id
        db.info["hide_expenses"] = trip_id not in access.expense_ids
    return check


def check_legacy_fields(db: Session, fields: set[str]) -> None:
    # 옛 앱의 자동 지출 생성은 소유자만 쓴다. 공유 사용자는 지출 API를 거친다.
    if db.info.get("shared_trip") and fields & {"cost_amount", "cost_currency", "paid_by"}:
        raise ApiError(403, "view_only", "Legacy expense fields are owner only")


def item_result(db: Session, item: ItineraryItem):
    if not db.info.get("hide_expenses"):
        return item
    return ItineraryItemRead.model_validate(item).model_copy(
        update={"cost_amount": None, "cost_currency": None, "paid_by": None}
    )


def check_shared_choice(db: Session, choice, field: str) -> None:
    trip_id = db.info.get("shared_trip")
    if not trip_id or choice.key is not None:
        return
    table = SavedPlace if choice.kind == "place_category" else Expense
    used = db.exec(select(table.id).where(
        table.trip_id == trip_id, table.deleted_at.is_(None), getattr(table, field) == choice.id,
    )).first()
    if used is None:
        raise invalid_reference(field)
