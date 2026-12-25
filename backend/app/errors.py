"""코드가 붙는 새 오류 형식(v2 명세 1장)과 DB 연결 실패 처리.

기존 오류(`{"detail": "영문"}`)는 그대로 두고, 새 오류만 `code`와 부가 값을 더한다.
"""

import logging

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from sqlalchemy.exc import InterfaceError, OperationalError

logger = logging.getLogger(__name__)

DB_RETRY_AFTER_SECONDS = 2


class ApiError(Exception):
    def __init__(
        self,
        status: int,
        code: str,
        detail: str,
        headers: dict[str, str] | None = None,
        **meta,
    ):
        super().__init__(detail)
        self.status = status
        self.code = code
        self.detail = detail
        self.headers = headers
        self.meta = meta

    def to_response(self) -> JSONResponse:
        return JSONResponse(
            status_code=self.status,
            content={"detail": self.detail, "code": self.code, **self.meta},
            headers=self.headers,
        )


def db_unavailable() -> ApiError:
    return ApiError(
        503,
        "db_unavailable",
        "database is unavailable",
        headers={"Retry-After": str(DB_RETRY_AFTER_SECONDS)},
    )


def invalid_reference(field: str, detail: str | None = None) -> ApiError:
    return ApiError(422, "invalid_reference", detail or f"invalid {field}", field=field)


def register_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def _api_error(request: Request, exc: ApiError):
        return exc.to_response()

    async def _db_error(request: Request, exc: Exception):
        logger.error("database connection error on %s", request.url.path, exc_info=exc)
        return db_unavailable().to_response()

    app.add_exception_handler(OperationalError, _db_error)
    app.add_exception_handler(InterfaceError, _db_error)
