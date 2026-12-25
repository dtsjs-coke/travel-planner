import httpx
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlmodel import Session
from starlette.concurrency import run_in_threadpool

from app.config import settings
from app.db import get_db
from app.deps import require_session
from app.errors import ApiError
from app.schemas import (
    NearbyRequest,
    NearbyResult,
    ResolvedLink,
    ResolveLinkRequest,
    UsageRead,
)
from app.services import usage
from app.services.google_places import PLACES_LANGUAGE_CODE, get_place_details, search_places
from app.services.map_link import follow, is_allowed, parse
from app.services.nearby import CATEGORY_TYPES, search_categories, to_nearby_place

router = APIRouter(prefix="/api/places", tags=["places"], dependencies=[Depends(require_session)])

MAX_LINK_CANDIDATES = 5


def _require_key() -> None:
    """키가 없으면 호출이 나가지 않으므로 상한을 세기 전에 끝낸다."""
    if not settings.google_places_server_key:
        raise HTTPException(status_code=503, detail="GOOGLE_PLACES_SERVER_KEY is not configured")


@router.get("/search")
async def search(query: str = Query(..., min_length=1), db: Session = Depends(get_db)):
    """장소 검색. 응답의 `category`/`region`은 일정 등록 시 그대로 저장되는 값이라
    한국어로 받는다 — 이 검색 경로에 `languageCode`를 지정하는 이유다(ADR-0011).
    ADR-0009 시점에는 검색 결과가 "한 번 보고 버리는 값"이라 지정하지 않았지만,
    이제는 여기서 온 값이 DB에 남는다."""
    _require_key()
    await run_in_threadpool(usage.reserve_or_raise, db, "places_text")
    return await search_places(query, language_code=PLACES_LANGUAGE_CODE)


@router.post("/nearby", response_model=NearbyResult)
async def nearby(body: NearbyRequest, db: Session = Depends(get_db)):
    _require_key()
    categories = list(dict.fromkeys(body.categories or CATEGORY_TYPES))
    await run_in_threadpool(usage.reserve_or_raise, db, "nearby", len(categories))
    groups, failed = await search_categories(body.lat, body.lng, body.radius_m, categories)
    if not groups:
        raise ApiError(502, "places_failed", "Google Places search failed")
    used = await run_in_threadpool(usage.used_today, db, "nearby")
    return NearbyResult(
        groups=groups,
        failed_categories=failed,
        usage=UsageRead(used_today=used, limit_per_day=usage.DAILY_CAPS["nearby"]),
    )


async def _candidates(db: Session, name: str, bias: tuple[float, float] | None) -> list:
    """링크의 이름으로 한 번 검색한다. 못 찾아도 등록은 할 수 있어야 하므로 빈 목록이 된다."""
    if not settings.google_places_server_key:
        return []
    cap = usage.DAILY_CAPS["places_text"]
    if not await run_in_threadpool(usage.reserve, db, "places_text", 1, cap):
        return []
    try:
        hits = await search_places(name, bias=bias, language_code=PLACES_LANGUAGE_CODE)
    except (HTTPException, httpx.HTTPError, ValueError):
        return []
    places = (to_nearby_place(hit, bias) for hit in hits)
    return [place for place in places if place is not None][:MAX_LINK_CANDIDATES]


@router.post("/resolve-link", response_model=ResolvedLink)
async def resolve_link(body: ResolveLinkRequest, db: Session = Depends(get_db)):
    url = body.url.strip()
    if not is_allowed(url):
        raise ApiError(422, "unsupported_link", "only Google Maps links are supported")
    info = parse(await follow(url))

    coords, precision, candidates = None, None, []
    if info.pin:
        coords, precision = info.pin, "pin"
    else:
        if info.name:
            candidates = await _candidates(db, info.name, info.view)
        if not candidates and info.view:
            coords, precision = info.view, "view"
    return ResolvedLink(
        name=info.name,
        lat=coords[0] if coords else None,
        lng=coords[1] if coords else None,
        precision=precision,
        candidates=candidates,
        url=url,
    )


@router.get("/{place_id}")
async def details(place_id: str):
    return await get_place_details(place_id, language_code=PLACES_LANGUAGE_CODE)
