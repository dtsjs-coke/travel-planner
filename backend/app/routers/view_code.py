"""공유용 코드 관리. 소유자만 부른다. 코드가 밖으로 나가는 유일한 곳이다."""

from fastapi import APIRouter, Depends, HTTPException
from sqlmodel import Session, delete, update

from app.db import get_db
from app.deps import get_trip_or_404, require_session
from app.models import TripViewCode
from app.schemas import ViewCodeOptions, ViewCodeRead
from app.services.view_codes import ensure_view_code, read_view_code, rotate_view_code

router = APIRouter(
    prefix="/api/trips/{trip_id}/view-code",
    tags=["view-code"],
    dependencies=[Depends(require_session)],
)


@router.get("", response_model=ViewCodeRead)
def get_view_code(trip_id: int, db: Session = Depends(get_db)):
    get_trip_or_404(db, trip_id)
    return read_view_code(db, trip_id)


@router.put("", response_model=ViewCodeRead)
def create_view_code(trip_id: int, options: ViewCodeOptions | None = None, db: Session = Depends(get_db)):
    get_trip_or_404(db, trip_id)
    return ensure_view_code(db, trip_id, **(options or ViewCodeOptions()).model_dump())


@router.patch("", response_model=ViewCodeRead)
def change_view_code_options(trip_id: int, options: ViewCodeOptions, db: Session = Depends(get_db)):
    """보내 둔 링크는 그대로 두고 보이는 것만 바꾼다. 동행에게는 다음에 불러올 때부터 달라진다."""
    get_trip_or_404(db, trip_id)
    patch = options.model_dump(exclude_unset=True)
    if not patch:
        raise HTTPException(status_code=422, detail="Select a sharing option")
    changed = db.exec(
        update(TripViewCode).where(TripViewCode.trip_id == trip_id).values(**patch)
    ).rowcount
    if not changed:
        raise HTTPException(status_code=404, detail="View code not found")
    db.commit()
    return read_view_code(db, trip_id)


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
