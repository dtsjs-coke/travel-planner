"""여행 화면 하나에 필요한 것을 모두 읽는다(v2 명세 12.2, ADR-0018).

쿼리 수는 날짜, 일정, 지출 수와 상관없이 같다(15번 이하). 날짜마다 조회하지 않는다.
"""

import datetime as dt

from fastapi import APIRouter, Depends
from sqlmodel import Session, select

from app.auth import Access, get_access
from app.db import get_db
from app.deps import get_viewable_trip
from app.models import (
    ChecklistItem,
    Choice,
    Currency,
    Day,
    ItineraryItem,
    Person,
    RouteMemo,
    Trip,
)
from app.routers.choices import choice_read
from app.routers.currencies import currency_read
from app.routers.people import person_read
from app.schemas import (
    ChecklistItemRead,
    DayWithItemsRead,
    ItineraryItemRead,
    RouteMemoRead,
    TripBundle,
    TripRead,
)
from app.services.currencies import default_decimals, normalize_code
from app.services.expense_summary import build_summary
from app.services.expenses import load_trip_expenses
from app.services.notes import load_trip_notes
from app.services.people import participant_ids
from app.services.saved_places import build_saved_places, list_saved_places

# 동행에게도 여는 라우터(ADR-0019). 편집자만 쓰는 API는 여기에 더하지 않는다.
viewer_router = APIRouter(tags=["bundle"], dependencies=[Depends(get_access)])


def build_bundle(db: Session, trip: Trip) -> TripBundle:
    days = db.exec(select(Day).where(Day.trip_id == trip.id).order_by(Day.sort_order, Day.date)).all()
    items = db.exec(
        select(ItineraryItem)
        .join(Day, Day.id == ItineraryItem.day_id)
        .where(Day.trip_id == trip.id, ItineraryItem.deleted_at.is_(None))
        .order_by(ItineraryItem.position, ItineraryItem.id)
    ).all()
    items_by_day: dict[int, list[ItineraryItem]] = {day.id: [] for day in days}
    archived = {day.id: [] for day in days}
    archived_ids = {item.id for item in items if item.archive_group}
    for item in items:
        bucket = archived if item.archive_group else items_by_day
        bucket[item.day_id].append(item)
    archived_memos = {day.id: [] for day in days}
    memos_by_day: dict[int, list[RouteMemo]] = {day.id: [] for day in days}
    for memo in db.exec(
        select(RouteMemo)
        .join(Day, Day.id == RouteMemo.day_id)
        .where(Day.trip_id == trip.id, RouteMemo.deleted_at.is_(None))
        .order_by(RouteMemo.id)
    ).all():
        bucket = archived_memos if memo.after_item_id in archived_ids else memos_by_day
        bucket[memo.day_id].append(memo)

    members = participant_ids(db, trip.id)
    # 보관된 것까지 모두 준다 — 과거 지출의 이름을 보이려면 필요하다.
    people = db.exec(select(Person).order_by(Person.id)).all()
    choices = db.exec(select(Choice).order_by(Choice.sort_order, Choice.id)).all()
    currencies = db.exec(select(Currency).order_by(Currency.is_builtin.desc(), Currency.code)).all()
    expenses, summary = load_trip_expenses(
        db, trip, members=members, decimals={c.code: c.decimals for c in currencies}
    )
    checklist = db.exec(
        select(ChecklistItem)
        .where(ChecklistItem.trip_id == trip.id, ChecklistItem.deleted_at.is_(None))
        .order_by(ChecklistItem.id)
    ).all()

    # 관심 장소로 만든 일정은 이미 읽은 일정에서 찾는다.
    dates = {day.id: day.date for day in days}
    links = sorted(
        (
            (item.saved_place_id, item.id, item.day_id, dates[item.day_id])
            for item in items
            if item.saved_place_id is not None and not item.archive_group
        ),
        key=lambda link: link[3],
    )

    return TripBundle(
        generated_at=dt.datetime.utcnow(),
        trip=TripRead.model_validate(trip),
        days=[
            DayWithItemsRead(
                **day.model_dump(),
                archived_items=[ItineraryItemRead.model_validate(i) for i in archived[day.id]],
                archived_memos=[RouteMemoRead.model_validate(m) for m in archived_memos[day.id]],
                items=[ItineraryItemRead.model_validate(i) for i in items_by_day[day.id]],
                memos=[RouteMemoRead.model_validate(m) for m in memos_by_day[day.id]],
            )
            for day in days
        ],
        participants=members,
        people=[person_read(p) for p in people],
        choices=[choice_read(c) for c in choices],
        currencies=[currency_read(c) for c in currencies],
        expenses=expenses,
        expense_summary=summary,
        checklist=[ChecklistItemRead.model_validate(c) for c in checklist],
        notes=load_trip_notes(db, trip.id),
        saved_places=build_saved_places(list_saved_places(db, trip.id), links),
    )


def without_expenses(bundle: TripBundle) -> TripBundle:
    """지출을 뺀 묶음. 장소에 남은 예전 금액(`cost_*`, `paid_by`)도 뺀다."""
    base = bundle.expense_summary["base_currency"]
    no_cost = {"cost_amount": None, "cost_currency": None, "paid_by": None}
    return bundle.model_copy(
        update={
            "expenses": [],
            "expenses_hidden": True,
            "expense_summary": build_summary(
                [],
                base_currency=base,
                participant_ids=bundle.participants,
                decimals={base: default_decimals(base)} | {c.code: c.decimals for c in bundle.currencies},
            ),
            "days": [
                day.model_copy(update={
                    "items": [i.model_copy(update=no_cost) for i in day.items],
                    "archived_items": [i.model_copy(update=no_cost) for i in day.archived_items],
                })
                for day in bundle.days
            ],
        }
    )


def only_this_trip(bundle: TripBundle) -> TripBundle:
    """동행에게 주는 묶음. 이 여행에 나오지 않는 사람, 종류, 통화를 명단에서 뺀다.

    다른 여행에서만 쓴 이름이 새지 않게 하려는 것이다. 묶음에 실제로 담긴 번호로 고르므로,
    이 여행이 쓰는 것은 보관된 것까지 남아 화면이 이름을 못 찾는 일이 없다.
    """
    summary = bundle.expense_summary
    # 정산 요약의 사람에는 참여자와, 지출마다 낸 사람과 나눌 사람이 모두 들어 있다.
    people: set[int | None] = {p["person_id"] for p in summary["people"]}
    choices: set[int | None] = set()
    currencies: set[str] = {summary["base_currency"]}  # 여행의 정산 통화
    if bundle.trip.local_currency:
        currencies.add(normalize_code(bundle.trip.local_currency))
    for expense in bundle.expenses:
        choices.update((expense.category_id, expense.payment_method_id))
        currencies.update((expense.currency, expense.base_currency))
    for day in bundle.days:
        currencies.update(normalize_code(i.cost_currency) for i in [*day.items, *day.archived_items] if i.cost_currency)
    for note in bundle.notes:
        people.add(note.author_id)
        people.update(reply.author_id for reply in note.replies)
    people.update(item.assignee_id for item in bundle.checklist)
    for place in bundle.saved_places:
        people.add(place.added_by_id)
        choices.add(place.category_id)

    return bundle.model_copy(
        update={
            "people": [p for p in bundle.people if p.id in people],
            "choices": [c for c in bundle.choices if c.key is not None or c.id in choices],
            "currencies": [c for c in bundle.currencies if c.is_builtin or c.code in currencies],
        }
    )


@viewer_router.get("/api/trips/{trip_id}/bundle", response_model=TripBundle)
def get_trip_bundle(
    trip: Trip = Depends(get_viewable_trip),
    access: Access = Depends(get_access),
    db: Session = Depends(get_db),
):
    """여행 화면은 이것 하나로 그린다. 프론트는 이 응답을 기기에 저장해 오프라인에서 읽는다."""
    bundle = build_bundle(db, trip)
    if access.can_edit:
        return bundle
    # 명단은 남은 것으로 고르므로 지출을 먼저 뺀다.
    bundle.shared_edit = trip.id in access.edit_ids
    if not bundle.shared_edit:
        for day in bundle.days:
            day.archived_items = []
            day.archived_memos = []
    return only_this_trip(bundle if trip.id in access.expense_ids else without_expenses(bundle))
