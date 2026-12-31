"""관심 장소(v2 명세 5장, 10장)."""

import datetime as dt

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import func
from sqlmodel import Session, select

from app.db import get_db
from app.deps import get_trip_or_404
from app.trip_access import check_shared_choice, require_trip_write
from app.errors import ApiError, invalid_reference
from app.models import Choice, Day, ItineraryItem, SavedPlace
from app.routers.items import make_room
from app.schemas import (
    AddToDayRequest,
    ItineraryItemRead,
    SavedPlaceCreate,
    SavedPlaceRead,
    SavedPlaceUpdate,
)
from app.services.people import check_person
from app.services.saved_places import (
    build_saved_places,
    item_links,
    list_saved_places,
    saved_place_read,
)
from app.services.trash import purge_expired

router = APIRouter(tags=["saved-places"], dependencies=[Depends(require_trip_write("saved-places"))])

MAX_TRIP_SAVED_PLACES = 300


def _find(db: Session, place_id: int) -> SavedPlace:
    place = db.get(SavedPlace, place_id)
    if not place:
        raise HTTPException(status_code=404, detail="Saved place not found")
    return place


def _get_or_404(db: Session, place_id: int) -> SavedPlace:
    place = _find(db, place_id)
    if place.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Saved place not found")
    get_trip_or_404(db, place.trip_id)
    return place


def _read(db: Session, place: SavedPlace) -> SavedPlaceRead:
    return saved_place_read(place, item_links(db, ItineraryItem.saved_place_id == place.id))


def _check_category(db: Session, category_id: int) -> None:
    choice = db.get(Choice, category_id)
    if not choice or choice.kind != "place_category" or choice.archived_at is not None:
        raise invalid_reference("category_id")
    check_shared_choice(db, choice, "category_id")


@router.get("/api/trips/{trip_id}/saved-places", response_model=list[SavedPlaceRead])
def get_saved_places(trip_id: int, db: Session = Depends(get_db)):
    get_trip_or_404(db, trip_id)
    links = item_links(db, Day.trip_id == trip_id, ItineraryItem.saved_place_id.is_not(None))
    return build_saved_places(list_saved_places(db, trip_id), links)


@router.post(
    "/api/trips/{trip_id}/saved-places", response_model=SavedPlaceRead, status_code=201
)
def create_saved_place(
    trip_id: int, body: SavedPlaceCreate, response: Response, db: Session = Depends(get_db)
):
    get_trip_or_404(db, trip_id)
    live = (SavedPlace.trip_id == trip_id, SavedPlace.deleted_at.is_(None))
    if body.place_id:
        existing = db.exec(
            select(SavedPlace).where(*live, SavedPlace.place_id == body.place_id)
        ).first()
        if existing:
            response.status_code = 200
            return _read(db, existing)

    count = db.exec(select(func.count(SavedPlace.id)).where(*live)).one()
    if count >= MAX_TRIP_SAVED_PLACES:
        raise ApiError(
            422,
            "limit_reached",
            f"trip cannot hold more than {MAX_TRIP_SAVED_PLACES} saved places",
            limit=MAX_TRIP_SAVED_PLACES,
        )
    _check_category(db, body.category_id)
    check_person(db, body.added_by_id, "added_by_id")

    place = SavedPlace(trip_id=trip_id, **body.model_dump())
    db.add(place)
    db.commit()
    db.refresh(place)
    return saved_place_read(place, [])


@router.patch("/api/saved-places/{place_id}", response_model=SavedPlaceRead)
def update_saved_place(place_id: int, body: SavedPlaceUpdate, db: Session = Depends(get_db)):
    place = _get_or_404(db, place_id)
    patch = body.model_dump(exclude_unset=True)
    if "category_id" in patch and patch["category_id"] != place.category_id:
        _check_category(db, patch["category_id"])
    for field, value in patch.items():
        setattr(place, field, value)
    place.updated_at = dt.datetime.utcnow()
    db.add(place)
    db.commit()
    db.refresh(place)
    return _read(db, place)


@router.post(
    "/api/saved-places/{place_id}/add-to-day",
    response_model=ItineraryItemRead,
    status_code=201,
)
def add_to_day(place_id: int, body: AddToDayRequest, db: Session = Depends(get_db)):
    """장소 정보를 복사해 그날의 `position`(없으면 맨 뒤)에 넣는다. 그 뒤로 둘은 따로 고쳐진다."""
    place = _get_or_404(db, place_id)
    day = db.get(Day, body.day_id)
    if not day or day.trip_id != place.trip_id:
        raise invalid_reference("day_id")

    item = ItineraryItem(
        day_id=day.id,
        position=make_room(db, day.id, body.position),
        title=place.title,
        source="google_places" if place.source == "google_places" else "manual",
        place_id=place.place_id,
        address=place.address,
        lat=place.lat,
        lng=place.lng,
        url=place.url,
        notes=place.memo,
        place_category=place.place_category,
        region_name=place.region_name,
        saved_place_id=place.id,
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return item


@router.delete("/api/saved-places/{place_id}", status_code=204)
def delete_saved_place(place_id: int, db: Session = Depends(get_db)):
    place = _find(db, place_id)
    if place.deleted_at is not None:
        return
    place.deleted_at = dt.datetime.utcnow()
    db.add(place)
    purge_expired(db)
    db.commit()


@router.post("/api/saved-places/{place_id}/restore", response_model=SavedPlaceRead)
def restore_saved_place(place_id: int, db: Session = Depends(get_db)):
    place = _find(db, place_id)
    get_trip_or_404(db, place.trip_id)
    if place.deleted_at is not None:
        place.deleted_at = None
        db.add(place)
        db.commit()
        db.refresh(place)
    return _read(db, place)
