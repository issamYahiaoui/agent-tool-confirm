"""Spent-token stores on SQL through SQLAlchemy 2, async and sync. Install the `postgres` extra."""

from datetime import UTC, datetime

from sqlalchemy import Column, DateTime, Engine, Index, MetaData, String, Table, delete, func, insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

metadata = MetaData()

# Same table as the Drizzle migration in ts/migrations, so both languages can share one database.
spent_tokens = Table(
    "countersign_spent_tokens",
    metadata,
    Column("jti", String, primary_key=True),
    Column("expires_at", DateTime(timezone=True), nullable=False),
    Column("spent_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
    Index("countersign_spent_tokens_expires_at_idx", "expires_at"),
)


def _utc(seconds: int) -> datetime:
    return datetime.fromtimestamp(seconds, UTC)


class SqlSpentTokenStore:
    """Atomic through the primary key: the second insert of a token id fails, so it was spent.

    Works on Postgres (psycopg) in production and on SQLite (aiosqlite) in tests.
    """

    def __init__(self, engine: AsyncEngine) -> None:
        self._engine = engine

    async def create_table(self) -> None:
        """Create the table if missing. For production, apply the shared SQL migration instead."""
        async with self._engine.begin() as connection:
            await connection.run_sync(metadata.create_all)

    async def mark_spent(self, jti: str, expires_at: int) -> bool:
        try:
            async with self._engine.begin() as connection:
                await connection.execute(insert(spent_tokens).values(jti=jti, expires_at=_utc(expires_at)))
        except IntegrityError:
            return False
        return True

    async def purge_expired(self, now: int) -> int:
        async with self._engine.begin() as connection:
            result = await connection.execute(
                delete(spent_tokens).where(spent_tokens.c.expires_at < _utc(now))
            )
            return result.rowcount


class SyncSqlSpentTokenStore:
    """`SqlSpentTokenStore` on a blocking `Engine`, for `SyncCountersign`. Same table, same guarantee.

    Works on Postgres (psycopg) and on SQLite (the standard library driver).
    """

    def __init__(self, engine: Engine) -> None:
        self._engine = engine

    def create_table(self) -> None:
        """Create the table if missing. For production, apply the shared SQL migration instead."""
        metadata.create_all(self._engine)

    def mark_spent(self, jti: str, expires_at: int) -> bool:
        try:
            with self._engine.begin() as connection:
                connection.execute(insert(spent_tokens).values(jti=jti, expires_at=_utc(expires_at)))
        except IntegrityError:
            return False
        return True

    def purge_expired(self, now: int) -> int:
        with self._engine.begin() as connection:
            result = connection.execute(delete(spent_tokens).where(spent_tokens.c.expires_at < _utc(now)))
            return result.rowcount
