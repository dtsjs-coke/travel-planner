"""경로: 장소 사이의 이동수단과 메모(ADR-0020)."""

import datetime as dt

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlmodel import Session, select

from app.db import get_db
from app.deps import get_trip_or_404
from app.trip_access import item_result, require_trip_write
from app.errors import ApiError
from app.models import Day, ItineraryItem, RouteMemo
from app.schemas import (
    ItineraryItemRead,
    LegsUpdate,
    RouteMemoCreate,
    RouteMemoRead,
    RouteMemoUpdate,
)
from app.services.trash import purge_expired

router = APIRouter(tags=["route"], dependencies=[Depends(require_trip_write("route"))])

MAX_DAY_MEMOS = 50


def _check_day(db: Session, day_id: int) -> None:
    day = db.get(Day, day_id)
    if not day:
        raise HTTPException(status_code=404, detail="Day not found")
    get_trip_or_404(db, day.trip_id)


def _live_item(db: Session, day_id: int, item_id: int) -> ItineraryItem:
    """그날의 지워지지 않은 장소. 그사이 지웠거나 다른 날로 옮겼으면 404."""
    item = db.get(ItineraryItem, item_id)
    if not item or item.day_id != day_id or item.deleted_at is not None or item.archive_group:
        raise HTTPException(status_code=404, detail="Item not found")
    return item


@router.put("/api/days/{day_id}/legs", response_model=list[ItineraryItemRead])
def set_legs(day_id: int, body: LegsUpdate, db: Session = Depends(get_db)):
    """장소와 바로 앞 장소 사이의 이동수단. 하루를 한 번에 바꾸고 되돌리는 데도 쓴다.

    두 장소가 지금 이웃인지는 보지 않는다. 이웃이 아니면 화면이 쓰지 않을 뿐이다.
    """
    _check_day(db, day_id)
    changed = []
    for leg in body.legs:
        before = _live_item(db, day_id, leg.from_item_id)
        item = _live_item(db, day_id, leg.to_item_id)
        if item.leg_from_id != before.id:  # 남아 있던 것은 다른 길의 것이다.
            item.leg_from_id, item.leg_mode, item.leg_memo = before.id, None, None
        if "mode" in leg.model_fields_set:
            item.leg_mode = leg.mode
        if "memo" in leg.model_fields_set:
            item.leg_memo = leg.memo
        item.updated_at = dt.datetime.utcnow()
        db.add(item)
        changed.append(item)
    db.commit()
    for item in changed:
        db.refresh(item)
    return [item_result(db, item) for item in changed]


def _get_memo(db: Session, memo_id: int) -> RouteMemo:
    memo = db.get(RouteMemo, memo_id)
    if not memo:
        raise HTTPException(status_code=404, detail="Memo not found")
    _check_day(db, memo.day_id)
    return memo


@router.post("/api/days/{day_id}/memos", response_model=RouteMemoRead, status_code=201)
def create_memo(day_id: int, body: RouteMemoCreate, db: Session = Depends(get_db)):
    _check_day(db, day_id)
    if body.after_item_id is not None:
        _live_item(db, day_id, body.after_item_id)
    count = db.exec(
        select(func.count(RouteMemo.id)).where(
            RouteMemo.day_id == day_id, RouteMemo.deleted_at.is_(None)
        )
    ).one()
    if count >= MAX_DAY_MEMOS:
        raise ApiError(
            422,
            "limit_reached",
            f"day cannot hold more than {MAX_DAY_MEMOS} memos",
            limit=MAX_DAY_MEMOS,
        )
    memo = RouteMemo(day_id=day_id, **body.model_dump())
    db.add(memo)
    db.commit()
    db.refresh(memo)
    return memo


@router.patch("/api/memos/{memo_id}", response_model=RouteMemoRead)
def update_memo(memo_id: int, body: RouteMemoUpdate, db: Session = Depends(get_db)):
    memo = _get_memo(db, memo_id)
    if memo.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Memo not found")
    patch = body.model_dump(exclude_unset=True)
    if "after_item_id" in patch:
        if patch["after_item_id"] is not None:
            _live_item(db, memo.day_id, patch["after_item_id"])
        memo.position = 0
    for field, value in patch.items():
        setattr(memo, field, value)
    memo.updated_at = dt.datetime.utcnow()
    db.add(memo)
    db.commit()
    db.refresh(memo)
    return memo


@router.delete("/api/memos/{memo_id}", status_code=204)
def delete_memo(memo_id: int, db: Session = Depends(get_db)):
    memo = _get_memo(db, memo_id)
    if memo.deleted_at is not None:
        return
    memo.deleted_at = dt.datetime.utcnow()
    db.add(memo)
    purge_expired(db)
    db.commit()


@router.post("/api/memos/{memo_id}/restore", response_model=RouteMemoRead)
def restore_memo(memo_id: int, db: Session = Depends(get_db)):
    memo = _get_memo(db, memo_id)
    memo.deleted_at = None
    db.add(memo)
    db.commit()
    db.refresh(memo)
    return memo
