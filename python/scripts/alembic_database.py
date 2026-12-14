"""Create a fresh database and apply only the packaged Alembic revision to it.

Used by `make alembic-check`: the TypeScript Postgres store then runs against this database, to show
a table created by Alembic works for both languages. Reads DATABASE_URL (a Postgres server) and
prints the URL of the new database.
"""

import contextlib
import os
import sys
import tempfile
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, make_url, text

DATABASE = "countersign_alembic"


def main() -> None:
    server = make_url(os.environ["DATABASE_URL"].replace("postgres://", "postgresql+psycopg://", 1))
    admin = create_engine(server, isolation_level="AUTOCOMMIT")
    with admin.connect() as connection:
        connection.execute(text(f"drop database if exists {DATABASE} with (force)"))
        connection.execute(text(f"create database {DATABASE}"))
    admin.dispose()
    target = server.set(database=DATABASE)

    with tempfile.TemporaryDirectory() as project:
        ini = Path(project) / "alembic.ini"
        with contextlib.redirect_stdout(sys.stderr):  # keep stdout for the URL
            command.init(Config(str(ini)), str(Path(project) / "alembic"))
        ini.write_text(ini.read_text().replace("path_separator = os", "path_separator = space"))
        config = Config(str(ini))
        config.set_main_option("version_locations", "%(here)s/alembic/versions agent_tool_confirm:migrations")
        url = target.render_as_string(hide_password=False).replace("%", "%%")
        config.set_main_option("sqlalchemy.url", url)
        command.upgrade(config, "countersign@head")

    print(target.set(drivername="postgres").render_as_string(hide_password=False))


if __name__ == "__main__":
    main()
