"""지출의 금액 변환과 조회(v2 명세 8.1~8.3)."""

import datetime as dt
from decimal import ROUND_DOWN, ROUND_HALF_UP, Decimal

from sqlmodel import Session, select

from app.errors import ApiError
from app.models import Currency, Expense, ExpenseLeg, ExpenseShare, ItineraryItem, Trip
from app.schemas import ExpenseLegRef, ExpenseRead, ExpenseShareRead
from app.services.currencies import default_decimals, normalize_code
from app.services.expense_summary import ExpenseRow, build_summary, split_even, to_amount
from app.services.people import participant_ids

MAX_MINOR = 10**15  # BIGINT 범위 보호
KST_OFFSET = dt.timedelta(hours=9)


def today_kst() -> dt.date:
    return (dt.datetime.utcnow() + KST_OFFSET).date()


def amount_too_large() -> ApiError:
    return ApiError(422, "amount_too_large", "amount is too large")


def to_minor(amount: Decimal, decimals: int) -> int:
    """API의 금액(원, 달러)을 최소 단위 정수로. 통화 자릿수보다 긴 소수는 거부한다."""
    if amount > Decimal(MAX_MINOR).scaleb(-decimals):
        raise amount_too_large()
    if amount != amount.quantize(Decimal(1).scaleb(-decimals), ROUND_DOWN):
        raise ApiError(422, "too_many_decimals", "too many decimal places for this currency")
    return int(amount.scaleb(decimals))


def convert(amount_minor: int, decimals: int, fx_rate: float, base_decimals: int) -> int:
    """쓴 금액 × 환율을 정산 통화의 최소 단위로 반올림한다."""
    value = Decimal(amount_minor).scaleb(-decimals) * Decimal(str(fx_rate))
    minor = int(value.scaleb(base_decimals).quantize(Decimal(1), ROUND_HALF_UP))
    if minor > MAX_MINOR:
        raise amount_too_large()
    return minor


def implied_rate(
    amount_minor: int, decimals: int, base_minor: int, base_decimals: int
) -> float | None:
    """실제 청구액에서 환율을 거꾸로 구한다(유효숫자 8자리). 금액이 0이면 없음."""
    if amount_minor == 0 or base_minor == 0:
        return None
    rate = Decimal(base_minor).scaleb(-base_decimals) / Decimal(amount_minor).scaleb(-decimals)
    return float(f"{float(rate):.8g}")


def _amount_as_decimal(db: Session, expense: Expense) -> Decimal:
    return Decimal(expense.amount_minor).scaleb(-db.get(Currency, expense.currency).decimals)


def apply_money(db: Session, expense: Expense, patch: dict) -> None:
    """금액, 통화, 환율, 정산 금액을 명세 8.3의 규칙으로 고친다."""
    code = patch.get("currency", expense.currency)
    currency_changed = code != expense.currency
    currency = db.get(Currency, code)
    base = db.get(Currency, expense.base_currency)

    amount_minor = expense.amount_minor
    if "amount" in patch:
        amount_minor = to_minor(patch["amount"], currency.decimals)
    elif currency_changed:
        amount_minor = to_minor(_amount_as_decimal(db, expense), currency.decimals)
    amount_changed = currency_changed or amount_minor != expense.amount_minor

    fx_rate, fx_source = expense.fx_rate, expense.fx_source
    base_minor = expense.base_amount_minor
    if code == expense.base_currency:
        fx_rate, fx_source, base_minor = 1.0, "same", amount_minor
    elif patch.get("base_amount") is not None:
        base_minor = to_minor(patch["base_amount"], base.decimals)
        fx_rate = implied_rate(amount_minor, currency.decimals, base_minor, base.decimals)
        fx_source = "charged"
    elif patch.get("fx_rate") is not None:
        fx_rate = patch["fx_rate"]
        fx_source = patch.get("fx_source") or "manual"
        base_minor = convert(amount_minor, currency.decimals, fx_rate, base.decimals)
    elif (
        currency_changed
        or "fx_rate" in patch  # 환율을 지움
        or ("base_amount" in patch and fx_source == "charged")  # 청구액을 지움
        or (amount_changed and fx_rate is None)
    ):
        fx_rate, fx_source, base_minor = None, "none", None
    elif amount_changed:
        base_minor = convert(amount_minor, currency.decimals, fx_rate, base.decimals)
        if fx_source == "charged":
            fx_source = "manual"

    expense.currency = code
    expense.amount_minor = amount_minor
    expense.fx_rate = fx_rate
    expense.fx_source = fx_source
    expense.base_amount_minor = base_minor


def _read(
    expense: Expense,
    share_ids: list[int],
    decimals: dict[str, int],
    hidden_item_ids: set[int],
    leg: ExpenseLeg | None,
) -> ExpenseRead:
    base = expense.base_amount_minor
    base_decimals = decimals[expense.base_currency]
    parts = split_even(base, share_ids, expense.id) if base is not None and share_ids else {}
    item_id = expense.itinerary_item_id
    return ExpenseRead(
        id=expense.id,
        trip_id=expense.trip_id,
        title=expense.title,
        amount=to_amount(expense.amount_minor, decimals[expense.currency]),
        currency=expense.currency,
        base_amount=None if base is None else to_amount(base, base_decimals),
        base_currency=expense.base_currency,
        fx_rate=expense.fx_rate,
        fx_source=expense.fx_source,
        spent_on=expense.spent_on,
        payer_id=expense.payer_id,
        shares=[
            ExpenseShareRead(
                person_id=p,
                amount=None if base is None else to_amount(parts[p], base_decimals),
            )
            for p in sorted(share_ids)
        ],
        payment_method_id=expense.payment_method_id,
        category_id=expense.category_id,
        memo=expense.memo,
        # 지운 일정과의 연결은 보이지 않게 한다. 일정을 복원하면 다시 나온다.
        itinerary_item_id=None if item_id in hidden_item_ids else item_id,
        leg=ExpenseLegRef.model_validate(leg) if leg else None,
        created_at=expense.created_at,
        updated_at=expense.updated_at,
    )


def share_ids_of(db: Session, expense_id: int) -> list[int]:
    return list(
        db.exec(
            select(ExpenseShare.person_id)
            .where(ExpenseShare.expense_id == expense_id)
            .order_by(ExpenseShare.person_id)
        ).all()
    )


def _decimals(db: Session) -> dict[str, int]:
    return dict(db.exec(select(Currency.code, Currency.decimals)).all())


def read_expense(db: Session, expense: Expense) -> ExpenseRead:
    hidden: set[int] = set()
    if expense.itinerary_item_id is not None:
        item = db.get(ItineraryItem, expense.itinerary_item_id)
        if item is None or item.deleted_at is not None:
            hidden.add(expense.itinerary_item_id)
    return _read(expense, share_ids_of(db, expense.id), _decimals(db), hidden, db.get(ExpenseLeg, expense.id))


def load_trip_expenses(
    db: Session,
    trip: Trip,
    *,
    members: list[int] | None = None,
    decimals: dict[str, int] | None = None,
) -> tuple[list[ExpenseRead], dict]:
    """여행의 지출 목록과 요약. 지출 수와 상관없이 쿼리 수가 같다(묶음 조회에서도 쓴다).

    `members`(참여자 id)와 `decimals`(통화 자릿수)를 이미 읽었으면 넘겨 쿼리를 아낀다.
    """
    live = (Expense.trip_id == trip.id, Expense.deleted_at.is_(None))
    # 지출당 연결이 최대 하나라 합계에 같은 금액이 두 번 들어가지 않는다.
    rows = db.exec(
        select(Expense, ExpenseLeg)
        .outerjoin(ExpenseLeg, ExpenseLeg.expense_id == Expense.id)
        .where(*live)
        .order_by(Expense.spent_on.desc(), Expense.id.desc())
    ).all()
    shares: dict[int, list[int]] = {e.id: [] for e, _ in rows}
    for expense_id, person_id in db.exec(
        select(ExpenseShare.expense_id, ExpenseShare.person_id)
        .join(Expense, Expense.id == ExpenseShare.expense_id)
        .where(*live)
    ).all():
        shares[expense_id].append(person_id)
    hidden = set(
        db.exec(
            select(ItineraryItem.id)
            .join(Expense, Expense.itinerary_item_id == ItineraryItem.id)
            .where(*live, ItineraryItem.deleted_at.is_not(None))
        ).all()
    )
    decimals = _decimals(db) if decimals is None else dict(decimals)
    base_currency = normalize_code(trip.currency)
    decimals.setdefault(base_currency, default_decimals(base_currency))

    summary = build_summary(
        [
            ExpenseRow(
                id=e.id,
                amount_minor=e.amount_minor,
                currency=e.currency,
                base_amount_minor=e.base_amount_minor,
                payer_id=e.payer_id,
                share_person_ids=tuple(shares[e.id]),
                category_id=e.category_id,
                payment_method_id=e.payment_method_id,
                spent_on=e.spent_on,
            )
            for e, _ in rows
        ],
        base_currency=base_currency,
        participant_ids=participant_ids(db, trip.id) if members is None else members,
        decimals=decimals,
    )
    return [_read(e, shares[e.id], decimals, hidden, leg) for e, leg in rows], summary
