"""여행 날짜를 옮길 때 일정을 차례대로 함께 옮긴다(`day_shift: "keep_order"`, 명세 12.1).

1일차는 새 시작일로, 2일차는 그 다음 날로 간다. 날짜 행을 그대로 옮기므로 날짜 이름과
일정 id(지출, 관심 장소 연결)는 바뀌지 않는다. 지출의 날짜는 실제 쓴 날이라 건드리지 않는다.
커밋은 호출자가 한 번에 한다.
"""

import datetime as dt

from fastapi import HTTPException
from sqlmodel import Session, select

from app.models import Day, ItineraryItem, RouteMemo, Trip
from app.services.trip_days import MAX_TRIP_TOTAL_DAYS


def _append_items(db: Session, source: Day, target: Day) -> None:
    """`source`의 일정과 경로 메모를 지운 것까지 모두 `target` 맨 뒤로 원래 순서대로 옮긴다."""
    base = len(
        db.exec(
            select(ItineraryItem.id).where(
                ItineraryItem.day_id == target.id, ItineraryItem.deleted_at.is_(None), ItineraryItem.archive_group.is_(None)
            )
        ).all()
    )
    items = db.exec(
        select(ItineraryItem)
        .where(ItineraryItem.day_id == source.id)
        .order_by(ItineraryItem.position, ItineraryItem.id)
    ).all()
    moved_live = 0
    for item in items:
        item.day_id = target.id
        if item.deleted_at is None and not item.archive_group:
            item.position = base + moved_live
            moved_live += 1
        else:  # 복원하면 붙인 묶음 안의 원래 자리 근처로 간다.
            item.position = base + item.position
        item.updated_at = dt.datetime.utcnow()
        db.add(item)
    for memo in db.exec(select(RouteMemo).where(RouteMemo.day_id == source.id)).all():
        memo.day_id = target.id
        memo.position += base
        db.add(memo)


def shift_days_keep_order(
    db: Session, trip: Trip, old_start: dt.date | None, old_end: dt.date | None
) -> tuple[list[Day], list[Day]]:
    """`trip`에는 새 기간(둘 다 있음)이 들어 있다. (새로 만든 날, 기간 밖에 남은 날)을 돌려준다.

    - 옛 기간 안의 날이 옮길 차례다. 옛 기간이 없었으면 있는 날 전부를 첫 날짜부터 센다.
    - 새 날수를 넘는 날의 일정은 새 마지막 날 뒤에 붙이고 그 날은 지운다.
    - 옛 기간 밖에 남아 있던 날: 새 기간 밖이면 그대로, 새 기간 안이면 그 날짜의 날에 합친다.
    """
    # 옮기는 동안 다른 요청이 이 날짜들에 일정을 넣어 함께 지워지지 않도록 잠근다(Postgres).
    days = db.exec(
        select(Day).where(Day.trip_id == trip.id).order_by(Day.date).with_for_update()
    ).all()
    start, end = trip.start_date, trip.end_date
    length = (end - start).days + 1

    if old_start and old_end:
        sequence = [d for d in days if old_start <= d.date <= old_end]
        anchor = old_start
    else:
        sequence = list(days)
        anchor = days[0].date if days else start

    targets: dict[int, Day] = {}  # 새 시작일에서 며칠째 → 날
    dropped: list[Day] = []
    for day in sequence:
        offset = (day.date - anchor).days
        if offset < length:
            targets[offset] = day
        else:
            dropped.append(day)
    moving = dict(targets)

    sequence_ids = {d.id for d in sequence}
    merged: list[tuple[Day, int]] = []
    leftovers: list[Day] = []
    for day in days:
        if day.id in sequence_ids:
            continue
        offset = (day.date - start).days
        if not 0 <= offset < length:
            leftovers.append(day)
        elif offset in targets:
            merged.append((day, offset))
        else:
            targets[offset] = day  # 날짜가 이미 맞으므로 그대로 새 기간의 날이 된다.

    new_offsets = [o for o in range(length) if o not in targets]
    if len(targets) + len(leftovers) + len(new_offsets) > MAX_TRIP_TOTAL_DAYS:
        raise HTTPException(
            status_code=422,
            detail=(
                f"trip cannot hold more than {MAX_TRIP_TOTAL_DAYS} days "
                "(delete out-of-range days first)"
            ),
        )

    # (trip_id, date) 유일 제약은 행마다 검사하므로, 비어 있는 먼 날짜로 먼저 치운다.
    parked = [*sequence, *(day for day, _ in merged)]
    for index, day in enumerate(parked):
        day.date = dt.date.min + dt.timedelta(days=index)
        db.add(day)
    db.flush()

    added: list[Day] = []
    for offset in range(length):
        date = start + dt.timedelta(days=offset)
        if offset in moving:
            moving[offset].date = date
            db.add(moving[offset])
        elif offset not in targets:
            day = Day(trip_id=trip.id, date=date)
            db.add(day)
            targets[offset] = day
            added.append(day)
    db.flush()

    removed = [(day, targets[offset]) for day, offset in merged]
    removed += [(day, targets[length - 1]) for day in dropped]
    for source, target in removed:
        if target.label is None and source not in dropped:
            target.label = source.label
            db.add(target)
        _append_items(db, source, target)
        db.flush()  # 일정을 먼저 옮겨야 날짜 삭제의 CASCADE에 걸리지 않는다.
        db.delete(source)
        db.flush()
    return added, leftovers
