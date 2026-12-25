"""통화 자릿수 규칙과 등록(v2 명세 7장)."""

from sqlmodel import Session

from app.errors import invalid_reference
from app.models import Currency

# 소수를 쓰지 않는 통화. 나머지는 기본 2자리.
ZERO_DECIMAL_CODES = frozenset(
    "BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX VND VUV XAF XOF XPF".split()
)


def default_decimals(code: str) -> int:
    return 0 if code in ZERO_DECIMAL_CODES else 2


def normalize_code(code: str | None, fallback: str = "KRW") -> str:
    """여행에 저장된 통화 문자열을 코드로. 비었으면 `fallback`(마이그레이션과 같은 규칙)."""
    return (code or "").strip().upper() or fallback


def ensure_currency(db: Session, code: str) -> Currency:
    """여행에 적힌 통화가 목록에 없으면 FK 실패 대신 등록하고 진행한다. 커밋은 호출자가 한다."""
    currency = db.get(Currency, code)
    if currency is None:
        currency = Currency(code=code, name=code, decimals=default_decimals(code), is_builtin=False)
        db.add(currency)
        db.flush()
    return currency


def check_currency(db: Session, code: str | None, field: str) -> None:
    """여행에 새로 적는 통화: 목록에 있고 보관되지 않아야 한다."""
    if code is None:
        return
    currency = db.get(Currency, code)
    if currency is None or currency.archived_at is not None:
        raise invalid_reference(field)
