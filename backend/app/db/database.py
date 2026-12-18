from collections.abc import Generator
from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import get_settings


class Base(DeclarativeBase):
    """SQLAlchemy declarative base."""


def _on_sqlite_connect(dbapi_connection, _connection_record) -> None:
    cursor = dbapi_connection.cursor()
    cursor.execute("PRAGMA foreign_keys=ON")
    cursor.close()
    dbapi_connection.create_function(
        "LOWER",
        1,
        lambda s: s.lower() if isinstance(s, str) else s,
    )


def attach_sqlite_pragmas(eng) -> None:
    """Register SQLite foreign-key enforcement and Unicode-aware LOWER()."""
    if eng.dialect.name == "sqlite" and not event.contains(eng, "connect", _on_sqlite_connect):
        event.listen(eng, "connect", _on_sqlite_connect)


def _build_engine():
    settings = get_settings()
    connect_args = {}
    if settings.database_url.startswith("sqlite"):
        connect_args["check_same_thread"] = False
    eng = create_engine(settings.database_url, connect_args=connect_args, future=True)
    attach_sqlite_pragmas(eng)
    return eng


engine = _build_engine()
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


def init_db() -> None:
    """Create all tables if they do not exist."""
    from app.db import models  # noqa: F401
    Base.metadata.create_all(bind=engine)


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency providing a database session."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
