"""지난 여행 복사(v2 명세 12.1). 지출은 복사하지 않는다. 커밋은 호출자가 한다."""

import datetime as dt

from fastapi import HTTPException
from sqlmodel import Session, select

from app.models import (
    ChecklistItem,
    Day,
    ItineraryItem,
    RouteMemo,
    SavedPlace,
    Trip,
    TripNote,
    TripParticipant,
)
from app.services.people import participant_ids
from app.services.trip_days import build_days_for_range, validate_date_range

# 새 여행으로 옮기지 않는 일정 칸: 식별자와 옛 금액, 다녀옴, 연결.
_ITEM_SKIP = {
    "id",
    "day_id",
    "position",
    "cost_amount",
    "cost_currency",
    "paid_by",
    "visited_at",
    "deleted_at",
    "saved_place_id",
    "created_at",
    "updated_at",
}


def _copy(row, skip: set[str], **overrides):
    """행을 새 행으로. `skip`의 칸은 모델 기본값을 쓴다."""
    return type(row)(**{**row.model_dump(exclude=skip), **overrides})


def _live(db: Session, model, trip_id: int) -> list:
    return list(
        db.exec(
            select(model)
            .where(model.trip_id == trip_id, model.deleted_at.is_(None))
            .order_by(model.id)
        ).all()
    )


def copy_trip(
    db: Session, source: Trip, *, name: str, start_date: dt.date | None, include: list[str]
) -> Trip:
    has_period = source.start_date is not None and source.end_date is not None
    end_date = None
    if has_period:
        if start_date is None:
            raise HTTPException(status_code=422, detail="start_date is required")
        try:
            end_date = start_date + (source.end_date - source.start_date)
            validate_date_range(start_date, end_date)
        except (ValueError, OverflowError) as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
    else:
        start_date = None

    trip = Trip(
        name=name,
        destination=source.destination,
        start_date=start_date,
        end_date=end_date,
        currency=source.currency,
        local_currency=source.local_currency,
        travel_tips=source.travel_tips,
    )
    db.add(trip)
    db.flush()
    for person_id in participant_ids(db, source.id):
        db.add(TripParticipant(trip_id=trip.id, person_id=person_id))

    place_ids: dict[int, int] = {}
    if "saved_places" in include:
        copies = {
            place.id: _copy(place, {"id", "trip_id", "created_at", "updated_at"}, trip_id=trip.id)
            for place in _live(db, SavedPlace, source.id)
        }
        db.add_all(copies.values())
        db.flush()  # 한 번에 보낸다. 장소마다 보내면 300곳에 왕복 300번이다.
        place_ids = {old_id: new.id for old_id, new in copies.items()}

    if has_period:
        days = build_days_for_range(trip.id, start_date, end_date)
        db.add_all(days)
        db.flush()
        if "items" in include:
            _copy_items(db, source, days, place_ids)

    if "checklist" in include:
        for item in _live(db, ChecklistItem, source.id):
            db.add(
                _copy(
                    item,
                    {"id", "trip_id", "is_checked", "due_date", "created_at"},
                    trip_id=trip.id,
                )
            )

    if "notes" in include:
        skip = {
            "id",
            "trip_id",
            "booking_date",
            "booking_time",
            "booking_code",
            "created_at",
            "updated_at",
        }
        for note in _live(db, TripNote, source.id):
            if note.kind != "booking":
                db.add(_copy(note, skip, trip_id=trip.id))
    return trip


def _copy_items(db: Session, source: Trip, new_days: list[Day], place_ids: dict[int, int]) -> None:
    """원래 기간 안의 날짜만, 시작일에서 며칠째인지에 맞춰 옮긴다. 이동수단과 경로 메모도 함께."""
    by_offset = {(day.date - new_days[0].date).days: day for day in new_days}
    old_days = db.exec(select(Day).where(Day.trip_id == source.id)).all()
    target: dict[int, Day] = {}
    for old in old_days:
        offset = (old.date - source.start_date).days
        if offset in by_offset:
            target[old.id] = by_offset[offset]
            by_offset[offset].label = old.label
            db.add(by_offset[offset])

    positions: dict[int, int] = {}
    items = db.exec(
        select(ItineraryItem)
        .where(ItineraryItem.day_id.in_(list(target)), ItineraryItem.deleted_at.is_(None))
        .order_by(ItineraryItem.day_id, ItineraryItem.position, ItineraryItem.id)
    ).all()
    copies: dict[int, ItineraryItem] = {}
    for item in items:
        day_id = target[item.day_id].id
        if not item.archive_group:
            positions[day_id] = positions.get(day_id, -1) + 1
        copies[item.id] = _copy(
            item,
            _ITEM_SKIP,
            day_id=day_id,
            position=item.position if item.archive_group else positions[day_id],
            saved_place_id=place_ids.get(item.saved_place_id),
        )
    db.add_all(copies.values())
    db.flush()  # 새 번호가 있어야 앞 장소를 이어 줄 수 있다.
    for new in copies.values():
        if new.departure_from_id:
            stay = copies.get(new.departure_from_id)
            new.departure_from_id = stay.id if stay else None
        before = copies.get(new.leg_from_id)
        new.leg_from_id = before.id if before else None
        if before is None:
            new.leg_mode = new.leg_memo = None

    memos = db.exec(
        select(RouteMemo)
        .where(RouteMemo.day_id.in_(list(target)), RouteMemo.deleted_at.is_(None))
        .order_by(RouteMemo.id)
    ).all()
    for memo in memos:
        after = copies.get(memo.after_item_id)
        db.add(
            _copy(
                memo,
                {"id", "created_at", "updated_at"},
                day_id=target[memo.day_id].id,
                after_item_id=after.id if after else None,
            )
        )
