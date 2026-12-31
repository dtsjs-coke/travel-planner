import datetime as dt

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlmodel import Session, select

from app.db import get_db
from app.deps import get_trip_or_404
from app.trip_access import require_trip_write
from app.errors import ApiError
from app.models import ChecklistItem
from app.schemas import (
    ChecklistBulkCreate,
    ChecklistBulkResult,
    ChecklistItemCreate,
    ChecklistItemRead,
    ChecklistItemUpdate,
)
from app.services.people import check_person
from app.services.trash import purge_expired

router = APIRouter(tags=["checklist"], dependencies=[Depends(require_trip_write("checklist"))])

# 한 여행이 가질 수 있는 체크리스트 항목 수 상한. Day와 달리 자동 일괄 생성 경로가
# 없어서(항상 사용자가 한 줄씩 입력) 오타 하나로 수천 행이 생기는 사고는 구조적으로
# 불가능하지만, 클라이언트 루프 버그가 무료 티어 DB를 채우는 것만 막는 가드레일로 둔다.
# v2에서 할 일까지 같은 표를 쓰게 되어 200개로 올렸다.
MAX_TRIP_CHECKLIST_ITEMS = 200


def _get_item_or_404(db: Session, item_id: int) -> ChecklistItem:
    item = db.get(ChecklistItem, item_id)
    if not item or item.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Checklist item not found")
    get_trip_or_404(db, item.trip_id)
    return item


@router.get("/api/trips/{trip_id}/checklist", response_model=list[ChecklistItemRead])
def list_checklist_items(trip_id: int, db: Session = Depends(get_db)):
    # 없는 트립이면 빈 배열이 아니라 404를 준다. 빈 배열은 "체크리스트가 비어 있다"와
    # 구분이 안 돼서, 프론트가 잘못된 tripId로 조회 중인 상황을 조용히 숨긴다.
    get_trip_or_404(db, trip_id)
    # 정렬은 생성 순서(= id 오름차순). 순서 변경 기능이 없어 별도 정렬 컬럼을 두지 않았다(ADR-0003).
    return db.exec(
        select(ChecklistItem)
        .where(ChecklistItem.trip_id == trip_id, ChecklistItem.deleted_at.is_(None))
        .order_by(ChecklistItem.id)
    ).all()


def _live_texts(db: Session, trip_id: int) -> list[str]:
    return list(
        db.exec(
            select(ChecklistItem.text).where(
                ChecklistItem.trip_id == trip_id, ChecklistItem.deleted_at.is_(None)
            )
        ).all()
    )


def _check_room(db: Session, trip_id: int, adding: int) -> None:
    count = db.exec(
        select(func.count(ChecklistItem.id)).where(
            ChecklistItem.trip_id == trip_id, ChecklistItem.deleted_at.is_(None)
        )
    ).one()
    if count + adding > MAX_TRIP_CHECKLIST_ITEMS:
        raise ApiError(
            422,
            "limit_reached",
            f"trip cannot hold more than {MAX_TRIP_CHECKLIST_ITEMS} checklist items",
            limit=MAX_TRIP_CHECKLIST_ITEMS,
        )


def _duplicate_key(text: str) -> str:
    return "".join(text.split()).casefold()


@router.post("/api/trips/{trip_id}/checklist", response_model=ChecklistItemRead, status_code=201)
def create_checklist_item(trip_id: int, body: ChecklistItemCreate, db: Session = Depends(get_db)):
    get_trip_or_404(db, trip_id)
    _check_room(db, trip_id, 1)
    check_person(db, body.assignee_id, "assignee_id")

    item = ChecklistItem(trip_id=trip_id, **body.model_dump())
    db.add(item)
    db.commit()
    db.refresh(item)
    return item


@router.post(
    "/api/trips/{trip_id}/checklist/bulk", response_model=ChecklistBulkResult, status_code=201
)
def create_checklist_items(
    trip_id: int, body: ChecklistBulkCreate, db: Session = Depends(get_db)
):
    """기본 준비물 넣기. 공백과 대소문자를 무시하고 같은 글이 있으면 건너뛴다."""
    get_trip_or_404(db, trip_id)
    seen = {_duplicate_key(text) for text in _live_texts(db, trip_id)}
    new_items: list[ChecklistItem] = []
    skipped: list[str] = []
    for entry in body.items:
        key = _duplicate_key(entry.text)
        if key in seen:
            skipped.append(entry.text)
            continue
        seen.add(key)
        check_person(db, entry.assignee_id, "assignee_id")
        new_items.append(ChecklistItem(trip_id=trip_id, **entry.model_dump()))

    _check_room(db, trip_id, len(new_items))
    db.add_all(new_items)
    db.commit()
    for item in new_items:
        db.refresh(item)
    return ChecklistBulkResult(
        created=[ChecklistItemRead.model_validate(item) for item in new_items], skipped=skipped
    )


@router.patch("/api/checklist/{item_id}", response_model=ChecklistItemRead)
def update_checklist_item(
    item_id: int, body: ChecklistItemUpdate, db: Session = Depends(get_db)
):
    # 체크 토글과 텍스트 수정 둘 다 이 엔드포인트로 처리한다(`update_item`과 같은 패턴).
    item = _get_item_or_404(db, item_id)
    patch = body.model_dump(exclude_unset=True)
    if patch.get("assignee_id") != item.assignee_id:
        check_person(db, patch.get("assignee_id"), "assignee_id")
    for field_name, value in patch.items():
        setattr(item, field_name, value)
    db.add(item)
    db.commit()
    db.refresh(item)
    return item


@router.delete("/api/checklist/{item_id}", status_code=204)
def delete_checklist_item(item_id: int, db: Session = Depends(get_db)):
    item = db.get(ChecklistItem, item_id)
    if not item:
        raise HTTPException(status_code=404, detail="Checklist item not found")
    if item.deleted_at is not None:
        return
    item.deleted_at = dt.datetime.utcnow()
    db.add(item)
    purge_expired(db)
    db.commit()


@router.post("/api/checklist/{item_id}/restore", response_model=ChecklistItemRead)
def restore_checklist_item(item_id: int, db: Session = Depends(get_db)):
    item = db.get(ChecklistItem, item_id)
    if not item:
        raise HTTPException(status_code=404, detail="Checklist item not found")
    get_trip_or_404(db, item.trip_id)
    if item.deleted_at is not None:
        item.deleted_at = None
        db.add(item)
        db.commit()
        db.refresh(item)
    return item
