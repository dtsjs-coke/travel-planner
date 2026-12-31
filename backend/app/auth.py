"""로그인과 세션 쿠키. 들어온 사람은 편집자이거나, 보기용 코드로 들어온 동행이다(ADR-0019)."""

import datetime as dt
import hmac
from dataclasses import dataclass

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from jose import JWTError, jwt
from pydantic import BaseModel
from sqlmodel import Session

from app.config import settings
from app.db import get_db
from app.errors import ApiError
from app.services.login_guard import guard
from app.services.view_codes import find_view_code, live_permissions

router = APIRouter(prefix="/api/auth", tags=["auth"])

COOKIE_NAME = "session"
ALGORITHM = "HS256"
SESSION_DAYS = 90
MAX_VIEW_TRIPS = 20


class LoginRequest(BaseModel):
    passcode: str


@dataclass(frozen=True)
class Access:
    can_edit: bool  # 소유자 전용 API. 공유용 코드는 이 값이 항상 거짓이다.
    trip_ids: tuple[int, ...] = ()  # 동행이 지금 볼 수 있는 여행. 편집자는 모두 보므로 비워 둔다.
    edit_ids: tuple[int, ...] = ()
    expense_ids: tuple[int, ...] = ()

    def can_view(self, trip_id: int) -> bool:
        return self.can_edit or trip_id in self.trip_ids


def _read_token(request: Request) -> dict:
    token = request.cookies.get(COOKIE_NAME)
    if not token:
        return {}
    try:
        return jwt.decode(token, settings.secret_key, algorithms=[ALGORITHM])
    except JWTError:
        return {}


def _view_grants(payload: dict) -> dict[int, str]:
    """동행 토큰의 {여행: key}. 넣은 순서대로다."""
    return {trip_id: key for trip_id, key in payload.get("view", [])}


def get_access(request: Request, db: Session = Depends(get_db)) -> Access:
    """들어와 있는 사람. 아니면 401. **이것만 건 API는 동행에게도 열린다**(기본은 `require_session`).

    동행은 요청마다 DB에서 확인하므로 코드를 바꾸거나 끄면 바로 막힌다. 편집자는 DB를 보지 않는다.
    """
    payload = _read_token(request)
    if payload.get("authorized"):
        return Access(can_edit=True)
    permissions = live_permissions(db, _view_grants(payload))
    if not permissions:
        raise HTTPException(status_code=401, detail="Not authenticated")
    return Access(
        can_edit=False,
        trip_ids=tuple(permissions),
        edit_ids=tuple(t for t, (edit, _) in permissions.items() if edit),
        expense_ids=tuple(t for t, (_, show) in permissions.items() if show),
    )


def _cookie_attrs() -> dict:
    # 만들 때와 지울 때 속성이 같아야 브라우저가 쿠키를 확실히 지운다.
    is_production = settings.environment == "production"
    return {
        "httponly": True,
        "secure": is_production,
        "samesite": "none" if is_production else "lax",
    }


def _start_session(response: Response, claims: dict) -> None:
    expire = dt.datetime.now(dt.timezone.utc) + dt.timedelta(days=SESSION_DAYS)
    response.set_cookie(
        key=COOKIE_NAME,
        value=jwt.encode({**claims, "exp": expire}, settings.secret_key, algorithm=ALGORITHM),
        max_age=SESSION_DAYS * 24 * 60 * 60,
        **_cookie_attrs(),
    )


def _client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    if forwarded:
        return forwarded[:64]
    return request.client.host if request.client else "unknown"


def _raise_if_blocked(retry_after: int | None) -> None:
    if retry_after is not None:
        raise ApiError(
            429,
            "too_many_attempts",
            "Too many login attempts",
            headers={"Retry-After": str(retry_after)},
            retry_after=retry_after,
        )


@router.post("/login")
def login(
    body: LoginRequest, request: Request, response: Response, db: Session = Depends(get_db)
):
    ip = _client_ip(request)
    # 막혀 있으면 코드를 보기 전에 돌려보낸다. DB를 묻는지에 따라 걸리는 시간이 달라, 뒤에서 막으면
    # 막힌 채로도 응답 시간을 재어 공유 접속코드를 계속 맞혀 볼 수 있다.
    _raise_if_blocked(guard.wait(ip))
    is_editor = hmac.compare_digest(
        body.passcode.encode("utf-8", "surrogatepass"),
        settings.shared_passcode.encode("utf-8"),
    )
    found = None if is_editor else find_view_code(db, body.passcode)
    # 보기용 코드로는 실패 기록을 지우지 않는다. 지우면 동행이 그 틈에 공유 접속코드를 더 맞혀 볼 수 있다.
    _raise_if_blocked(guard.attempt(ip, is_editor or found is not None, forget=is_editor))

    if is_editor:
        _start_session(response, {"authorized": True})
        return {"ok": True, "role": "edit", "trip_id": None}
    if found is None:
        raise ApiError(401, "wrong_passcode", "Invalid passcode")

    payload = _read_token(request)
    if payload.get("authorized"):  # 편집자로 들어와 있으면 그대로 둔다.
        return {"ok": True, "role": "edit", "trip_id": found.trip_id}
    grants = _view_grants(payload)
    grants.pop(found.trip_id, None)
    grants[found.trip_id] = found.key
    # `authorized`를 넣지 않는다. 옛 서버로 되돌려도 동행이 편집자가 되지 않아야 한다.
    _start_session(response, {"view": list(grants.items())[-MAX_VIEW_TRIPS:]})
    return {"ok": True, "role": "view", "trip_id": found.trip_id}


@router.post("/logout")
def logout(response: Response):
    response.delete_cookie(COOKIE_NAME, **_cookie_attrs())
    return {"ok": True}


@router.get("/me")
def me(access: Access = Depends(get_access)):
    return {
        "authorized": True,
        "role": "edit" if access.can_edit else "view",
        "trip_ids": None if access.can_edit else list(access.trip_ids),
    }
