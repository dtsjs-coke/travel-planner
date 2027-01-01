"""관심 장소 조회(v2 명세 10장). 라우터와 묶음 조회가 함께 쓴다."""

from collections.abc import Iterable

from sqlmodel import Session, select

from app.models import Day, ItineraryItem, SavedPlace
from app.schemas import SavedPlaceItem, SavedPlaceRead

# 그 장소로 만든 일정: (saved_place_id, item_id, day_id, date)
ItemLink = tuple[int, int, int, object]


def saved_place_read(place: SavedPlace, links: Iterable[ItemLink]) -> SavedPlaceRead:
    return SavedPlaceRead(
        **place.model_dump(),
        itinerary_items=[
            SavedPlaceItem(item_id=item_id, day_id=day_id, date=date)
            for _, item_id, day_id, date in links
        ],
    )


def item_links(db: Session, *conditions) -> list[ItemLink]:
    return list(
        db.exec(
            select(ItineraryItem.saved_place_id, ItineraryItem.id, Day.id, Day.date)
            .join(Day, Day.id == ItineraryItem.day_id)
            .where(ItineraryItem.deleted_at.is_(None), ItineraryItem.archive_group.is_(None), *conditions)
            .order_by(Day.date, ItineraryItem.position, ItineraryItem.id)
        ).all()
    )


def list_saved_places(db: Session, trip_id: int) -> list[SavedPlace]:
    return list(
        db.exec(
            select(SavedPlace)
            .where(SavedPlace.trip_id == trip_id, SavedPlace.deleted_at.is_(None))
            .order_by(SavedPlace.id)
        ).all()
    )


def build_saved_places(places: list[SavedPlace], links: list[ItemLink]) -> list[SavedPlaceRead]:
    by_place: dict[int, list[ItemLink]] = {place.id: [] for place in places}
    for link in links:
        if link[0] in by_place:
            by_place[link[0]].append(link)
    return [saved_place_read(place, by_place[place.id]) for place in places]
