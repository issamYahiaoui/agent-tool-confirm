"""The packaged Alembic revision, applied the way an application with its own Alembic setup would.

Runs on SQLite, and on Postgres when DATABASE_URL is set (as in CI). On Postgres the result is
compared with the table the Drizzle migration in ts/migrations creates.
"""

import os
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.config import Config
from alembic.migration import MigrationContext
from sqlalchemy import Engine, create_engine, inspect, text

from agent_tool_confirm import HmacKey, SyncCountersign, TokenSpentError
from agent_tool_confirm.sql import SyncSqlSpentTokenStore, metadata

from .conftest import DELETE_CALL, SECRET

DRIZZLE_SQL = Path(__file__).parents[2] / "ts" / "migrations" / "0000_spent_tokens.sql"
TABLE = "countersign_spent_tokens"
VERSION_LOCATIONS = "version_locations = %(here)s/alembic/versions agent_tool_confirm:migrations"

BACKENDS = ["sqlite"]
if os.environ.get("DATABASE_URL"):
    BACKENDS.append("postgresql")


def _url(backend: str, tmp_path: Path) -> str:
    if backend == "sqlite":
        return f"sqlite:///{tmp_path / 'app.db'}"
    return os.environ["DATABASE_URL"].replace("postgres://", "postgresql+psycopg://", 1)


def _drop(engine: Engine) -> None:
    with engine.begin() as connection:
        connection.execute(text(f"drop table if exists {TABLE}"))
        connection.execute(text("drop table if exists alembic_version"))


@pytest.fixture(params=BACKENDS)
def engine(request: pytest.FixtureRequest, tmp_path: Path) -> Iterator[Engine]:
    db = create_engine(_url(request.param, tmp_path))
    _drop(db)
    yield db
    _drop(db)
    db.dispose()


def _app_config(tmp_path: Path, engine: Engine) -> Config:
    """`alembic init`, then the two lines the README asks an application to change."""
    project = tmp_path / "app"
    project.mkdir()
    ini = project / "alembic.ini"
    command.init(Config(str(ini)), str(project / "alembic"))
    lines = [
        "path_separator = space" if line.startswith("path_separator") else line
        for line in ini.read_text().splitlines()
    ]
    script_line = next(i for i, line in enumerate(lines) if line.startswith("script_location"))
    lines.insert(script_line + 1, VERSION_LOCATIONS)
    ini.write_text("\n".join(lines) + "\n")
    config = Config(str(ini))
    _set_url(config, engine.url.render_as_string(hide_password=False))
    return config


def _set_url(config: Config, url: str) -> None:
    config.set_main_option("sqlalchemy.url", url.replace("%", "%%"))  # the ini file interpolates %


def test_upgrade_creates_a_working_store(tmp_path: Path, engine: Engine) -> None:
    command.upgrade(_app_config(tmp_path, engine), "countersign@head")

    store = SyncSqlSpentTokenStore(engine)
    countersign = SyncCountersign(signer=HmacKey(kid="k1", secret=SECRET), store=store)
    token = countersign.preview(DELETE_CALL).token
    countersign.confirm(token)
    with pytest.raises(TokenSpentError):
        countersign.confirm(token)
    assert store.mark_spent("jti-old", 1_000) is True
    assert store.purge_expired(2_000) == 1


def test_upgrade_matches_the_sqlalchemy_table(tmp_path: Path, engine: Engine) -> None:
    command.upgrade(_app_config(tmp_path, engine), "heads")
    with engine.connect() as connection:
        context = MigrationContext.configure(
            connection, opts={"compare_type": True, "include_name": _not_alembic_version}
        )
        assert compare_metadata(context, metadata) == []


def test_downgrade_drops_the_table(tmp_path: Path, engine: Engine) -> None:
    config = _app_config(tmp_path, engine)
    command.upgrade(config, "countersign@head")
    command.downgrade(config, "countersign@base")
    assert TABLE not in inspect(engine).get_table_names()


def test_stamp_adopts_a_table_created_without_alembic(tmp_path: Path, engine: Engine) -> None:
    SyncSqlSpentTokenStore(engine).create_table()
    config = _app_config(tmp_path, engine)
    command.stamp(config, "countersign@head")
    command.upgrade(config, "heads")
    with engine.connect() as connection:
        assert MigrationContext.configure(connection).get_current_heads() == ("countersign_0000",)


@pytest.mark.skipif("postgresql" not in BACKENDS, reason="needs DATABASE_URL")
def test_postgres_schema_equals_the_drizzle_migration(tmp_path: Path) -> None:
    engine = create_engine(_url("postgresql", tmp_path))
    try:
        with engine.begin() as connection:
            connection.execute(text("drop schema if exists via_alembic cascade"))
            connection.execute(text("drop schema if exists via_drizzle cascade"))
            connection.execute(text("create schema via_alembic"))
            connection.execute(text("create schema via_drizzle"))
            connection.execute(text("set local search_path to via_drizzle"))
            for statement in DRIZZLE_SQL.read_text().split("--> statement-breakpoint"):
                connection.execute(text(statement))
        config = _app_config(tmp_path, engine)
        url = engine.url.set(query={"options": "-csearch_path=via_alembic"})
        _set_url(config, url.render_as_string(hide_password=False))
        command.upgrade(config, "countersign@head")

        with engine.connect() as connection:
            assert _pg_shape(connection, "via_alembic") == _pg_shape(connection, "via_drizzle")
    finally:
        with engine.begin() as connection:
            connection.execute(text("drop schema if exists via_alembic cascade"))
            connection.execute(text("drop schema if exists via_drizzle cascade"))
        engine.dispose()


def _pg_shape(connection: Any, schema: str) -> dict[str, Any]:
    columns = connection.execute(
        text(
            "select column_name, data_type, is_nullable, column_default from information_schema.columns "
            "where table_schema = :schema and table_name = :table order by column_name"
        ),
        {"schema": schema, "table": TABLE},
    ).all()
    indexes = connection.execute(
        text(
            "select indexname, indexdef from pg_indexes "
            "where schemaname = :schema and tablename = :table order by indexname"
        ),
        {"schema": schema, "table": TABLE},
    ).all()
    return {
        "columns": [tuple(row) for row in columns],
        "indexes": [(name, definition.replace(f"{schema}.", "")) for name, definition in indexes],
    }


def _not_alembic_version(name: str | None, _type: str, _parents: dict[str, str | None]) -> bool:
    return name != "alembic_version"
