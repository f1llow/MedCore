from contextlib import ExitStack, contextmanager
from os import getenv
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.schema import CreateSchema, DropSchema

from app.core.config import settings
from app.database.connection import get_db
from app.main import app


@contextmanager
def isolated_api_database():
    schema = "medcore_test_" + uuid4().hex
    with ExitStack() as cleanup:
        database = create_engine(
            getenv("MEDCORE_TEST_DATABASE_URL", settings.DATABASE_URL),
            hide_parameters=True,
        )
        cleanup.callback(database.dispose)
        with database.begin() as connection:
            connection.execute(CreateSchema(schema))

        def drop_schema():
            with database.begin() as connection:
                connection.execute(DropSchema(schema, cascade=True))

        cleanup.callback(drop_schema)
        test_engine = create_engine(
            database.url, connect_args={"options": f"-csearch_path={schema}"}, hide_parameters=True
        )
        cleanup.callback(test_engine.dispose)

        root = Path(__file__).resolve().parents[1]
        migration_config = Config(str(root / "alembic.ini"))
        with test_engine.begin() as connection:
            migration_config.attributes["connection"] = connection
            command.upgrade(migration_config, "head")

        def test_db():
            with Session(test_engine) as session:
                yield session

        cleanup.enter_context(patch.dict(app.dependency_overrides, {get_db: test_db}))
        yield test_engine
