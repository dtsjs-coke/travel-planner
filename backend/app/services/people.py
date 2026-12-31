"""사람 명단과 여행 참여자(v2 명세 6장, ADR-0016)."""

from sqlmodel import Session, select

from app.errors import invalid_reference
from app.models import Person, TripParticipant


def member_people(db: Session) -> list[Person]:
    """원래 두 사람(`participant_1`, `participant_2` 순)."""
    return list(
        db.exec(select(Person).where(Person.member_key.is_not(None)).order_by(Person.member_key)).all()
    )


def add_default_participants(db: Session, trip_id: int) -> None:
    """새 여행에 원래 두 사람을 넣는다. 커밋은 호출자가 한다."""
    for person in member_people(db):
        db.add(TripParticipant(trip_id=trip_id, person_id=person.id))


def participant_ids(db: Session, trip_id: int) -> list[int]:
    return list(
        db.exec(
            select(TripParticipant.person_id)
            .where(TripParticipant.trip_id == trip_id)
            .order_by(TripParticipant.person_id)
        ).all()
    )


def name_taken(db: Session, name: str, *, exclude_ids: tuple[int, ...] = ()) -> bool:
    """보관되지 않은 사람 중에 같은 이름(대소문자 무시)이 있는지."""
    folded = name.strip().casefold()
    rows = db.exec(select(Person.id, Person.name).where(Person.archived_at.is_(None))).all()
    return any(
        other.strip().casefold() == folded for person_id, other in rows if person_id not in exclude_ids
    )


def check_person(db: Session, person_id: int | None, field: str) -> None:
    """담당, 작성자, 담은 사람: 있는 사람이고 보관되지 않아야 한다. 값이 바뀔 때만 부른다."""
    if person_id is None:
        return
    trip_id = db.info.get("shared_trip")
    if trip_id and person_id not in participant_ids(db, trip_id):
        raise invalid_reference(field)
    person = db.get(Person, person_id)
    if person is None or person.archived_at is not None:
        raise invalid_reference(field)
