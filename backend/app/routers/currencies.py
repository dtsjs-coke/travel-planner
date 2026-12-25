"""통화 목록(v2 명세 7장). 자릿수는 만든 뒤 바꿀 수 없다."""

import datetime as dt

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, or_
from sqlmodel import Session, select

from app.db import get_db
from app.deps import require_session
from app.errors import ApiError
from app.models import Currency, Expense, Trip
from app.schemas import CurrencyCreate, CurrencyRead, CurrencyUpdate, DeleteResult
from app.services.currencies import default_decimals

router = APIRouter(
    prefix="/api/currencies", tags=["currencies"], dependencies=[Depends(require_session)]
)


def currency_read(currency: Currency) -> CurrencyRead:
    return CurrencyRead(
        code=currency.code,
        name=currency.name,
        symbol=currency.symbol,
        decimals=currency.decimals,
        is_builtin=currency.is_builtin,
        is_archived=currency.archived_at is not None,
    )


def _get_or_404(db: Session, code: str) -> Currency:
    currency = db.get(Currency, code.strip().upper())
    if not currency:
        raise HTTPException(status_code=404, detail="Currency not found")
    return currency


def _is_used(db: Session, code: str) -> bool:
    expense = db.exec(
        select(Expense.id)
        .where(or_(Expense.currency == code, Expense.base_currency == code))
        .limit(1)
    ).first()
    if expense is not None:
        return True
    trip = db.exec(
        select(Trip.id)
        .where(
            or_(
                func.upper(func.trim(Trip.currency)) == code,
                func.upper(func.trim(Trip.local_currency)) == code,
            )
        )
        .limit(1)
    ).first()
    return trip is not None


@router.get("", response_model=list[CurrencyRead])
def list_currencies(db: Session = Depends(get_db)):
    query = select(Currency).order_by(Currency.is_builtin.desc(), Currency.code)
    return [currency_read(c) for c in db.exec(query).all()]


@router.post("", response_model=CurrencyRead, status_code=201)
def create_currency(body: CurrencyCreate, db: Session = Depends(get_db)):
    currency = db.get(Currency, body.code)
    if currency is not None:
        if currency.archived_at is None:
            raise ApiError(422, "duplicate_name", "that currency already exists")
        # 되살릴 때 자릿수는 원래 값을 유지한다(저장된 금액의 단위가 바뀌면 안 된다).
        currency.archived_at = None
        currency.name = body.name
        if "symbol" in body.model_fields_set:
            currency.symbol = body.symbol
    else:
        currency = Currency(
            code=body.code,
            name=body.name,
            symbol=body.symbol,
            decimals=default_decimals(body.code) if body.decimals is None else body.decimals,
            is_builtin=False,
        )
    db.add(currency)
    db.commit()
    db.refresh(currency)
    return currency_read(currency)


@router.patch("/{code}", response_model=CurrencyRead)
def update_currency(code: str, body: CurrencyUpdate, db: Session = Depends(get_db)):
    currency = _get_or_404(db, code)
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(currency, field, value)
    db.add(currency)
    db.commit()
    db.refresh(currency)
    return currency_read(currency)


@router.delete("/{code}", response_model=DeleteResult)
def delete_currency(code: str, db: Session = Depends(get_db)):
    currency = _get_or_404(db, code)
    if currency.is_builtin:
        raise ApiError(409, "builtin_locked", "built-in currency cannot be removed")
    if _is_used(db, currency.code):
        currency.archived_at = currency.archived_at or dt.datetime.utcnow()
        db.add(currency)
        db.commit()
        return DeleteResult(result="archived")
    db.delete(currency)
    db.commit()
    return DeleteResult(result="deleted")
