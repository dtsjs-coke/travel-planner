"""옛 화면이 일정의 금액 칸으로 보낸 값을 지출에 옮겨 적는다(v2 명세 8.6, ADR-0016 결정 9).

원본은 지출이다. 반대 방향(새 화면에서 고친 지출을 옛 칸에 쓰기)은 하지 않는다.
옛 칸을 지우는 정리 배포(명세 13장)에서 이 파일도 함께 지운다.
"""

import datetime as dt
from decimal import ROUND_HALF_UP, Decimal

from sqlmodel import Session, select

from app.models import Day, Expense, ExpenseShare, ItineraryItem, Person, Trip
from app.schemas import MAX_EXPENSE_AMOUNT
from app.services.currencies import ensure_currency, normalize_code
from app.services.expenses import amount_too_large, apply_money, to_minor
from app.services.people import participant_ids

LEGACY_COST_FIELDS = frozenset({"cost_amount", "cost_currency", "paid_by"})


def _rounded(amount: Decimal, decimals: int) -> Decimal:
    """옛 칸은 자릿수를 검사하지 않으므로 거부하지 않고 반올림한다(마이그레이션과 같은 규칙)."""
    return amount.quantize(Decimal(1).scaleb(-decimals), ROUND_HALF_UP)


def _payer_id(db: Session, paid_by: str | None) -> int | None:
    if paid_by is None:
        return None
    return db.exec(select(Person.id).where(Person.member_key == paid_by)).first()


def _create(db: Session, item: ItineraryItem) -> None:
    day = db.get(Day, item.day_id)
    trip = db.get(Trip, day.trip_id)
    base = ensure_currency(db, normalize_code(trip.currency))
    currency = ensure_currency(db, normalize_code(item.cost_currency, base.code))
    same = currency.code == base.code
    minor = to_minor(_rounded(Decimal(str(item.cost_amount)), currency.decimals), currency.decimals)
    expense = Expense(
        trip_id=trip.id,
        title=item.title,
        amount_minor=minor,
        currency=currency.code,
        base_currency=base.code,
        fx_rate=1.0 if same else None,
        fx_source="same" if same else "none",
        base_amount_minor=minor if same else None,
        spent_on=day.date,
        payer_id=_payer_id(db, item.paid_by),
        itinerary_item_id=item.id,
        legacy_item_id=item.id,
    )
    db.add(expense)
    db.flush()
    for person_id in participant_ids(db, trip.id):
        db.add(ExpenseShare(expense_id=expense.id, person_id=person_id))


def sync_legacy_cost(db: Session, item: ItineraryItem, changed: set[str]) -> None:
    """옛 칸에 이미 반영된 `item`을 보고 지출을 맞춘다. `changed`는 요청에 실제로 있던 필드 이름.

    커밋은 호출자가 한다. 여기서 오류가 나면 일정 변경도 함께 취소된다.
    """
    fields = LEGACY_COST_FIELDS & changed
    if not fields:
        return
    # 먼저 써서 일정 행을 잠그고 다시 읽는다. 금액과 낸 사람이 거의 동시에 따로 오면
    # 늦은 쪽이 앞의 값을 봐야 지출이 두 번 만들어지거나 낸 사람이 빠지지 않는다(Postgres).
    db.flush()
    db.refresh(item)
    # 지운 지출도 찾는다. 새로 만들면 되돌렸을 때 두 건이 된다.
    expense = db.exec(select(Expense).where(Expense.legacy_item_id == item.id)).first()

    if item.cost_amount is None:
        if "cost_amount" in fields and expense is not None and expense.deleted_at is None:
            expense.deleted_at = dt.datetime.utcnow()
            db.add(expense)
        return
    if not 0 <= item.cost_amount <= MAX_EXPENSE_AMOUNT:
        if "cost_amount" in fields:
            raise amount_too_large()
        return  # 마이그레이션이 건너뛴 옛 값. 다른 칸을 고치는 것까지 막지 않는다.
    if expense is None:
        _create(db, item)
        return
    if expense.deleted_at is not None:
        if "cost_amount" not in fields:
            return
        # 지워진 동안 바뀐 낸 사람과 통화도 되살린다. 옛 화면에 보이는 값은 옛 칸의 값이다.
        expense.deleted_at = None
        fields = LEGACY_COST_FIELDS

    if fields & {"cost_amount", "cost_currency"}:
        old = ensure_currency(db, expense.currency)
        new = old
        if "cost_currency" in fields:
            new = ensure_currency(db, normalize_code(item.cost_currency, expense.base_currency))
        amount = (
            Decimal(str(item.cost_amount))
            if "cost_amount" in fields
            else Decimal(expense.amount_minor).scaleb(-old.decimals)
        )
        apply_money(
            db, expense, {"currency": new.code, "amount": _rounded(amount, new.decimals)}
        )
    if "paid_by" in fields:
        expense.payer_id = _payer_id(db, item.paid_by)
    expense.updated_at = dt.datetime.utcnow()
    db.add(expense)
