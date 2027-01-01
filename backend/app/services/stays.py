"""숙소와 다음 날의 출발지를 맞춘다. 호출자가 변경을 한 번에 커밋한다."""

import datetime as dt
from collections import defaultdict

from sqlmodel import Session, select

from app.models import Day, ItineraryItem


def pin_order(item: ItineraryItem) -> int:
    if item.departure_from_id is not None:
        return -1
    return 1 if item.is_lodging else 0


def renumber(items: list[ItineraryItem]) -> None:
    for index, item in enumerate(sorted(items, key=pin_order)):
        item.position = index


def sync_stays(db: Session, trip_id: int) -> None:
    """출발지에는 위치만 복사한다. 시각, 방문 여부, 메모와 지출은 숙소에만 남는다."""
    db.flush()
    days = db.exec(select(Day).where(Day.trip_id == trip_id).order_by(Day.date)).all()
    by_day = defaultdict(list)
    for item in db.exec(
        select(ItineraryItem).join(Day, Day.id == ItineraryItem.day_id)
        .where(Day.trip_id == trip_id, ItineraryItem.deleted_at.is_(None), ItineraryItem.archive_group.is_(None))
        .order_by(ItineraryItem.position, ItineraryItem.id)
    ):
        by_day[item.day_id].append(item)

    previous = None
    previous_date = None
    for day in days:
        items = by_day[day.id]
        if previous_date is None or (day.date - previous_date).days != 1:
            previous = None
        departure = None
        for candidate in [i for i in items if i.departure_from_id is not None]:
            if previous and candidate.departure_from_id == previous.id and not departure:
                departure = candidate
            else:
                candidate.deleted_at = dt.datetime.utcnow()
                items.remove(candidate)
        if previous:
            if not departure:
                departure = ItineraryItem(day_id=day.id, departure_from_id=previous.id, title=previous.title)
                items.append(departure)
                db.add(departure)
            for field in ("title", "source", "place_id", "address", "lat", "lng", "place_category", "region_name", "url"):
                setattr(departure, field, getattr(previous, field))

        # 기간을 줄여 여러 날이 합쳐지면 마지막 숙소만 고정하고 나머지는 장소로 남긴다.
        stays = [item for item in items if item.is_lodging]
        for item in stays[:-1]:
            item.is_lodging = False
        previous = stays[-1] if stays else None
        previous_date = day.date
        renumber(items)
