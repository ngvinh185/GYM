import json

import psycopg2
import pytest

from student_assitant.config import DatabaseSettings
from student_assitant.database.database import Database, NothingChangedError, SQLNotAllowedError
from student_assitant.tools.sql_tools import EMPTY, NO_ACCESS, UNCHANGED, get_sql_tool

USER_ID = "11111111-1111-1111-1111-111111111111"


class FakeCursor:
    description = None
    rowcount = 0

    def __init__(self):
        self.calls = []

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def execute(self, sql, params=None):
        self.calls.append((sql, params))
        self.description = [("id",)] if sql.lstrip().upper().startswith("SELECT") else None

    def fetchall(self):
        return [("row",)]


class FakeConn:
    closed = False

    def __init__(self):
        self.cur, self.committed = FakeCursor(), False

    def set_session(self, **_):
        pass

    def cursor(self):
        return self.cur

    def commit(self):
        self.committed = True

    def rollback(self):
        pass


class FakePool:
    def __init__(self):
        self.conn = FakeConn()

    def getconn(self):
        return self.conn

    def putconn(self, conn, close=False):
        pass


def make_db(is_admin):
    db = Database(DatabaseSettings(), user_id=USER_ID, is_admin=is_admin)
    db._pool = FakePool()
    return db


@pytest.mark.parametrize("is_admin", [False, True], ids=["user", "admin"])
def test_statement_runs_after_role_and_claims_are_set(is_admin):
    db = make_db(is_admin)
    db.run("SELECT id FROM courses")
    calls = db._pool.conn.cur.calls
    sqls = [sql for sql, _ in calls]
    role = sqls.index("SET LOCAL ROLE authenticated")
    claims = next(i for i, s in enumerate(sqls) if "request.jwt.claims" in s)
    statement = sqls.index("SELECT id FROM courses")
    assert role < claims < statement
    assert json.loads(calls[claims][1][0]) == {"sub": USER_ID, "role": "authenticated"}
    assert db._pool.conn.committed


def test_schema_lookups_also_run_as_the_user():
    db = make_db(False)
    db.list_tables()
    assert db._pool.conn.cur.calls[0][0] == "SET LOCAL ROLE authenticated"


@pytest.mark.parametrize(
    "is_admin,script",
    [
        (True, "RESET ROLE; SELECT id FROM users"),
        (True, "SET ROLE postgres"),
        (True, "SELECT pg_catalog.set_config('role', 'postgres', true)"),
        (True, "DROP TABLE users"),
        (False, "SELECT query_to_xml('select password_hash from users', true, true, '')"),
        (False, "UPDATE users SET full_name = 'x'"),
        (True, "DELETE FROM class_enrollments"),
        (True, "UPDATE courses SET coach_id = NULL"),
        (True, "WITH d AS (DELETE FROM schedules RETURNING id) SELECT id FROM d"),
        (True, "UPDATE courses SET price = 1 WHERE id = 1; DELETE FROM courses WHERE id = 2"),
    ],
    ids=["admin-reset-role", "admin-set-role", "admin-set-config", "admin-ddl", "user-query-to-xml", "user-update",
         "admin-delete-no-where", "admin-update-no-where", "admin-cte-delete-no-where", "admin-two-statements"],
)
def test_guards_block_identity_escapes_before_touching_db(is_admin, script):
    db = make_db(is_admin)
    with pytest.raises(SQLNotAllowedError):
        db.run(script)
    assert db._pool.conn.cur.calls == []


class Denied(psycopg2.Error):
    pgcode = "42501"


class StubDb:
    def __init__(self, result):
        self.result = result

    def run(self, script):
        if isinstance(self.result, Exception):
            raise self.result
        return self.result


def run_sql(result):
    tool = {t.name: t for t in get_sql_tool(StubDb(result))}["run_sql"]
    return tool.invoke({"script": "SELECT 1"})


def test_run_sql_turns_permission_error_into_plain_no_access():
    assert run_sql(Denied("permission denied for table users")) == NO_ACCESS


def test_run_sql_says_empty_instead_of_returning_nothing():
    assert run_sql([]) == EMPTY
    assert run_sql([("a",)]) == [("a",)]


def test_admin_write_reports_rows_changed():
    db = make_db(True)
    db._pool.conn.cur.rowcount = 1
    assert db.run("UPDATE courses SET coach_id = NULL WHERE id = 1") == [(1,)]


def test_admin_write_that_changed_nothing_raises_and_run_sql_says_so():
    db = make_db(True)  # FakeCursor.rowcount = 0: WHERE matched nothing or RLS filtered it
    with pytest.raises(NothingChangedError):
        db.run("UPDATE courses SET coach_id = NULL WHERE id = 999")
    assert run_sql(NothingChangedError("x")) == UNCHANGED
