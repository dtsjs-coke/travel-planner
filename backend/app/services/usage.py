"""구글 호출 하루 상한(v2 명세 9.2). 날짜는 한국 시간이다."""

import datetime as dt

from sqlalchemy import update
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, select

from app.errors import ApiError
from app.models import ApiUsage

KST_OFFSET = dt.timedelta(hours=9)

DAILY_CAPS = {
    "nearby": 120,  # 월 최대 3,720 (무료 한도 5,000)
    "places_text": 100,  # 월 최대 3,100 (무료 한도 5,000)
}


def today() -> dt.date:
    return (dt.datetime.utcnow() + KST_OFFSET).date()


def reset_at() -> dt.datetime:
    """상한이 풀리는 시각(다음 한국 자정)을 UTC로."""
    return dt.datetime.combine(today() + dt.timedelta(days=1), dt.time()) - KST_OFFSET


def used_today(db: Session, feature: str) -> int:
    count = db.exec(
        select(ApiUsage.count).where(ApiUsage.day == today(), ApiUsage.feature == feature)
    ).first()
    return count or 0


def reserve(db: Session, feature: str, n: int, cap: int) -> bool:
    """`n`회를 미리 센다. 넘치면 False. 여기서 커밋한다(다른 변경과 섞지 않는다).

    UPDATE 한 문장이라 여러 요청이 겹쳐도 상한을 넘지 않는다.
    """
    day = today()
    for attempt in range(3):
        changed = db.exec(
            update(ApiUsage)
            .where(ApiUsage.day == day, ApiUsage.feature == feature, ApiUsage.count + n <= cap)
            .values(count=ApiUsage.count + n)
        ).rowcount
        if changed == 1:
            db.commit()
            return True
        row = db.exec(
            select(ApiUsage.count).where(ApiUsage.day == day, ApiUsage.feature == feature)
        ).first()
        if n > cap or (row is not None and row + n > cap):
            db.rollback()
            return False
        if row is not None:
            # UPDATE와 SELECT 사이에 다른 요청이 오늘 첫 행을 만들었다. 자리가 있으니 다시 센다.
            db.rollback()
            continue
        db.add(ApiUsage(day=day, feature=feature, count=n))
        try:
            db.commit()
            return True
        except IntegrityError:
            # 동시에 오늘 행을 만든 요청이 있다. 처음부터 다시.
            db.rollback()
            if attempt == 2:
                raise
    return False


def reserve_or_raise(db: Session, feature: str, n: int = 1) -> None:
    if not reserve(db, feature, n, DAILY_CAPS[feature]):
        raise ApiError(
            429,
            "daily_limit_reached",
            "daily limit for Google Places calls reached",
            reset_at=reset_at().isoformat() + "Z",
        )
