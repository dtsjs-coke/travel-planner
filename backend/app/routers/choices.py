"""고르는 목록: 결제 수단, 지출 카테고리, 장소 카테고리(v2 명세 7장)."""

import datetime as dt

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, update
from sqlmodel import Session, select

from app.db import get_db
from app.deps import require_session
from app.errors import ApiError, invalid_reference
from app.models import Choice, Expense, SavedPlace
from app.schemas import (
    ChoiceCreate,
    ChoiceDeleteResult,
    ChoiceKind,
    ChoiceRead,
    ChoiceUpdate,
)

router = APIRouter(prefix="/api/choices", tags=["choices"], dependencies=[Depends(require_session)])

MAX_ACTIVE_CHOICES_PER_KIND = 50

# kind → 그 항목을 가리키는 (모델, 컬럼)
_REFERENCES = {
    "payment_method": (Expense, "payment_method_id"),
    "expense_category": (Expense, "category_id"),
    "place_category": (SavedPlace, "category_id"),
}


def choice_read(choice: Choice) -> ChoiceRead:
    return ChoiceRead(
        id=choice.id,
        kind=choice.kind,
        key=choice.key,
        name=choice.name,
        color=choice.color,
        icon=choice.icon,
        sort_order=choice.sort_order,
        is_archived=choice.archived_at is not None,
    )


def _get_or_404(db: Session, choice_id: int) -> Choice:
    choice = db.get(Choice, choice_id)
    if not choice:
        raise HTTPException(status_code=404, detail="Choice not found")
    return choice


def _is_locked(choice: Choice) -> bool:
    if choice.kind == "place_category":
        return choice.key is not None
    return choice.kind == "expense_category" and choice.key == "other"


def _locked_error() -> ApiError:
    return ApiError(409, "builtin_locked", "built-in item cannot be removed")


def _usage_count(db: Session, choice: Choice) -> int:
    """지운 항목을 포함해 이 항목을 쓰는 행 수."""
    model, column = _REFERENCES[choice.kind]
    return db.exec(select(func.count()).select_from(model).where(getattr(model, column) == choice.id)).one()


def _in_use_error(count: int) -> ApiError:
    return ApiError(409, "category_in_use", f"category is used by {count} places", count=count)


def _same_name(db: Session, kind: str, name: str, *, exclude_id: int | None = None) -> list[Choice]:
    folded = name.casefold()
    rows = db.exec(select(Choice).where(Choice.kind == kind).order_by(Choice.id)).all()
    return [c for c in rows if c.id != exclude_id and c.name.casefold() == folded]


def _check_room(db: Session, kind: str) -> None:
    active = db.exec(
        select(func.count(Choice.id)).where(Choice.kind == kind, Choice.archived_at.is_(None))
    ).one()
    if active >= MAX_ACTIVE_CHOICES_PER_KIND:
        raise ApiError(
            422,
            "limit_reached",
            f"at most {MAX_ACTIVE_CHOICES_PER_KIND} items per kind",
            limit=MAX_ACTIVE_CHOICES_PER_KIND,
        )


def _duplicate_name() -> ApiError:
    return ApiError(422, "duplicate_name", "an item with that name already exists")


@router.get("", response_model=list[ChoiceRead])
def list_choices(kind: ChoiceKind | None = None, db: Session = Depends(get_db)):
    query = select(Choice).order_by(Choice.sort_order, Choice.id)
    if kind is not None:
        query = query.where(Choice.kind == kind)
    return [choice_read(c) for c in db.exec(query).all()]


@router.post("", response_model=ChoiceRead, status_code=201)
def create_choice(body: ChoiceCreate, db: Session = Depends(get_db)):
    matches = _same_name(db, body.kind, body.name)
    if any(c.archived_at is None for c in matches):
        raise _duplicate_name()
    _check_room(db, body.kind)

    if matches:  # 보관된 같은 이름이 있으면 되살린다(과거 지출의 연결을 그대로 쓴다).
        choice = matches[0]
        choice.archived_at = None
        choice.name = body.name
        for field in body.model_fields_set & {"color", "icon"}:
            setattr(choice, field, getattr(body, field))
    else:
        top = db.exec(select(func.max(Choice.sort_order)).where(Choice.kind == body.kind)).one()
        choice = Choice(**body.model_dump(), sort_order=0 if top is None else top + 1)
    db.add(choice)
    db.commit()
    db.refresh(choice)
    return choice_read(choice)


@router.patch("/{choice_id}", response_model=ChoiceRead)
def update_choice(choice_id: int, body: ChoiceUpdate, db: Session = Depends(get_db)):
    choice = _get_or_404(db, choice_id)
    patch = body.model_dump(exclude_unset=True)
    archive = patch.pop("is_archived", None)

    # 보관도 "지우기"와 같은 잠금을 따른다(우회 방지).
    if archive and choice.archived_at is None:
        if _is_locked(choice):
            raise _locked_error()
        if choice.kind == "place_category" and (count := _usage_count(db, choice)):
            raise _in_use_error(count)

    name = patch.get("name", choice.name)
    revives = archive is False and choice.archived_at is not None
    will_be_active = not archive if archive is not None else choice.archived_at is None
    if will_be_active and (name != choice.name or revives):
        others = _same_name(db, choice.kind, name, exclude_id=choice.id)
        if any(c.archived_at is None for c in others):
            raise _duplicate_name()
    if revives:
        _check_room(db, choice.kind)

    for field, value in patch.items():
        setattr(choice, field, value)
    if archive is True:
        choice.archived_at = choice.archived_at or dt.datetime.utcnow()
    elif archive is False:
        choice.archived_at = None
    db.add(choice)
    db.commit()
    db.refresh(choice)
    return choice_read(choice)


@router.delete("/{choice_id}", response_model=ChoiceDeleteResult)
def delete_choice(choice_id: int, move_to: int | None = None, db: Session = Depends(get_db)):
    choice = _get_or_404(db, choice_id)
    if _is_locked(choice):
        raise _locked_error()

    moved = 0
    if move_to is not None:
        target = db.get(Choice, move_to)
        if (
            not target
            or target.id == choice.id
            or target.kind != choice.kind
            or target.archived_at is not None
        ):
            raise invalid_reference("move_to")
        model, column = _REFERENCES[choice.kind]
        moved = db.exec(
            update(model).where(getattr(model, column) == choice.id).values({column: target.id})
        ).rowcount
    elif count := _usage_count(db, choice):
        if choice.kind == "place_category":
            raise _in_use_error(count)
        choice.archived_at = choice.archived_at or dt.datetime.utcnow()
        db.add(choice)
        db.commit()
        return ChoiceDeleteResult(result="archived", moved=0)

    db.delete(choice)
    db.commit()
    return ChoiceDeleteResult(result="deleted", moved=moved)
