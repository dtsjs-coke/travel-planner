"""정보 카드 조회(v2 명세 11장). 라우터와 묶음 조회가 함께 쓴다."""

from collections.abc import Iterable

from sqlmodel import Session, select

from app.models import TripNote, TripNoteReply
from app.schemas import NoteReplyRead, TripNoteRead


def note_read(note: TripNote, replies: Iterable[TripNoteReply]) -> TripNoteRead:
    return TripNoteRead(
        **note.model_dump(), replies=[NoteReplyRead.model_validate(r) for r in replies]
    )


def live_replies(db: Session, note_id: int) -> list[TripNoteReply]:
    return list(
        db.exec(
            select(TripNoteReply)
            .where(TripNoteReply.note_id == note_id, TripNoteReply.deleted_at.is_(None))
            .order_by(TripNoteReply.created_at, TripNoteReply.id)
        ).all()
    )


def load_trip_notes(db: Session, trip_id: int) -> list[TripNoteRead]:
    """고정 먼저, 그다음 최신순. 쿼리 2번."""
    live = (TripNote.trip_id == trip_id, TripNote.deleted_at.is_(None))
    notes = db.exec(
        select(TripNote)
        .where(*live)
        .order_by(TripNote.is_pinned.desc(), TripNote.created_at.desc(), TripNote.id.desc())
    ).all()
    replies: dict[int, list[TripNoteReply]] = {note.id: [] for note in notes}
    for reply in db.exec(
        select(TripNoteReply)
        .join(TripNote, TripNote.id == TripNoteReply.note_id)
        .where(*live, TripNoteReply.deleted_at.is_(None))
        .order_by(TripNoteReply.created_at, TripNoteReply.id)
    ).all():
        replies[reply.note_id].append(reply)
    return [note_read(note, replies[note.id]) for note in notes]
