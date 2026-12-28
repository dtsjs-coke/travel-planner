import logging
import math
from typing import Any

from fastapi import Depends, FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlmodel import Session

from app.auth import router as auth_router
from app.config import settings
from app.db import get_db
from app.errors import db_unavailable, register_error_handlers
from app.routers.ai_suggestion import router as ai_suggestion_router
from app.routers.ai_translate import router as ai_translate_router
from app.routers.app_settings import router as app_settings_router
from app.routers.bundle import viewer_router as bundle_router
from app.routers.checklist import router as checklist_router
from app.routers.choices import router as choices_router
from app.routers.currencies import router as currencies_router
from app.routers.days import router as days_router
from app.routers.expenses import router as expenses_router
from app.routers.export import viewer_router as export_router
from app.routers.itinerary_sort import router as itinerary_sort_router
from app.routers.items import router as items_router
from app.routers.notes import router as notes_router
from app.routers.people import router as people_router
from app.routers.places import router as places_router
from app.routers.route import router as route_router
from app.routers.saved_places import router as saved_places_router
from app.routers.settlement import router as settlement_router
from app.routers.trips import router as trips_router
from app.routers.trips import viewer_router as trips_viewer_router
from app.routers.view_code import router as view_code_router

logger = logging.getLogger(__name__)

app = FastAPI(title="Travel Planner API")
register_error_handlers(app)


@app.middleware("http")
async def _no_store_api(request: Request, call_next):
    # 프록시(Vercel)가 한 사람의 응답을 저장해 두지 않도록 한다(v2 명세 2.3).
    response = await call_next(request)
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "private, no-store"
    return response

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)
app.include_router(trips_viewer_router)
app.include_router(trips_router)
app.include_router(days_router)
app.include_router(items_router)
app.include_router(route_router)
app.include_router(itinerary_sort_router)
app.include_router(checklist_router)
app.include_router(settlement_router)
app.include_router(app_settings_router)
app.include_router(export_router)
app.include_router(places_router)
app.include_router(ai_suggestion_router)
app.include_router(ai_translate_router)
app.include_router(people_router)
app.include_router(choices_router)
app.include_router(currencies_router)
app.include_router(expenses_router)
app.include_router(notes_router)
app.include_router(saved_places_router)
app.include_router(bundle_router)
app.include_router(view_code_router)


def _scrub_non_finite(value: Any) -> Any:
    """검증 에러 응답에 실려나가는 값 중 JSON으로 표현할 수 없는 float을 문자열로 바꾼다."""
    if isinstance(value, float) and not math.isfinite(value):
        return repr(value)  # "nan" / "inf" / "-inf"
    if isinstance(value, dict):
        return {key: _scrub_non_finite(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_scrub_non_finite(item) for item in value]
    return value


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    """FastAPI 기본 422 핸들러와 동일하되, 응답에 섞인 NaN/Infinity를 문자열로 바꾼다.

    파이썬 `json.loads`는 JSON 표준에 없는 `NaN`/`Infinity` 리터럴을 기본으로 받아들이는데,
    응답을 쓰는 `json.dumps(allow_nan=False)`는 이를 거부한다. 그래서 그런 값이 담긴 요청이
    422가 되면 **에러 응답을 직렬화하다 터져서** 클라이언트는 422 대신 처리되지 않은 500을
    받는다(기본 핸들러가 `exc.errors()`의 `input`에 원본 값을 그대로 실어보내기 때문).
    브라우저의 `JSON.stringify`는 NaN을 `null`로 바꾸므로 정상 경로에서는 생기지 않지만,
    비용(`cost_amount`) 검증을 추가하면서 이 경로가 실제로 도달 가능해져 막아둔다.
    """
    return JSONResponse(
        status_code=422,
        content={"detail": _scrub_non_finite(jsonable_encoder(exc.errors()))},
    )


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/health/ready")
def health_ready(db: Session = Depends(get_db)):
    """DB(Neon)까지 깨운다. 로그인 없이 부를 수 있다."""
    try:
        db.exec(text("SELECT 1"))
    except Exception as exc:
        logger.error("readiness check failed", exc_info=exc)
        raise db_unavailable() from exc
    return {"status": "ok"}
