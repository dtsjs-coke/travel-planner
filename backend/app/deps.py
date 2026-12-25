from fastapi import Depends, HTTPException
from sqlmodel import Session

from app.auth import Access, get_access
from app.db import get_db
from app.errors import ApiError
from app.models import Trip


def require_session(access: Access = Depends(get_access)) -> None:
    """편집자만 통과한다. 모든 API의 기본값이다.

    동행에게 여는 조회는 `viewer_router`에 따로 두고 `get_viewable_trip`으로 여행을 확인한다(ADR-0019).
    """
    if not access.can_edit:
        raise ApiError(403, "view_only", "view-only access")


def get_trip_or_404(db: Session, trip_id: int) -> Trip:
    """지워지지 않은 여행. 없거나 지웠으면 404."""
    trip = db.get(Trip, trip_id)
    if not trip or trip.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Trip not found")
    return trip


def get_viewable_trip(
    trip_id: int, access: Access = Depends(get_access), db: Session = Depends(get_db)
) -> Trip:
    """들어와 있는 사람이 볼 수 있는 여행. 볼 수 없으면 없는 여행과 똑같이 404."""
    if not access.can_view(trip_id):
        raise HTTPException(status_code=404, detail="Trip not found")
    return get_trip_or_404(db, trip_id)
