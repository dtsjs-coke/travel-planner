"""사람과 여행 참여자(v2 명세 6장)."""

import datetime as dt

from fastapi import APIRouter, Depends, HTTPException
from sqlmodel import Session, delete, select

from app.db import get_db
from app.deps import get_trip_or_404, require_session
from app.errors import ApiError, invalid_reference
from app.models import (
    Expense,
    ExpenseShare,
    ChecklistItem,
    Person,
    SavedPlace,
    Trip,
    TripNote,
    TripNoteReply,
    TripParticipant,
)
from app.schemas import (
    DeleteResult,
    ParticipantsUpdate,
    PersonCreate,
    PersonRead,
    PersonUpdate,
)
from app.services.app_settings import mirror_member_name
from app.services.people import add_default_participants, name_taken, participant_ids

router = APIRouter(tags=["people"], dependencies=[Depends(require_session)])

# 사람을 가리키는 모든 칸. 하나라도 쓰이면(지운 항목 포함) 지우지 않고 보관한다.
_PERSON_REFERENCES = (
    Expense.payer_id,
    ExpenseShare.person_id,
    ChecklistItem.assignee_id,
    TripNote.author_id,
    TripNoteReply.author_id,
    SavedPlace.added_by_id,
)


def person_read(person: Person) -> PersonRead:
    return PersonRead(
        id=person.id,
        name=person.name,
        is_member=person.member_key is not None,
        is_archived=person.archived_at is not None,
    )


def _get_person_or_404(db: Session, person_id: int) -> Person:
    person = db.get(Person, person_id)
    if not person:
        raise HTTPException(status_code=404, detail="Person not found")
    return person


def _duplicate_name() -> ApiError:
    return ApiError(422, "duplicate_name", "a person with that name already exists")


def _locked() -> ApiError:
    return ApiError(409, "person_locked", "the original two people cannot be removed")


def _leave_all_trips(db: Session, person_id: int) -> None:
    """모든 여행 참여자에서 뺀다. 참여자가 한 명도 남지 않는 여행에는 원래 두 사람을 넣는다."""
    trip_ids = db.exec(
        select(TripParticipant.trip_id).where(TripParticipant.person_id == person_id)
    ).all()
    db.exec(delete(TripParticipant).where(TripParticipant.person_id == person_id))
    for trip_id in trip_ids:
        if not participant_ids(db, trip_id):
            add_default_participants(db, trip_id)


@router.get("/api/people", response_model=list[PersonRead])
def list_people(db: Session = Depends(get_db)):
    return [person_read(p) for p in db.exec(select(Person).order_by(Person.id)).all()]


@router.post("/api/people", response_model=PersonRead, status_code=201)
def create_person(body: PersonCreate, db: Session = Depends(get_db)):
    if body.trip_id is not None:
        trip = db.get(Trip, body.trip_id)
        if not trip or trip.deleted_at is not None:
            raise invalid_reference("trip_id")
    if name_taken(db, body.name):
        raise _duplicate_name()

    person = Person(name=body.name)
    db.add(person)
    if body.trip_id is not None:
        db.flush()
        db.add(TripParticipant(trip_id=body.trip_id, person_id=person.id))
    db.commit()
    db.refresh(person)
    return person_read(person)


@router.patch("/api/people/{person_id}", response_model=PersonRead)
def update_person(person_id: int, body: PersonUpdate, db: Session = Depends(get_db)):
    person = _get_person_or_404(db, person_id)
    patch = body.model_dump(exclude_unset=True)
    archive = patch.get("is_archived")
    if archive and person.member_key is not None:
        raise _locked()

    name = patch.get("name", person.name)
    will_be_active = not archive if archive is not None else person.archived_at is None
    changes_name = name != person.name
    revives = archive is False and person.archived_at is not None
    if will_be_active and (changes_name or revives) and name_taken(db, name, exclude_ids=(person.id,)):
        raise _duplicate_name()

    if changes_name:
        person.name = name
        if person.member_key is not None:
            mirror_member_name(db, person.member_key, name)
    if archive is True and person.archived_at is None:
        person.archived_at = dt.datetime.utcnow()
        _leave_all_trips(db, person.id)
    elif archive is False:
        person.archived_at = None
    db.add(person)
    db.commit()
    db.refresh(person)
    return person_read(person)


@router.delete("/api/people/{person_id}", response_model=DeleteResult)
def delete_person(person_id: int, db: Session = Depends(get_db)):
    person = _get_person_or_404(db, person_id)
    if person.member_key is not None:
        raise _locked()

    used = any(
        db.exec(select(column).where(column == person_id).limit(1)).first() is not None
        for column in _PERSON_REFERENCES
    )
    _leave_all_trips(db, person_id)
    if used:
        person.archived_at = person.archived_at or dt.datetime.utcnow()
        db.add(person)
    else:
        db.delete(person)
    db.commit()
    return DeleteResult(result="archived" if used else "deleted")


@router.put("/api/trips/{trip_id}/participants", response_model=list[PersonRead])
def set_participants(trip_id: int, body: ParticipantsUpdate, db: Session = Depends(get_db)):
    get_trip_or_404(db, trip_id)
    wanted = set(body.person_ids)
    current = set(participant_ids(db, trip_id))
    people = db.exec(select(Person).where(Person.id.in_(wanted)).order_by(Person.id)).all()
    if len(people) != len(wanted) or any(
        p.archived_at is not None and p.id not in current for p in people
    ):
        raise invalid_reference("person_ids")

    db.exec(
        delete(TripParticipant).where(
            TripParticipant.trip_id == trip_id, TripParticipant.person_id.not_in(wanted)
        )
    )
    for person_id in sorted(wanted - current):
        db.add(TripParticipant(trip_id=trip_id, person_id=person_id))
    result = [person_read(p) for p in people]
    db.commit()
    return result
