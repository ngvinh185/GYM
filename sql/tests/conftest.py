"""Postgres tạm trong Docker cho test DB: dựng schema + mọi migration, mỗi test một transaction rollback.

Chạy từ thư mục gốc repo:
    backend\\.venv\\Scripts\\python.exe -m pytest sql/tests
"""

import json
import shutil
import subprocess
import time
import uuid
from pathlib import Path

import psycopg2
import pytest

ROOT = Path(__file__).resolve().parents[2]
IMAGE = "postgres:16-alpine"

# Thay cho những thứ Supabase có sẵn mà schema/migration dựa vào.
SUPABASE_STUB = """
create role anon nologin;
create role authenticated nologin;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'sub', '')::uuid
$$;
grant usage on schema auth to anon, authenticated;
create schema extensions;
create extension pgcrypto with schema extensions;
grant usage on schema extensions to anon, authenticated;
create publication supabase_realtime;
create table public.checkpoints (x int);
create table public.checkpoint_blobs (x int);
create table public.checkpoint_writes (x int);
create table public.checkpoint_migrations (x int);
create schema storage;
create table storage.buckets (
  id text primary key, name text not null, public boolean default false,
  file_size_limit bigint, allowed_mime_types text[]
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id),
  name text not null, owner uuid default auth.uid(), created_at timestamptz default now()
);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1]
$$;
grant usage on schema storage to anon, authenticated;
grant all on storage.objects to anon, authenticated;
grant select on storage.buckets to anon, authenticated;
grant usage on schema public to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
"""


def _docker(*args):
    return subprocess.run(["docker", *args], check=True, capture_output=True, text=True).stdout.strip()


@pytest.fixture(scope="session")
def pg_dsn():
    if not shutil.which("docker"):
        pytest.skip("Cần Docker để chạy test DB")
    try:
        cid = _docker("run", "-d", "--rm", "-e", "POSTGRES_PASSWORD=test", "-p", "127.0.0.1::5432", IMAGE)
    except subprocess.CalledProcessError as e:
        pytest.skip(f"Không chạy được container Postgres: {e.stderr.strip()}")
    try:
        port = _docker("port", cid, "5432/tcp").splitlines()[0].rsplit(":", 1)[1]
        dsn = f"host=127.0.0.1 port={port} user=postgres password=test dbname=postgres"
        deadline = time.time() + 60
        while True:
            try:
                conn = psycopg2.connect(dsn)
                break
            except psycopg2.OperationalError:
                if time.time() > deadline:
                    raise
                time.sleep(0.5)
        with conn, conn.cursor() as cur:
            cur.execute(SUPABASE_STUB)
            cur.execute((ROOT / "sql" / "database_setup.sql").read_text(encoding="utf-8"))
            for migration in sorted((ROOT / "sql" / "migrations").glob("*.sql")):
                cur.execute(migration.read_text(encoding="utf-8"))
        conn.close()
        yield dsn
    finally:
        subprocess.run(["docker", "rm", "-f", cid], capture_output=True)


class Db:
    """Một transaction cho cả test. `run(who, sql)` chạy dưới danh tính `who` (None = anon) trong savepoint."""

    def __init__(self, conn):
        self.conn = conn
        self.cur = conn.cursor()
        self.ids = {}

    def scalar(self, sql, params=()):
        self.cur.execute(sql, params)
        return self.cur.fetchone()[0]

    def user(self, name, role="user"):
        self.ids[name] = self.scalar(
            "insert into users (email, password_hash, full_name, role) values (%s, %s, %s, %s) returning id::text",
            (f"{name}-{uuid.uuid4().hex[:6]}@test.local", "$2b$04$" + "x" * 53, name, role),
        )
        return self.ids[name]

    def course(self, name, price=500000, max_students=20, coach=None, active=True):
        self.ids[name] = self.scalar(
            """insert into courses (course_name, price, duration_weeks, max_students, coach_id, is_active)
               values (%s, %s, 4, %s, %s, %s) returning id::text""",
            (name, price, max_students, self.ids.get(coach), active),
        )
        return self.ids[name]

    def run(self, who, sql, params=()):
        self.cur.execute("savepoint t")
        try:
            if who is None:
                self.cur.execute("set local role anon")
                claims = {"role": "anon"}
            else:
                self.cur.execute("set local role authenticated")
                claims = {"sub": self.ids[who], "role": "authenticated", "aud": "authenticated"}
            self.cur.execute("select set_config('request.jwt.claims', %s, true)", (json.dumps(claims),))
            self.cur.execute(sql, params)
            rows = self.cur.fetchall() if self.cur.description else self.cur.rowcount
            self.cur.execute("reset role")
            self.cur.execute("release savepoint t")
            return rows
        except psycopg2.Error:
            self.cur.execute("rollback to savepoint t")
            self.cur.execute("reset role")
            raise


@pytest.fixture
def db(pg_dsn):
    conn = psycopg2.connect(pg_dsn)
    try:
        yield Db(conn)
    finally:
        conn.rollback()
        conn.close()
