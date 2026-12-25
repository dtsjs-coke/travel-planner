"""시험 공통 기반. **app을 import하기 전에** 이 모듈을 import해야 한다.

- 환경 변수를 고정해 `.env`의 실제 키/DB를 쓰지 않는다(환경 변수가 `.env`보다 우선한다).
- 시험마다 `alembic upgrade head`를 마친 임시 SQLite DB로 시작한다
  (프로세스당 한 번 만든 뒤 파일을 복사한다).
- 외부 접속은 모두 실패시킨다. 필요한 시험은 가짜로 바꿔 쓴다.
- `TEST_POSTGRES_URL`을 주면 SQLite 대신 그 서버에 임시 DB(`travel_test*`)를 만들어 쓴다.
  예: `postgresql+psycopg://postgres@127.0.0.1:55439/postgres`. 이 컴퓨터의 서버만 받는다.
"""

import atexit
import contextlib
import os
import shutil
import socket
import tempfile
import unittest
from pathlib import Path
from urllib.parse import urlsplit

BACKEND_DIR = Path(__file__).resolve().parent.parent
TMP_DIR = Path(tempfile.mkdtemp(prefix="travel-test-"))
DB_PATH = TMP_DIR / "test.db"
TEMPLATE_PATH = TMP_DIR / "template.db"
PASSCODE = "test-passcode"

POSTGRES_URL = os.environ.get("TEST_POSTGRES_URL")
if POSTGRES_URL and urlsplit(POSTGRES_URL).hostname not in ("127.0.0.1", "localhost"):
    # DB를 지우고 다시 만들므로 운영 주소가 들어와도 접속하지 않게 한다.
    raise RuntimeError("TEST_POSTGRES_URL must point to this computer")
_PG_DB, _PG_TEMPLATE = "travel_test", "travel_test_template"
TEST_DATABASE_URL = (
    urlsplit(POSTGRES_URL)._replace(path=f"/{_PG_DB}").geturl()
    if POSTGRES_URL
    else f"sqlite:///{DB_PATH.as_posix()}"
)

os.environ.update(
    {
        "ENVIRONMENT": "development",
        "DATABASE_URL": TEST_DATABASE_URL,
        "SECRET_KEY": "test-secret",
        "SHARED_PASSCODE": PASSCODE,
        "GOOGLE_PLACES_SERVER_KEY": "",
        "GEMINI_API_KEY": "",
        "CORS_ORIGINS": "http://localhost:5173",
    }
)

_LOOPBACK = {"127.0.0.1", "::1", "localhost"}
_real_connect = socket.socket.connect


def _guarded_connect(self, address):
    if isinstance(address, tuple) and address[0] not in _LOOPBACK:
        raise AssertionError(f"external network access in test: {address[0]}")
    return _real_connect(self, address)


def _blocked_getaddrinfo(host, *args, **kwargs):
    if host not in _LOOPBACK and host is not None:
        raise AssertionError(f"external network access in test: {host}")
    return _real_getaddrinfo(host, *args, **kwargs)


_real_getaddrinfo = socket.getaddrinfo
socket.socket.connect = _guarded_connect
socket.getaddrinfo = _blocked_getaddrinfo

import httpx  # noqa: E402


def _blocked_request(self, request):
    raise AssertionError(f"external HTTP request in test: {request.url.host}")


async def _blocked_async_request(self, request):
    raise AssertionError(f"external HTTP request in test: {request.url.host}")


httpx.HTTPTransport.handle_request = _blocked_request
httpx.AsyncHTTPTransport.handle_async_request = _blocked_async_request

import sqlalchemy as sa  # noqa: E402
from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.config import settings  # noqa: E402
from app.db import engine  # noqa: E402
from app.main import app  # noqa: E402
from app.services.login_guard import guard  # noqa: E402


def alembic_config() -> Config:
    # ini 파일을 넘기지 않으면 env.py가 로깅 설정을 다시 하지 않아 시험의 로거가 꺼지지 않는다.
    config = Config()
    config.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    return config


@contextlib.contextmanager
def database(path: Path):
    """alembic 명령이 볼 DB를 잠시 바꾼다."""
    previous = settings.database_url
    settings.database_url = f"sqlite:///{Path(path).as_posix()}"
    try:
        yield
    finally:
        settings.database_url = previous


def upgrade(path: Path, revision: str = "head") -> None:
    with database(path):
        command.upgrade(alembic_config(), revision)


def _ensure_template() -> None:
    if not TEMPLATE_PATH.exists():
        upgrade(TEMPLATE_PATH)


_pg_ready = False


def _pg_admin(*statements: str) -> None:
    admin = sa.create_engine(POSTGRES_URL, isolation_level="AUTOCOMMIT")
    with admin.connect() as connection:
        for statement in statements:
            connection.execute(sa.text(statement))
    admin.dispose()


def _fresh_postgres() -> None:
    global _pg_ready
    engine.dispose()
    if not _pg_ready:
        _pg_admin(
            f"DROP DATABASE IF EXISTS {_PG_DB} WITH (FORCE)",
            f"DROP DATABASE IF EXISTS {_PG_TEMPLATE} WITH (FORCE)",
            f"CREATE DATABASE {_PG_DB}",
        )
        command.upgrade(alembic_config(), "head")
        engine.dispose()
        _pg_admin(f"ALTER DATABASE {_PG_DB} RENAME TO {_PG_TEMPLATE}")
        _pg_ready = True
    _pg_admin(
        f"DROP DATABASE IF EXISTS {_PG_DB} WITH (FORCE)",
        f"CREATE DATABASE {_PG_DB} TEMPLATE {_PG_TEMPLATE}",
    )


def fresh_db() -> None:
    if POSTGRES_URL:
        _fresh_postgres()
        return
    _ensure_template()
    engine.dispose()
    shutil.copyfile(TEMPLATE_PATH, DB_PATH)


def _cleanup() -> None:
    engine.dispose()
    shutil.rmtree(TMP_DIR, ignore_errors=True)


atexit.register(_cleanup)


class ApiTestCase(unittest.TestCase):
    """새 DB + 로그인한 클라이언트."""

    logged_in = True

    def setUp(self):
        fresh_db()
        guard.reset()
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        if self.logged_in:
            response = self.client.post("/api/auth/login", json={"passcode": PASSCODE})
            assert response.status_code == 200, response.text

    def ok(self, response, status: int = 200):
        self.assertEqual(response.status_code, status, response.text)
        return response.json() if response.content else None

    def error(self, response, status: int, code: str) -> dict:
        self.assertEqual(response.status_code, status, response.text)
        body = response.json()
        self.assertEqual(body.get("code"), code, body)
        return body

    def make_trip(self, **fields) -> dict:
        payload = {"name": "오사카", "start_date": "2026-10-03", "end_date": "2026-10-05"}
        payload.update(fields)
        return self.ok(self.client.post("/api/trips", json=payload), 201)

    def make_item(self, day_id: int, title: str = "장소", **fields) -> dict:
        return self.ok(
            self.client.post(f"/api/days/{day_id}/items", json={"title": title, **fields}), 201
        )
