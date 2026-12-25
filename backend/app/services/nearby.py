"""주변 명소 찾기(v2 명세 9.1, ADR-0017)."""

import asyncio
import re

import httpx
from fastapi import HTTPException

from app.schemas import NearbyGroup, NearbyPlace
from app.services import google_places
from app.services.route_order import haversine_km

MAX_RESULTS = 20  # 구글 searchNearby 상한

# 카테고리와 구글 유형(표 A). 순서가 곧 응답의 순서다. 조건을 여러 개 주면 모두 만족해야 한다.
# 2026-12-24에 오사카 3km와 안동 8km의 실제 결과를 보고 맞췄다(명세 9.1).
CATEGORY_TYPES: dict[str, dict[str, list[str]]] = {
    "heritage": {
        "included_types": [
            "historical_landmark",
            "historical_place",
            "castle",
            "monument",
            "cultural_landmark",
            "buddhist_temple",
            "shinto_shrine",
        ],
        "excluded_primary_types": ["shopping_mall", "store", "restaurant", "cafe", "hotel"],
    },
    "museum": {
        "included_primary_types": ["museum", "art_museum", "history_museum", "art_gallery"],
        # 액자 가게, 화장품점까지 `art_gallery` 하나만 달고 나와서 다른 근거를 함께 요구한다.
        "included_types": ["museum", "art_museum", "history_museum", "tourist_attraction"],
    },
    "park": {
        "included_primary_types": [
            "park",
            "city_park",
            "garden",
            "botanical_garden",
            "national_park",
            "state_park",
        ]
    },
    "market": {
        "included_primary_types": ["market", "farmers_market", "flea_market"],
        # 옷 가게와 할인점이 `market`으로 등록된 경우가 많다.
        "excluded_types": [
            "clothing_store",
            "shoe_store",
            "supermarket",
            "discount_store",
            "department_store",
            "convenience_store",
        ],
        "excluded_primary_types": ["grocery_store"],
    },
    "nature": {
        "included_primary_types": [
            "lake",
            "river",
            "beach",
            "island",
            "mountain_peak",
            "nature_preserve",
            "scenic_spot",
            "woods",
        ]
    },
    "sight": {
        "included_primary_types": [
            "tourist_attraction",
            "observation_deck",
            "plaza",
            "amusement_park",
            "zoo",
            "aquarium",
            "ferris_wheel",
            "bridge",
        ],
        # 없으면 보통 다리가 오사카 결과 20곳 중 7곳을 차지한다.
        "included_types": ["tourist_attraction"],
    },
}

# 여러 카테고리에 나온 장소는 앞선 것 하나에만 남긴다.
DEDUPE_PRIORITY = ("market", "museum", "nature", "park", "heritage", "sight")


# 아래는 `lake` 유형이 지번, 우편번호, 동네 이름을 "호수"로 돌려주는 것을 거르는 규칙이다
# (2026-12-25 난바 3km). 진짜 호수가 함께 빠지지 않게 유형표는 그대로 둔다.
_CHOME = re.compile(
    r"[\d一二三四五六七八九十]+[\s\-‐−]*(조메|丁目|ch[oō]me)([\s\-‐−]*\d+(번지|番地|番|号)?)*",
    re.IGNORECASE,
)
_ADMIN_TYPES = {"postal_code", "route", "street_address", "political", "locality", "sublocality"}
# 구글은 원에 걸치기만 해도 돌려준다("혼슈"). 호수와 강은 물가에서 찾아도 중심이 아주 멀 수
# 있어(비와호) 거리로 거르지 않는다.
_MAX_RADIUS_RATIO = 2
_WATER_TYPES = {"lake", "river"}
_DUPLICATE_M = 150


def _is_junk(hit: dict) -> bool:
    """구글 검색 결과 중 장소가 아니라 주소나 행정 구역인 것."""
    name = (hit.get("name") or "").strip()
    types = set(hit.get("types") or [])
    if not any(c.isalpha() for c in name) or _CHOME.fullmatch(name):
        return True
    if types & _ADMIN_TYPES and "tourist_attraction" not in types:
        return True
    # 주소 첫머리의 동네 이름이 그대로 이름인 것("오사카조 주오구 ..."). 장소에는 보통
    # `point_of_interest`가 붙는다.
    address = hit.get("formatted_address") or ""
    return "point_of_interest" not in types and address.startswith(name + " ")


def _is_duplicate(place: NearbyPlace, others: list[NearbyPlace]) -> bool:
    name = "".join(place.name.split()).casefold()
    return any(
        "".join(other.name.split()).casefold() == name
        and haversine_km((place.lat, place.lng), (other.lat, other.lng)) * 1000 <= _DUPLICATE_M
        for other in others
    )


def to_nearby_place(hit: dict, center: tuple[float, float] | None) -> NearbyPlace | None:
    """`google_places`의 요약 → `NearbyPlace`. 좌표나 이름이 없으면 버린다."""
    lat, lng = hit.get("lat"), hit.get("lng")
    if not hit.get("place_id") or not hit.get("name") or lat is None or lng is None:
        return None
    distance = None if center is None else round(haversine_km(center, (lat, lng)) * 1000)
    return NearbyPlace(
        place_id=hit["place_id"],
        name=hit["name"],
        address=hit.get("formatted_address"),
        lat=lat,
        lng=lng,
        type_label=hit.get("category"),
        region=hit.get("region"),
        distance_m=distance,
    )


async def search_categories(
    lat: float, lng: float, radius_m: float, categories: list[str]
) -> tuple[list[NearbyGroup], list[str]]:
    """카테고리마다 한 번씩 동시에 부른다. (성공한 묶음, 실패한 카테고리)."""

    async def one(key: str) -> list[dict] | None:
        try:
            return await google_places.search_nearby(
                lat,
                lng,
                radius_m=radius_m,
                language_code=google_places.PLACES_LANGUAGE_CODE,
                max_results=MAX_RESULTS,
                **CATEGORY_TYPES[key],
            )
        except (HTTPException, httpx.HTTPError, ValueError):
            return None  # 구글 응답 본문은 밖으로 싣지 않는다.

    keys = [key for key in CATEGORY_TYPES if key in categories]
    results = dict(zip(keys, await asyncio.gather(*(one(key) for key in keys))))

    seen: set[str] = set()
    places: dict[str, list[NearbyPlace]] = {}
    for key in DEDUPE_PRIORITY:
        if results.get(key) is None:
            continue
        places[key] = []
        for hit in results[key]:
            place = None if _is_junk(hit) else to_nearby_place(hit, (lat, lng))
            if (
                place is not None
                and place.place_id not in seen
                and (
                    place.distance_m <= radius_m * _MAX_RADIUS_RATIO
                    or _WATER_TYPES & set(hit.get("types") or [])
                )
                and not _is_duplicate(place, places[key])
            ):
                seen.add(place.place_id)
                places[key].append(place)

    groups = [
        NearbyGroup(
            category_key=key, truncated=len(results[key]) >= MAX_RESULTS, places=places[key]
        )
        for key in keys
        if results[key] is not None
    ]
    return groups, [key for key in keys if results[key] is None]
