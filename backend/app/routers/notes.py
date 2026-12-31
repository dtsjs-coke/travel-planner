"""정보 모음: 카드와 답글(v2 명세 5장, 11장)."""

import datetime as dt

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlmodel import Session, select

from app.db import get_db
from app.deps import get_trip_or_404
from app.trip_access import require_trip_write
from app.errors import ApiError
from app.models import TripNote, TripNoteReply
from app.schemas import (
    NoteReplyCreate,
    NoteReplyRead,
    TripNoteCreate,
    TripNoteRead,
    TripNoteUpdate,
)
from app.services.notes import live_replies, load_trip_notes, note_read
from app.services.people import check_person
from app.services.trash import purge_expired

router = APIRouter(tags=["notes"], dependencies=[Depends(require_trip_write("notes"))])

MAX_TRIP_NOTES = 200
MAX_NOTE_REPLIES = 50


def _limit_error(what: str, limit: int) -> ApiError:
    return ApiError(422, "limit_reached", f"cannot hold more than {limit} {what}", limit=limit)


def _find_note(db: Session, note_id: int) -> TripNote:
    note = db.get(TripNote, note_id)
    if not note:
        raise HTTPException(status_code=404, detail="Note not found")
    return note


def _get_note_or_404(db: Session, note_id: int) -> TripNote:
    note = _find_note(db, note_id)
    if note.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Note not found")
    get_trip_or_404(db, note.trip_id)
    return note


def _find_reply(db: Session, reply_id: int) -> TripNoteReply:
    reply = db.get(TripNoteReply, reply_id)
    if not reply:
        raise HTTPException(status_code=404, detail="Reply not found")
    return reply


@router.get("/api/trips/{trip_id}/notes", response_model=list[TripNoteRead])
def list_notes(trip_id: int, db: Session = Depends(get_db)):
    get_trip_or_404(db, trip_id)
    return load_trip_notes(db, trip_id)


@router.post("/api/trips/{trip_id}/notes", response_model=TripNoteRead, status_code=201)
def create_note(trip_id: int, body: TripNoteCreate, db: Session = Depends(get_db)):
    get_trip_or_404(db, trip_id)
    count = db.exec(
        select(func.count(TripNote.id)).where(
            TripNote.trip_id == trip_id, TripNote.deleted_at.is_(None)
        )
    ).one()
    if count >= MAX_TRIP_NOTES:
        raise _limit_error("notes", MAX_TRIP_NOTES)
    check_person(db, body.author_id, "author_id")

    note = TripNote(trip_id=trip_id, **body.model_dump())
    db.add(note)
    db.commit()
    db.refresh(note)
    return note_read(note, [])


@router.patch("/api/notes/{note_id}", response_model=TripNoteRead)
def update_note(note_id: int, body: TripNoteUpdate, db: Session = Depends(get_db)):
    note = _get_note_or_404(db, note_id)
    patch = body.model_dump(exclude_unset=True)
    if patch.get("author_id") != note.author_id:
        check_person(db, patch.get("author_id"), "author_id")
    for field, value in patch.items():
        setattr(note, field, value)
    note.updated_at = dt.datetime.utcnow()
    db.add(note)
    db.commit()
    db.refresh(note)
    return note_read(note, live_replies(db, note.id))


@router.delete("/api/notes/{note_id}", status_code=204)
def delete_note(note_id: int, db: Session = Depends(get_db)):
    note = _find_note(db, note_id)
    if note.deleted_at is not None:
        return
    note.deleted_at = dt.datetime.utcnow()
    db.add(note)
    purge_expired(db)
    db.commit()


@router.post("/api/notes/{note_id}/restore", response_model=TripNoteRead)
def restore_note(note_id: int, db: Session = Depends(get_db)):
    note = _find_note(db, note_id)
    get_trip_or_404(db, note.trip_id)
    if note.deleted_at is not None:
        note.deleted_at = None
        db.add(note)
        db.commit()
        db.refresh(note)
    return note_read(note, live_replies(db, note.id))


@router.post("/api/notes/{note_id}/replies", response_model=NoteReplyRead, status_code=201)
def create_reply(note_id: int, body: NoteReplyCreate, db: Session = Depends(get_db)):
    note = _get_note_or_404(db, note_id)
    if len(live_replies(db, note.id)) >= MAX_NOTE_REPLIES:
        raise _limit_error("replies", MAX_NOTE_REPLIES)
    check_person(db, body.author_id, "author_id")

    reply = TripNoteReply(note_id=note.id, **body.model_dump())
    db.add(reply)
    db.commit()
    db.refresh(reply)
    return reply


@router.delete("/api/note-replies/{reply_id}", status_code=204)
def delete_reply(reply_id: int, db: Session = Depends(get_db)):
    reply = _find_reply(db, reply_id)
    if reply.deleted_at is not None:
        return
    reply.deleted_at = dt.datetime.utcnow()
    db.add(reply)
    purge_expired(db)
    db.commit()


@router.post("/api/note-replies/{reply_id}/restore", response_model=NoteReplyRead)
def restore_reply(reply_id: int, db: Session = Depends(get_db)):
    reply = _find_reply(db, reply_id)
    _get_note_or_404(db, reply.note_id)
    if reply.deleted_at is not None:
        reply.deleted_at = None
        db.add(reply)
        db.commit()
        db.refresh(reply)
    return reply
