from sqlalchemy import event
from sqlmodel import Session, SQLModel, create_engine

from app.config import settings


def _normalize_database_url(url: str) -> str:
    # Neon/Render/Heroku-style URLs come as "postgresql://" or "postgres://",
    # which SQLAlchemy resolves to the psycopg2 driver by default. We install
    # psycopg (v3) instead, so force that dialect explicitly.
    if url.startswith("postgres://"):
        url = "postgresql://" + url[len("postgres://") :]
    if url.startswith("postgresql://"):
        url = "postgresql+psycopg://" + url[len("postgresql://") :]
    return url


database_url = _normalize_database_url(settings.database_url)
connect_args = {"check_same_thread": False} if database_url.startswith("sqlite") else {}
# Neon은 5분 쉬면 멈추고 연결이 끊긴다. 쓰기 전에 연결을 확인한다(v2 명세 2.1).
# `hide_parameters`: DB 오류 글에 접속코드나 예약번호 같은 값이 실려 로그에 남지 않게 한다(ADR-0019).
engine = create_engine(
    database_url, connect_args=connect_args, pool_pre_ping=True, hide_parameters=True
)

if settings.database_url.startswith("sqlite"):

    @event.listens_for(engine, "connect")
    def _enable_sqlite_foreign_keys(dbapi_connection, _):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()


def get_db():
    with Session(engine) as session:
        yield session


def create_db_and_tables():
    SQLModel.metadata.create_all(engine)
