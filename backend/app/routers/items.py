import datetime as dt
from uuid import uuid4

from fastapi import APIRouter, Body, Depends, HTTPException
from sqlmodel import Session, select

from app.db import get_db
from app.deps import get_trip_or_404
from app.trip_access import check_legacy_fields, item_result, require_trip_write
from app.models import Day, ItineraryItem, RouteMemo, Trip
from app.schemas import (
    ItineraryItemCreate,
    ItineraryItemRead,
    ItineraryItemUpdate,
    MoveItemRequest,
    ReorderItemsRequest,
)
from app.services.legacy_cost import sync_legacy_cost
from app.services.trash import purge_expired
from app.services.stays import pin_order, renumber, sync_stays

router = APIRouter(tags=["items"], dependencies=[Depends(require_trip_write("items"))])


def make_room(db: Session, day_id: int, position: int | None) -> int:
    """출발지와 숙소 사이에만 끼워 넣는다."""
    items = _day_items(db, day_id)
    first = int(bool(items and items[0].departure_from_id is not None))
    end = len(items) - int(bool(items and items[-1].is_lodging))
    at = end if position is None else max(first, min(position, end))
    for index, item in enumerate(items):
        item.position = index if index < at else index + 1
    return at


def _day_items(db: Session, day_id: int) -> list[ItineraryItem]:
    """그날의 지워지지 않은 일정(순서대로)."""
    return list(
        db.exec(
            select(ItineraryItem)
            .where(ItineraryItem.day_id == day_id, ItineraryItem.deleted_at.is_(None), ItineraryItem.archive_group.is_(None))
            .order_by(ItineraryItem.position, ItineraryItem.id)
        ).all()
    )


def _memos_after(db: Session, item_id: int) -> list[RouteMemo]:
    """이 장소를 따라다니는 경로 메모(지운 것까지)."""
    return list(db.exec(select(RouteMemo).where(RouteMemo.after_item_id == item_id)).all())


def _check_day_trip(db: Session, day_id: int) -> None:
    """지운 여행 아래의 날짜면 404. 없는 날짜는 호출자가 처리한다."""
    day = db.get(Day, day_id)
    if day:
        get_trip_or_404(db, day.trip_id)


def _get_item_or_404(db: Session, item_id: int) -> ItineraryItem:
    item = db.get(ItineraryItem, item_id)
    if not item or item.deleted_at is not None or item.archive_group:
        raise HTTPException(status_code=404, detail="Item not found")
    _check_day_trip(db, item.day_id)
    return item


def _lock_plan(db: Session, day_id: int) -> Day:
    day = db.get(Day, day_id)
    if day is None:
        raise HTTPException(404, "Day not found")
    if not db.exec(select(Trip.id).where(
        Trip.id == day.trip_id, Trip.deleted_at.is_(None)
    ).with_for_update()).first():
        raise HTTPException(404, "Trip not found")
    return day


@router.post("/api/items/{item_id}/lodging", status_code=204)
def set_lodging(item_id: int, enabled: bool = Body(embed=True), db: Session = Depends(get_db)):
    item = _get_item_or_404(db, item_id)
    day = _lock_plan(db, item.day_id)
    db.refresh(item)
    if item.day_id != day.id or item.departure_from_id or item.archive_group or item.deleted_at:
        raise HTTPException(409, "Select a current stop")
    if enabled:
        for other in _day_items(db, day.id):
            other.is_lodging = other.id == item.id
    else:
        item.is_lodging = False
    sync_stays(db, day.trip_id)
    db.commit()


@router.post("/api/days/{day_id}/archive", status_code=204)
def archive_stops(day_id: int, item_ids: list[int] = Body(embed=True), db: Session = Depends(get_db)):
    _lock_plan(db, day_id)
    items = _day_items(db, day_id)
    wanted = set(item_ids)
    selected = [item for item in items if item.id in wanted and not pin_order(item)]
    if not selected or len(selected) != len(item_ids):
        raise HTTPException(409, "Select movable stops from this day")
    group = uuid4().hex
    for item in selected:
        item.archive_group = group
        item.updated_at = dt.datetime.utcnow()
    renumber([i for i in items if not i.archive_group])
    db.commit()


@router.post("/api/items/{item_id}/unarchive", status_code=204)
def restore_stops(item_id: int, body: MoveItemRequest, db: Session = Depends(get_db)):
    item = db.get(ItineraryItem, item_id)
    if not item:
        raise HTTPException(404, "Item not found")
    source = _lock_plan(db, item.day_id)
    db.refresh(item)
    if not item.archive_group or item.day_id != source.id or item.deleted_at:
        raise HTTPException(409, "Already restored")
    target = db.get(Day, body.target_day_id)
    if not target or target.trip_id != source.trip_id:
        raise HTTPException(422, "Select a day in this trip")

    group = db.exec(
        select(ItineraryItem).where(
            ItineraryItem.day_id == source.id, ItineraryItem.archive_group == item.archive_group,
            ItineraryItem.deleted_at.is_(None),
        ).order_by(ItineraryItem.position, ItineraryItem.id)
    ).all()
    ordered = _day_items(db, target.id)
    if target.id == source.id:
        for stop in group:
            ordered.insert(stop.position, stop)
    else:
        ordered.extend(group)
        for memo in db.exec(select(RouteMemo).where(RouteMemo.after_item_id.in_([i.id for i in group]))):
            memo.day_id = target.id
    for stop in group:
        stop.day_id = target.id
        stop.archive_group = None
        stop.updated_at = dt.datetime.utcnow()
    renumber(ordered)
    db.commit()


@router.get("/api/days/{day_id}/items", response_model=list[ItineraryItemRead])
def list_items(day_id: int, db: Session = Depends(get_db)):
    _check_day_trip(db, day_id)
    return [item_result(db, item) for item in _day_items(db, day_id)]


@router.post("/api/days/{day_id}/items", response_model=ItineraryItemRead, status_code=201)
def create_item(day_id: int, body: ItineraryItemCreate, db: Session = Depends(get_db)):
    day = db.get(Day, day_id)
    if not day:
        raise HTTPException(status_code=404, detail="Day not found")
    get_trip_or_404(db, day.trip_id)

    item = ItineraryItem(
        day_id=day_id,
        position=make_room(db, day_id, body.position),
        **body.model_dump(exclude={"position"}),
    )
    db.add(item)
    check_legacy_fields(db, body.model_fields_set)
    sync_legacy_cost(db, item, body.model_fields_set)
    db.commit()
    db.refresh(item)
    return item_result(db, item)


@router.patch("/api/items/{item_id}", response_model=ItineraryItemRead)
def update_item(item_id: int, body: ItineraryItemUpdate, db: Session = Depends(get_db)):
    item = _get_item_or_404(db, item_id)
    if item.departure_from_id is not None:
        raise HTTPException(409, "Edit the previous day's lodging")
    patch = body.model_dump(exclude_unset=True)
    visited = patch.pop("is_visited", None)
    for field, value in patch.items():
        setattr(item, field, value)
    if visited is False:
        item.visited_at = None
    elif visited and item.visited_at is None:  # 이미 다녀왔으면 시각을 바꾸지 않는다.
        item.visited_at = dt.datetime.utcnow()
    item.updated_at = dt.datetime.utcnow()
    db.add(item)
    check_legacy_fields(db, body.model_fields_set)
    sync_legacy_cost(db, item, body.model_fields_set)
    if item.is_lodging:
        sync_stays(db, db.get(Day, item.day_id).trip_id)
    db.commit()
    db.refresh(item)
    return item_result(db, item)


@router.delete("/api/items/{item_id}", status_code=204)
def delete_item(item_id: int, db: Session = Depends(get_db)):
    item = db.get(ItineraryItem, item_id)
    if not item or item.archive_group:
        raise HTTPException(status_code=404, detail="Item not found")
    if pin_order(item):
        raise HTTPException(409, "Unpin lodging first")
    if item.deleted_at is not None:
        return
    # `position`은 남겨 둔다 — 복원할 때 원래 자리를 찾는 값이다.
    item.deleted_at = dt.datetime.utcnow()
    db.add(item)
    # 뒤에 붙은 메모는 남는다. 장소가 있던 자리를 적어 둔다(장소를 되돌리면 다시 그 뒤로 간다).
    for memo in _memos_after(db, item.id):
        memo.position = item.position
        db.add(memo)
    for index, remaining_item in enumerate(_day_items(db, item.day_id)):
        remaining_item.position = index
        db.add(remaining_item)
    purge_expired(db)
    db.commit()


@router.post("/api/items/{item_id}/restore", response_model=ItineraryItemRead)
def restore_item(item_id: int, db: Session = Depends(get_db)):
    item = db.get(ItineraryItem, item_id)
    if not item or item.archive_group:
        raise HTTPException(status_code=404, detail="Item not found")
    if pin_order(item):
        raise HTTPException(409, "Unpin lodging first")
    _check_day_trip(db, item.day_id)
    if item.deleted_at is None:
        return item_result(db, item)

    ordered = _day_items(db, item.day_id)
    ordered.insert(min(item.position, len(ordered)), item)
    item.deleted_at = None
    item.updated_at = dt.datetime.utcnow()
    renumber(ordered)
    db.commit()
    db.refresh(item)
    return item_result(db, item)


@router.post("/api/items/{item_id}/move", response_model=ItineraryItemRead)
def move_item(item_id: int, body: MoveItemRequest, db: Session = Depends(get_db)):
    """일정을 같은 여행 안의 다른 Day로 옮긴다 (목적지 Day의 맨 뒤에 추가).

    `PATCH /api/items/{id}`에 `day_id`를 얹지 않고 별도 엔드포인트로 둔 이유,
    삽입 위치를 받지 않는 이유, 원본 Day를 재정렬하는 이유는 ADR-0004 참고.
    """
    item = _get_item_or_404(db, item_id)

    # 이미 그 Day에 있으면 아무것도 하지 않고 현재 상태를 그대로 준다(멱등).
    # 여기서 "맨 뒤로 붙이기"를 실행하면 재시도/더블탭이 같은 Day 안의 순서를
    # 몰래 바꿔버린다 — 이동 요청의 의도는 순서 변경이 아니다.
    if pin_order(item):
        raise HTTPException(409, "Unpin lodging first")
    if item.day_id == body.target_day_id:
        return item_result(db, item)

    target_day = db.get(Day, body.target_day_id)
    if not target_day:
        raise HTTPException(status_code=404, detail="Day not found")

    source_day = db.get(Day, item.day_id)
    # `item.day_id`는 NOT NULL FK(CASCADE)라 source_day가 None인 상태는 도달 불가능하다.
    # 별도 분기를 만들지 않고 아래 조건에 합쳐 두어, 만약의 경우에도 500이 아니라 거부가 되게 한다.
    if source_day is None or source_day.trip_id != target_day.trip_id:
        # 다른 여행의 Day로는 옮길 수 없다. 존재하지 않는 것(404)이 아니라
        # "존재하지만 이 요청에서 유효한 대상이 아니다"라 422로 구분한다.
        raise HTTPException(
            status_code=422, detail="target day must belong to the same trip as the item"
        )

    # 읽기를 먼저 다 끝낸 뒤에 item을 수정한다. 순서를 바꾸면 안 되는 이유:
    # SQLAlchemy는 autoflush가 켜져 있어서, `item.day_id`를 바꾼 뒤 SELECT를 날리면
    # 그 변경이 먼저 DB에 flush된다. 그러면 아직 옛 position을 가진 item이 이미
    # 목적지 Day 소속으로 보여서 `make_room()`이 자기 자신의 position을 최댓값으로
    # 집어삼킨다(예: 빈 Day로 옮겼는데 position이 0이 아니라 "옛 position + 1"이 됨).
    source_day_id = item.day_id
    remaining = db.exec(
        select(ItineraryItem)
        .where(
            ItineraryItem.day_id == source_day_id,
            ItineraryItem.id != item.id,
            ItineraryItem.deleted_at.is_(None), ItineraryItem.archive_group.is_(None),
        )
        .order_by(ItineraryItem.position)
    ).all()
    target_position = make_room(db, target_day.id, None)
    for memo in _memos_after(db, item.id):
        memo.day_id = target_day.id
        db.add(memo)

    item.day_id = target_day.id
    item.position = target_position
    # (여기서 `route_role`을 지우던 줄이 있었다 — ADR-0013에서 그 컬럼째로 사라졌다.
    #  이제 동선의 양 끝은 저장된 역할이 아니라 **그 Day의 현재 순서와 숙박시설 여부**로
    #  매번 다시 판정하므로, 항목이 Day를 옮겨도 따라다니는 상태가 없다.)
    item.updated_at = dt.datetime.utcnow()
    db.add(item)

    # 원본 Day에 생긴 position 구멍을 메운다(`delete_item`과 같은 정책).
    # 이동과 재번호 매기기를 한 번의 commit으로 처리해, 중간에 실패해도
    # "옮겨졌는데 원본은 구멍난" 상태가 남지 않게 한다.
    for index, remaining_item in enumerate(remaining):
        remaining_item.position = index
        db.add(remaining_item)

    db.commit()
    db.refresh(item)
    return item_result(db, item)


@router.post("/api/days/{day_id}/items/reorder", response_model=list[ItineraryItemRead])
def reorder_items(day_id: int, body: ReorderItemsRequest, db: Session = Depends(get_db)):
    _lock_plan(db, day_id)
    items = _day_items(db, day_id)
    items_by_id = {item.id: item for item in items}

    if len(body.ordered_item_ids) != len(items) or set(body.ordered_item_ids) != set(items_by_id):
        raise HTTPException(status_code=400, detail="ordered_item_ids must match exactly the items in this day")

    for index, item_id in enumerate(body.ordered_item_ids):
        if pin_order(items[index]) and items[index].id != item_id:
            raise HTTPException(409, "Lodging is pinned")
        items_by_id[item_id].position = index
        db.add(items_by_id[item_id])
    db.commit()

    return [item_result(db, item) for item in _day_items(db, day_id)]
