"""보기용 접속코드 관리(ADR-0019). 편집자만 부른다. 코드가 밖으로 나가는 유일한 곳이다."""

from fastapi import APIRouter, Depends
from sqlmodel import Session, delete

from app.db import get_db
from app.deps import get_trip_or_404, require_session
from app.models import TripViewCode
from app.schemas import ViewCodeRead
from app.services.view_codes import ensure_view_code, rotate_view_code

router = APIRouter(
    prefix="/api/trips/{trip_id}/view-code",
    tags=["view-code"],
    dependencies=[Depends(require_session)],
)


@router.get("", response_model=ViewCodeRead)
def get_view_code(trip_id: int, db: Session = Depends(get_db)):
    get_trip_or_404(db, trip_id)
    row = db.get(TripViewCode, trip_id)
    if row is None:
        return ViewCodeRead(code=None, created_at=None)
    return ViewCodeRead(code=row.code, created_at=row.created_at)


@router.put("", response_model=ViewCodeRead)
def create_view_code(trip_id: int, db: Session = Depends(get_db)):
    get_trip_or_404(db, trip_id)
    return ensure_view_code(db, trip_id)


@router.post("/rotate", response_model=ViewCodeRead)
def change_view_code(trip_id: int, db: Session = Depends(get_db)):
    """옛 코드와, 옛 코드로 들어온 기기가 바로 막힌다."""
    get_trip_or_404(db, trip_id)
    return rotate_view_code(db, trip_id)


@router.delete("", status_code=204)
def delete_view_code(trip_id: int, db: Session = Depends(get_db)):
    get_trip_or_404(db, trip_id)
    db.exec(delete(TripViewCode).where(TripViewCode.trip_id == trip_id))
    db.commit()
