"""지출 API(v2 명세 5장, 8.1~8.3)."""

import datetime as dt

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, delete, select

from app.db import get_db
from app.deps import get_trip_or_404
from app.trip_access import check_shared_choice, require_trip_write
from app.errors import ApiError, invalid_reference
from app.models import Choice, Currency, Day, Expense, ExpenseLeg, ExpenseShare, ItineraryItem, Trip
from app.schemas import ExpenseCreate, ExpenseLegRef, ExpenseLink, ExpenseListRead, ExpenseRead, ExpenseUpdate
from app.services.currencies import ensure_currency, normalize_code
from app.services.expenses import (
    apply_money,
    convert,
    implied_rate,
    load_trip_expenses,
    read_expense,
    share_ids_of,
    to_minor,
    today_kst,
)
from app.services.people import participant_ids
from app.services.trash import purge_expired

router = APIRouter(tags=["expenses"], dependencies=[Depends(require_trip_write("expenses"))])

MAX_TRIP_EXPENSES = 1000


def _get_expense_for_update(db: Session, expense_id: int) -> Expense:
    """행을 잠그고 읽는다(Postgres). 두 사람이 금액과 환율을 동시에 고쳐도
    정산 금액이 옛 값으로 계산되지 않게 한다."""
    expense = db.get(Expense, expense_id, with_for_update=True)
    if not expense or expense.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Expense not found")
    get_trip_or_404(db, expense.trip_id)
    return expense


def _trip_currencies(db: Session, trip: Trip) -> tuple[str, str]:
    """(정산 통화, 새 지출의 기본 통화). 목록에 없으면 등록한다."""
    base = normalize_code(trip.currency)
    local = normalize_code(trip.local_currency, base)
    ensure_currency(db, base)
    ensure_currency(db, local)
    return base, local


def _check_currency(db: Session, code: str, *, allowed: tuple[str, ...]) -> Currency:
    """`allowed`(여행의 통화, 이미 저장된 값)는 보관됐어도 통과한다."""
    currency = db.get(Currency, code)
    if currency is None or (currency.archived_at is not None and code not in allowed):
        raise invalid_reference("currency")
    if db.info.get("shared_trip") and not currency.is_builtin and code not in allowed:
        used = db.exec(select(Expense.id).where(Expense.trip_id == db.info["shared_trip"], Expense.currency == code, Expense.deleted_at.is_(None))).first()
        if used is None:
            raise invalid_reference("currency")
    return currency


def _check_choice(db: Session, choice_id: int | None, kind: str, field: str) -> None:
    if choice_id is None:
        return
    choice = db.get(Choice, choice_id)
    if not choice or choice.kind != kind or choice.archived_at is not None:
        raise invalid_reference(field)
    check_shared_choice(db, choice, field)


def _check_item(db: Session, item_id: int, trip_id: int) -> Day:
    item = db.get(ItineraryItem, item_id)
    day = db.get(Day, item.day_id) if item and item.deleted_at is None and not item.archive_group else None
    if day is None or day.trip_id != trip_id:
        raise invalid_reference("itinerary_item_id")
    return day


def _check_leg(db: Session, leg: ExpenseLegRef, trip_id: int) -> Day:
    """등록 시점에 같은 여행, 같은 날의 연속한 두 장소인지 순서까지 확인한다."""
    day = _check_item(db, leg.from_item_id, trip_id)
    ids = db.exec(
        select(ItineraryItem.id)
        .where(ItineraryItem.day_id == day.id, ItineraryItem.deleted_at.is_(None), ItineraryItem.archive_group.is_(None))
        .order_by(ItineraryItem.position, ItineraryItem.id)
    ).all()
    if (leg.from_item_id, leg.to_item_id) not in zip(ids, ids[1:]):
        raise invalid_reference("leg")
    return day


def _check_people(
    db: Session,
    trip_id: int,
    *,
    payer_id: int | None,
    share_ids: list[int],
    existing: set[int],
) -> None:
    """낸 사람과 나눌 사람은 여행 참여자이거나 이미 이 지출에 있던 사람이어야 한다."""
    allowed = set(participant_ids(db, trip_id)) | existing
    if payer_id is not None and payer_id not in allowed:
        raise invalid_reference("payer_id")
    if not share_ids or not set(share_ids) <= allowed:
        raise invalid_reference("share_person_ids")


def _by_client_id(db: Session, client_id: str, trip_id: int) -> Expense | None:
    expense = db.exec(select(Expense).where(Expense.client_id == client_id)).first()
    if expense is not None and expense.trip_id != trip_id:
        raise invalid_reference("client_id")
    return expense


@router.get("/api/trips/{trip_id}/expenses", response_model=ExpenseListRead)
def list_expenses(trip_id: int, db: Session = Depends(get_db)):
    trip = get_trip_or_404(db, trip_id)
    expenses, summary = load_trip_expenses(db, trip)
    return ExpenseListRead(expenses=expenses, summary=summary)


@router.post("/api/trips/{trip_id}/expenses", response_model=ExpenseRead, status_code=201)
def create_expense(
    trip_id: int, body: ExpenseCreate, response: Response, db: Session = Depends(get_db)
):
    trip = get_trip_or_404(db, trip_id)
    # 같은 요청의 재시도는 그 사이에 바뀐 것과 상관없이 처음 만든 것을 돌려준다.
    if body.client_id and (existing := _by_client_id(db, body.client_id, trip_id)):
        response.status_code = 200
        return read_expense(db, existing)

    count = db.exec(
        select(func.count(Expense.id)).where(
            Expense.trip_id == trip_id, Expense.deleted_at.is_(None)
        )
    ).one()
    if count >= MAX_TRIP_EXPENSES:
        raise ApiError(
            422,
            "limit_reached",
            f"trip cannot hold more than {MAX_TRIP_EXPENSES} expenses",
            limit=MAX_TRIP_EXPENSES,
        )

    base_code, default_code = _trip_currencies(db, trip)
    code = body.currency or default_code
    currency = _check_currency(db, code, allowed=(base_code, default_code))
    base = db.get(Currency, base_code)

    day = None
    if body.leg is not None:
        if body.itinerary_item_id is not None:
            raise invalid_reference("itinerary_item_id")
        day = _check_leg(db, body.leg, trip_id)
    elif body.itinerary_item_id is not None:
        day = _check_item(db, body.itinerary_item_id, trip_id)
    spent_on = body.spent_on or (day.date if day else today_kst())

    share_ids = (
        participant_ids(db, trip_id)
        if body.share_person_ids is None
        else sorted(set(body.share_person_ids))
    )
    _check_people(db, trip_id, payer_id=body.payer_id, share_ids=share_ids, existing=set())
    _check_choice(db, body.payment_method_id, "payment_method", "payment_method_id")
    _check_choice(db, body.category_id, "expense_category", "category_id")

    amount_minor = to_minor(body.amount, currency.decimals)
    if code == base_code:
        fx_rate, fx_source, base_minor = 1.0, "same", amount_minor
    elif body.base_amount is not None:
        base_minor = to_minor(body.base_amount, base.decimals)
        fx_rate = implied_rate(amount_minor, currency.decimals, base_minor, base.decimals)
        fx_source = "charged"
    elif body.fx_rate is not None:
        fx_rate, fx_source = body.fx_rate, body.fx_source or "auto"
        base_minor = convert(amount_minor, currency.decimals, fx_rate, base.decimals)
    else:
        fx_rate, fx_source, base_minor = None, "none", None

    expense = Expense(
        trip_id=trip_id,
        title=body.title,
        amount_minor=amount_minor,
        currency=code,
        base_currency=base_code,
        fx_rate=fx_rate,
        fx_source=fx_source,
        base_amount_minor=base_minor,
        spent_on=spent_on,
        payer_id=body.payer_id,
        payment_method_id=body.payment_method_id,
        category_id=body.category_id,
        memo=body.memo,
        itinerary_item_id=body.itinerary_item_id,
        client_id=body.client_id,
    )
    db.add(expense)
    try:
        db.flush()
        if body.leg is not None:
            db.add(ExpenseLeg(expense_id=expense.id, **body.leg.model_dump()))
        for person_id in share_ids:
            db.add(ExpenseShare(expense_id=expense.id, person_id=person_id))
        db.commit()
    except IntegrityError:
        # 같은 client_id의 요청이 동시에 들어와 상대가 먼저 저장한 경우.
        db.rollback()
        existing = _by_client_id(db, body.client_id, trip_id) if body.client_id else None
        if existing is None:
            raise
        response.status_code = 200
        return read_expense(db, existing)
    db.refresh(expense)
    return read_expense(db, expense)


@router.patch("/api/expenses/{expense_id}", response_model=ExpenseRead)
def update_expense(expense_id: int, body: ExpenseUpdate, db: Session = Depends(get_db)):
    expense = _get_expense_for_update(db, expense_id)
    patch = body.model_dump(exclude_unset=True)
    trip = db.get(Trip, expense.trip_id)

    # 다른 행을 가리키는 값은 바뀔 때만 확인한다(이미 저장된 값은 보관됐어도 통과).
    if patch.get("currency", expense.currency) != expense.currency:
        _check_currency(db, patch["currency"], allowed=_trip_currencies(db, trip))
    for field, kind in (("payment_method_id", "payment_method"), ("category_id", "expense_category")):
        if field in patch and patch[field] != getattr(expense, field):
            _check_choice(db, patch[field], kind, field)
    item_id = patch.get("itinerary_item_id")
    if item_id is not None and item_id != expense.itinerary_item_id:
        if db.get(ExpenseLeg, expense.id) is not None:
            raise invalid_reference("itinerary_item_id")
        _check_item(db, item_id, expense.trip_id)

    old_shares = share_ids_of(db, expense.id)
    new_shares = sorted(set(patch.get("share_person_ids", old_shares)))
    if "payer_id" in patch or "share_person_ids" in patch:
        existing = set(old_shares) | ({expense.payer_id} if expense.payer_id else set())
        _check_people(
            db,
            expense.trip_id,
            payer_id=patch.get("payer_id", expense.payer_id),
            share_ids=new_shares,
            existing=existing,
        )

    apply_money(db, expense, patch)
    for field in (
        "title",
        "spent_on",
        "payer_id",
        "payment_method_id",
        "category_id",
        "memo",
        "itinerary_item_id",
    ):
        if field in patch:
            setattr(expense, field, patch[field])
    expense.updated_at = dt.datetime.utcnow()
    db.add(expense)
    if new_shares != old_shares:
        db.exec(delete(ExpenseShare).where(ExpenseShare.expense_id == expense.id))
        for person_id in new_shares:
            db.add(ExpenseShare(expense_id=expense.id, person_id=person_id))
    db.commit()
    db.refresh(expense)
    return read_expense(db, expense)


@router.post("/api/expenses/{expense_id}/link", response_model=ExpenseRead)
def link_expense(expense_id: int, body: ExpenseLink, db: Session = Depends(get_db)):
    """기존 지출을 연결한다. 선택한 중복 한 건만 같은 트랜잭션에서 휴지통으로 옮긴다."""
    trip_id = db.exec(select(Expense.trip_id).where(Expense.id == expense_id)).first()
    if trip_id is None:
        raise HTTPException(status_code=404, detail="Expense not found")
    get_trip_or_404(db, trip_id)
    target = body.target
    if target is not None:
        # 한 일정에 동시에 두 사람이 연결해도 먼저 처리된 내역을 확인하게 한다.
        destination = target if isinstance(target, int) else target.to_item_id
        db.get(ItineraryItem, destination, with_for_update=True)
        if isinstance(target, int):
            _check_item(db, target, trip_id)
            belongs = Expense.itinerary_item_id == target
        else:
            _check_leg(db, target, trip_id)
            belongs = Expense.id.in_(select(ExpenseLeg.expense_id).where(
                ExpenseLeg.from_item_id == target.from_item_id, ExpenseLeg.to_item_id == target.to_item_id,
            ))
    else:
        belongs = False

    rows = db.exec(
        select(Expense).where(
            Expense.trip_id == trip_id, Expense.deleted_at.is_(None),
            (Expense.id == expense_id) | belongs,
        ).order_by(Expense.id).with_for_update()
    ).all()
    checked = {e.id: e.updated_at.isoformat(timespec="milliseconds") + "Z" for e in rows}
    if expense_id not in checked or checked != body.seen:
        raise ApiError(409, "expense_link_changed", "Review the latest expenses")
    entries = {e.id: e for e in rows}
    incoming = entries.pop(expense_id)
    leg = db.get(ExpenseLeg, expense_id)
    already_linked = (
        isinstance(target, int) and incoming.itinerary_item_id == target
        or isinstance(target, ExpenseLegRef) and leg is not None and target == ExpenseLegRef.model_validate(leg)
    )
    if already_linked and body.keep == "both":
        raise invalid_reference("target")
    existing = entries.get(body.duplicate_id)
    if (body.keep != "both" and existing is None) or (body.keep == "both" and body.duplicate_id is not None):
        raise invalid_reference("duplicate_id")

    now = dt.datetime.utcnow()
    if body.keep == "existing":
        # 일정에 붙은 지출을 남기면 다른 쪽은 연결을 바꾸지 않고 지운다.
        incoming.deleted_at = incoming.updated_at = now
        db.add(incoming)
        survivor = existing
    else:
        if body.keep == "incoming":
            existing.deleted_at = existing.updated_at = now
            db.add(existing)
        incoming.itinerary_item_id = target if isinstance(target, int) else None
        if isinstance(target, ExpenseLegRef):
            link = leg or ExpenseLeg(expense_id=incoming.id, **target.model_dump())
            link.from_item_id, link.to_item_id = target.from_item_id, target.to_item_id
            db.add(link)
        elif leg:
            db.delete(leg)
        incoming.updated_at = now
        db.add(incoming)
        survivor = incoming
    db.commit()
    db.refresh(survivor)
    return read_expense(db, survivor)


@router.delete("/api/expenses/{expense_id}", status_code=204)
def delete_expense(expense_id: int, db: Session = Depends(get_db)):
    expense = db.get(Expense, expense_id)
    if not expense:
        raise HTTPException(status_code=404, detail="Expense not found")
    if expense.deleted_at is not None:
        return
    expense.deleted_at = dt.datetime.utcnow()
    db.add(expense)
    purge_expired(db)
    db.commit()


@router.post("/api/expenses/{expense_id}/restore", response_model=ExpenseRead)
def restore_expense(expense_id: int, db: Session = Depends(get_db)):
    expense = db.get(Expense, expense_id)
    if not expense:
        raise HTTPException(status_code=404, detail="Expense not found")
    get_trip_or_404(db, expense.trip_id)
    if expense.deleted_at is not None:
        expense.deleted_at = None
        db.add(expense)
        db.commit()
        db.refresh(expense)
    return read_expense(db, expense)
