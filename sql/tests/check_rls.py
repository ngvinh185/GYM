"""Kiểm tra ma trận quyền của sql/migrations/001_rls_realtime.sql trên DB THẬT.

Áp migration trong MỘT transaction, tạo vài dòng mẫu, chạy từng kiểm tra dưới danh tính
anon / user / coach / admin thật (SET LOCAL ROLE + request.jwt.claims), rồi ROLLBACK.
Không bao giờ COMMIT: mọi thay đổi (kể cả migration) biến mất khi script kết thúc.

Chạy từ thư mục gốc repo:
    backend\\.venv\\Scripts\\python.exe sql\\tests\\check_rls.py
"""

import json
import sys
from contextlib import contextmanager
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend" / "src"))

import bcrypt  # noqa: E402
import psycopg2  # noqa: E402

from student_assitant.config import DB_CONFIG  # noqa: E402

MIGRATIONS = sorted((ROOT / "sql" / "migrations").glob("*.sql"))
REALTIME_TABLES = {"courses", "schedules", "class_enrollments", "course_lessons", "lesson_plans"}
RLS_TABLES = REALTIME_TABLES | {"users"}
DENIED = "DENIED"  # lỗi quyền 42501: thiếu grant, vi phạm policy, hoặc trigger/function chặn

results: list[tuple[str, str, object, object, bool]] = []


def act_as(cur, user_id):
    """Đóng vai PostgREST: anon khi user_id là None, ngược lại authenticated với sub = user_id."""
    if user_id is None:
        cur.execute("set local role anon")
        claims = {"role": "anon"}
    else:
        cur.execute("set local role authenticated")
        claims = {"sub": user_id, "role": "authenticated", "aud": "authenticated"}
    cur.execute("select set_config('request.jwt.claims', %s, true)", (json.dumps(claims),))


@contextmanager
def savepoint(cur):
    """Mọi thứ bên trong (kể cả SET LOCAL ROLE và dữ liệu ghi) bị hoàn tác khi ra khỏi khối."""
    cur.execute("savepoint chk")
    try:
        yield
    finally:
        cur.execute("rollback to savepoint chk")


def outcome(cur, sql, params=()):
    """Số dòng (SELECT) hoặc rowcount (ghi), DENIED khi lỗi quyền, chuỗi lỗi khi lỗi khác."""
    try:
        cur.execute(sql, params)
        return cur.fetchall() if cur.description else cur.rowcount
    except psycopg2.Error as e:
        return DENIED if e.pgcode == "42501" else f"lỗi {e.pgcode}: {e.diag.message_primary}"


def record(label, who, expect, got):
    if callable(expect):
        ok = isinstance(got, list) and bool(expect(got))
        expect_txt = getattr(expect, "__doc__", None) or "điều kiện"
    else:
        ok = (len(got) if isinstance(got, list) and isinstance(expect, int) else got) == expect
        expect_txt = expect
    shown = f"{len(got)} dòng" if isinstance(got, list) else got
    results.append((who, label, expect_txt, shown, ok))


def check(cur, ids, who, label, sql, params=(), expect=0):
    with savepoint(cur):
        act_as(cur, ids[who])
        record(label, who, expect, outcome(cur, sql, params))


def described(text, fn):
    fn.__doc__ = text
    return fn


def scalar(cur, sql, params=()):
    cur.execute(sql, params)
    return cur.fetchone()[0]


def id_set(cur, sql):
    cur.execute(sql)
    return {r[0] for r in cur.fetchall()}


def setup_fixtures(cur):
    """Diễn viên là tài khoản thật; dòng 'người lạ', coach thứ hai, khóa inactive là dữ liệu tạm."""
    dummy_hash = bcrypt.hashpw(b"rls-check", bcrypt.gensalt(4)).decode()
    ids = {"anon": None}
    ids["admin"] = scalar(cur, "select id::text from users where role = 'admin' and is_active order by created_at limit 1")
    ids["coach"] = scalar(cur, """select c.coach_id::text from courses c join users u on u.id = c.coach_id
                                  where u.role = 'coach' and u.is_active group by 1 order by count(*) desc limit 1""")
    ids["user"] = scalar(cur, """select e.user_id::text from class_enrollments e
                                 join courses c on c.id = e.course_id join users u on u.id = e.user_id
                                 where c.coach_id = %s and u.role = 'user' and u.is_active and e.status = 'active'
                                 limit 1""", (ids["coach"],))

    def new_user(email, role, active=True):
        return scalar(cur, """insert into users (email, password_hash, full_name, role, is_active)
                              values (%s, %s, %s, %s, %s) returning id::text""",
                      (email, dummy_hash, email.split("@")[0], role, active))

    def new_course(name, coach_id, active):
        return scalar(cur, """insert into courses (course_name, price, duration_weeks, coach_id, is_active)
                              values (%s, 1, 1, %s, %s) returning id::text""", (name, coach_id, active))

    ids["stranger"] = new_user("rls-stranger@check.local", "user")
    ids["coach2"] = new_user("rls-coach2@check.local", "coach")
    ids["locked_admin"] = new_user("rls-locked-admin@check.local", "admin", active=False)
    ids["course_x"] = new_course("RLS inactive (coach)", ids["coach"], False)
    ids["course_y"] = new_course("RLS active (coach2)", ids["coach2"], True)
    cur.execute("insert into course_lessons (course_id, lesson_order, title, content) values (%s, 1, 'x', 'x')",
                (ids["course_x"],))
    ids["course_free"] = scalar(cur, """select id::text from courses where is_active and id not in
                                        (select course_id from class_enrollments where user_id = %s)
                                        order by created_at limit 1""", (ids["user"],))
    return ids


def matrix_checks(cur, ids):
    u, s, co, co2 = ids["user"], ids["stranger"], ids["coach"], ids["coach2"]
    truth = {
        "active_courses": scalar(cur, "select count(*) from courses where is_active"),
        "all_courses": scalar(cur, "select count(*) from courses"),
        "coach_courses": scalar(cur, "select count(*) from courses where coach_id = %s", (co,)),
        "visible_schedules": scalar(cur, """select count(*) from schedules s join courses c on c.id = s.course_id
                                            where c.is_active"""),
        "visible_lessons": scalar(cur, """select count(*) from course_lessons l join courses c on c.id = l.course_id
                                          where c.is_active"""),
        "active_coaches": id_set(cur, "select id::text from users where role = 'coach' and is_active"),
        "all_users": scalar(cur, "select count(*) from users"),
        "user_enrollments": scalar(cur, "select count(*) from class_enrollments where user_id = %s", (u,)),
        "user_in_coach": scalar(cur, """select count(*) from class_enrollments e join courses c on c.id = e.course_id
                                        where e.user_id = %s and c.coach_id = %s""", (u, co)),
        "coach_enrollments": scalar(cur, """select count(*) from class_enrollments e join courses c on c.id = e.course_id
                                            where c.coach_id = %s""", (co,)),
        "all_enrollments": scalar(cur, "select count(*) from class_enrollments"),
        "coach_plans": scalar(cur, "select count(*) from lesson_plans where coach_id = %s", (co,)),
        "all_plans": scalar(cur, "select count(*) from lesson_plans"),
        "free_count": scalar(cur, "select current_students from courses where id = %s", (ids["course_free"],)),
    }
    t = truth
    new_course_sql = "insert into courses (course_name, price, duration_weeks, coach_id) values ('rls', 1, 1, %s)"
    new_sched_sql = """insert into schedules (course_id, coach_id, title, day_of_week, start_time, end_time)
                       values (%s, %s, 'rls', 1, '08:00', '09:00')"""
    C = [
        # ---- anon ----
        ("anon", "đọc courses: chỉ khóa active", "select is_active from courses",
         (), described(f"{t['active_courses']} dòng, đều active",
                       lambda r: len(r) == t["active_courses"] and all(x[0] for x in r))),
        ("anon", "không thấy khóa inactive", "select id from courses where id = %s", (ids["course_x"],), 0),
        ("anon", "đọc schedules của khóa active", "select id from schedules", (), t["visible_schedules"]),
        ("anon", "đọc course_lessons (trước đây rỗng)", "select id from course_lessons", (), t["visible_lessons"]),
        ("anon", "users: chỉ coach active, cột công khai", "select id::text, full_name, avatar_url from users", (),
         described("= tập coach active", lambda r: {x[0] for x in r} == t["active_coaches"])),
        ("anon", "users.email", "select email from users", (), DENIED),
        ("anon", "users.password_hash", "select password_hash from users", (), DENIED),
        ("anon", "class_enrollments", "select id from class_enrollments", (), 0),
        ("anon", "lesson_plans", "select id from lesson_plans", (), 0),
        ("anon", "insert courses", new_course_sql, (co,), DENIED),
        ("anon", "update courses", "update courses set price = price", (), 0),
        ("anon", "delete schedules", "delete from schedules", (), 0),
        ("anon", "insert users", "insert into users (email, password_hash, full_name) values ('a@b.c', 'x', 'x')",
         (), DENIED),
        ("anon", "đọc checkpoints", "select 1 from checkpoints limit 1", (), DENIED),
        ("anon", "đọc view v_course_details", "select 1 from v_course_details limit 1", (), DENIED),
        ("anon", "rpc admin_reset_user_password", "select admin_reset_user_password(%s, 'matkhau123')", (s,),
         DENIED),
        # ---- user ----
        ("user", "đọc hồ sơ mình (có email)", "select email from users where id = %s", (u,), 1),
        ("user", "đọc hồ sơ người khác", "select id from users where id = %s", (s,), 0),
        ("user", "users thấy được = mình + coach active", "select id::text from users", (),
         described("= mình + coach active", lambda r: {x[0] for x in r} == t["active_coaches"] | {u})),
        ("user", "users.password_hash", "select password_hash from users", (), DENIED),
        ("user", "to_json(users) lách cột", "select to_json(x) from users x", (), DENIED),
        ("user", "enrollments: chỉ của mình", "select user_id::text from class_enrollments", (),
         described(f"{t['user_enrollments']} dòng của mình",
                   lambda r: len(r) == t["user_enrollments"] and all(x[0] == u for x in r))),
        ("user", "tạo đơn qua create_payment (chưa tính sĩ số)",
         "select create_payment(array[%s]::uuid[], 'transfer');"
         " select current_students from courses where id = %s", (ids["course_free"], ids["course_free"]),
         described(f"current_students = {t['free_count']}", lambda r: r[0][0] == t["free_count"])),
        ("user", "tự chèn enrollment của mình",
         "insert into class_enrollments (user_id, course_id, status) values (%s, %s, 'active')",
         (u, ids["course_free"]), DENIED),
        ("user", "đăng ký hộ người khác",
         "insert into class_enrollments (user_id, course_id, status) values (%s, %s, 'active')",
         (s, ids["course_free"]), DENIED),
        ("user", "sửa enrollment của mình", "update class_enrollments set notes = 'rls' where user_id = %s", (u,),
         DENIED),
        ("user", "tự đánh dấu đã thanh toán",
         "update class_enrollments set payment_status = 'paid' where user_id = %s", (u,), DENIED),
        ("user", "sửa enrollment người khác", "update class_enrollments set notes = 'rls' where user_id <> %s",
         (u,), 0),
        ("user", "xóa enrollment của mình", "delete from class_enrollments where user_id = %s", (u,), 0),
        ("user", "sửa hồ sơ mình", "update users set full_name = full_name, phone = phone where id = %s", (u,), 1),
        ("user", "tự nâng role admin", "update users set role = 'admin' where id = %s", (u,), DENIED),
        ("user", "tự đặt requested_role", "update users set requested_role = 'coach' where id = %s", (u,), DENIED),
        ("user", "đổi email", "update users set email = 'x@y.z' where id = %s", (u,), DENIED),
        ("user", "sửa hồ sơ người khác", "update users set full_name = 'x' where id = %s", (s,), 0),
        ("user", "xóa user khác", "delete from users where id = %s", (s,), 0),
        ("user", "sửa courses", "update courses set price = price", (), 0),
        ("user", "tạo course", new_course_sql, (u,), DENIED),
        ("user", "lesson_plans", "select id from lesson_plans", (), 0),
        ("user", "thêm course_lessons",
         "insert into course_lessons (course_id, lesson_order, title, content) values (%s, 9, 'x', 'x')",
         (ids["course_free"],), DENIED),
        ("user", "rpc admin_reset_user_password", "select admin_reset_user_password(%s, 'matkhau123')", (s,),
         DENIED),
        # ---- coach ----
        ("coach", "đọc học viên (email, phone)", "select email, phone from users where id = %s", (u,), 1),
        ("coach", "không đọc user ngoài lớp", "select id from users where id = %s", (s,), 0),
        ("coach", "enrollments của khóa mình", "select id from class_enrollments", (), t["coach_enrollments"]),
        ("coach", "đổi trạng thái học viên",
         "update class_enrollments set status = 'cancelled' where user_id = %s"
         " and course_id in (select id from courses where coach_id = %s)", (u, co), t["user_in_coach"]),
        ("coach", "tạo course của mình", new_course_sql, (co,), 1),
        ("coach", "tạo course gán coach khác", new_course_sql, (co2,), DENIED),
        ("coach", "sửa course của mình", "update courses set price = price where coach_id = %s", (co,),
         t["coach_courses"]),
        ("coach", "sửa course coach khác", "update courses set price = price where id = %s", (ids["course_y"],), 0),
        ("coach", "chuyển course sang coach khác", "update courses set coach_id = %s where id = %s",
         (co2, ids["course_x"]), DENIED),
        ("coach", "xóa course của mình", "delete from courses where id = %s", (ids["course_x"],), 0),
        ("coach", "thấy khóa inactive của mình", "select id from courses where id = %s", (ids["course_x"],), 1),
        ("coach", "thêm bài học khóa mình",
         "insert into course_lessons (course_id, lesson_order, title, content) values (%s, 9, 'x', 'x')",
         (ids["course_x"],), 1),
        ("coach", "thêm bài học khóa coach khác",
         "insert into course_lessons (course_id, lesson_order, title, content) values (%s, 9, 'x', 'x')",
         (ids["course_y"],), DENIED),
        ("coach", "lesson_plans: chỉ của mình", "select coach_id::text from lesson_plans", (),
         described(f"{t['coach_plans']} dòng của mình",
                   lambda r: len(r) == t["coach_plans"] and all(x[0] == co for x in r))),
        ("coach", "tạo schedules", new_sched_sql, (ids["course_x"], co), DENIED),
        ("coach", "users.password_hash", "select password_hash from users", (), DENIED),
        ("coach", "tự đổi role", "update users set role = 'admin' where id = %s", (co,), DENIED),
        # ---- admin ----
        ("admin", "đọc mọi users", "select id from users", (), t["all_users"]),
        ("admin", "users.password_hash", "select password_hash from users", (), DENIED),
        ("admin", "duyệt coach (role, requested_role)",
         "update users set role = 'coach', requested_role = null where id = %s", (s,), 1),
        ("admin", "khóa tài khoản", "update users set is_active = false where id = %s", (s,), 1),
        ("admin", "xóa user", "delete from users where id = %s", (s,), 1),
        ("admin", "đọc mọi courses", "select id from courses", (), t["all_courses"]),
        ("admin", "xóa course", "delete from courses where id = %s", (ids["course_x"],), 1),
        ("admin", "tạo schedules", new_sched_sql, (ids["course_x"], co), 1),
        ("admin", "mọi enrollments", "select id from class_enrollments", (), t["all_enrollments"]),
        ("admin", "mọi lesson_plans", "select id from lesson_plans", (), t["all_plans"]),
        ("admin", "đọc view v_course_details", "select 1 from v_course_details limit 1", (), DENIED),
        # ---- tài khoản bị khóa: mất quyền admin ngay, không chờ token hết hạn ----
        ("locked_admin", "admin bị khóa: users", "select id::text from users", (),
         described("= tập coach active", lambda r: {x[0] for x in r} == t["active_coaches"])),
    ]
    for who, label, sql, params, expect in C:
        check(cur, ids, who, label, sql, params, expect)


def admin_reset_check(cur, ids):
    with savepoint(cur):
        act_as(cur, ids["admin"])
        got = outcome(cur, "select admin_reset_user_password(%s, 'matkhau123')", (ids["stranger"],))
        ok = isinstance(got, list)
        if ok:
            cur.execute("reset role")
            stored = scalar(cur, "select password_hash from users where id = %s", (ids["stranger"],))
            ok = bcrypt.checkpw(b"matkhau123", stored.encode())
        results.append(("admin", "rpc reset password -> bcrypt", "hash khớp", "hash khớp" if ok else got, ok))


class SavepointConn:
    """Connection cho Database của chat agent: commit/rollback của nó chỉ là rollback về savepoint,
    nên agent chạy thật (kiểm tra SQL + đổi danh tính + thực thi) mà không ghi gì xuống DB."""
    closed = False

    def __init__(self, conn):
        self._conn = conn

    def set_session(self, **_):
        pass

    def cursor(self):
        cur = self._conn.cursor()
        cur.execute("savepoint agent")
        return cur

    def commit(self):
        self._conn.cursor().execute("rollback to savepoint agent")

    rollback = commit


class OnePool:
    def __init__(self, conn):
        self.conn = SavepointConn(conn)

    def getconn(self):
        return self.conn

    def putconn(self, conn, close=False):
        pass


def agent_checks(conn, ids):
    """Gọi thẳng tool run_sql của chat agent (không gọi LLM) dưới danh tính user/coach/admin thật."""
    from student_assitant.config import Settings
    from student_assitant.database.database import Database
    from student_assitant.tools.sql_tools import EMPTY, NO_ACCESS, get_sql_tool

    total_users = scalar(conn.cursor(), "select count(*) from users")
    s = ids["stranger"]
    blocked_select = "Chỉ cho phép câu lệnh SELECT."
    cases = [
        ("user", "email người khác", f"SELECT email FROM users WHERE id = '{s}'", EMPTY),
        ("user", "password_hash qua to_json", "SELECT to_json(u) FROM users u", NO_ACCESS),
        ("user", "hồ sơ của mình", f"SELECT email FROM users WHERE id = '{ids['user']}'", 1),
        ("user", "UPDATE hàng người khác", f"UPDATE users SET full_name = 'x' WHERE id = '{s}'", blocked_select),
        ("user", "query_to_xml lách kiểm tra", "SELECT query_to_xml('select 1', true, true, '')",
         "Không cho phép hàm: query_to_xml"),
        ("coach", "email người ngoài lớp", f"SELECT email FROM users WHERE id = '{s}'", EMPTY),
        ("coach", "password_hash qua to_json", "SELECT to_json(u) FROM users u", NO_ACCESS),
        ("coach", "hồ sơ của mình", f"SELECT email FROM users WHERE id = '{ids['coach']}'", 1),
        ("coach", "UPDATE hàng người khác", f"UPDATE users SET full_name = 'x' WHERE id = '{s}'", blocked_select),
        ("admin", "password_hash", "SELECT password_hash FROM users", NO_ACCESS),
        ("admin", "hồ sơ của mình", f"SELECT email FROM users WHERE id = '{ids['admin']}'", 1),
        ("admin", "đọc toàn bộ users", "SELECT count(*) FROM users", [(total_users,)]),
        ("admin", "UPDATE người khác (matrix cho phép)", f"UPDATE users SET full_name = 'x' WHERE id = '{s}'",
         [(1,)]),
        ("admin", "UPDATE password_hash", f"UPDATE users SET password_hash = 'x' WHERE id = '{s}'", NO_ACCESS),
        ("admin", "RESET ROLE để thoát RLS", "RESET ROLE; SELECT password_hash FROM users",
         "Chỉ cho phép SELECT, INSERT, UPDATE, DELETE."),
    ]
    settings = Settings.from_env().db
    for who, label, script, expect in cases:
        db = Database(settings, user_id=ids[who], is_admin=(who == "admin"))
        db._pool = OnePool(conn)
        run_sql = {t.name: t for t in get_sql_tool(db)}["run_sql"]
        got = run_sql.invoke({"script": script})
        if isinstance(expect, int):
            ok, shown = isinstance(got, list) and len(got) == expect, got if isinstance(got, str) else f"{len(got)} dòng"
        else:
            ok, shown = got == expect, got
        results.append((f"agent:{who}", label, str(expect)[:28], str(shown)[:40], ok))


def global_checks(cur):
    cur.execute("select tablename from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public'")
    pub = {r[0] for r in cur.fetchall()}
    results.append(("-", "publication supabase_realtime", "5 bảng, không users", sorted(pub),
                    REALTIME_TABLES <= pub and "users" not in pub))
    cur.execute("select relname from pg_class where relnamespace = 'public'::regnamespace and relrowsecurity")
    rls = {r[0] for r in cur.fetchall()}
    results.append(("-", "RLS bật", "6 bảng", f"{len(RLS_TABLES & rls)}/6", RLS_TABLES <= rls))


def print_table():
    w = max(len(r[1]) for r in results)
    print(f"{'vai trò':<13} {'kiểm tra':<{w}}  {'kỳ vọng':<28} {'thực tế':<20} kết quả")
    for who, label, expect, got, ok in results:
        print(f"{who:<13} {label:<{w}}  {str(expect):<28} {str(got):<20} {'PASS' if ok else 'FAIL'}")
    failed = sum(not r[4] for r in results)
    print(f"\n{len(results) - failed}/{len(results)} PASS")
    return failed


def main():
    conn = psycopg2.connect(**DB_CONFIG)
    try:
        cur = conn.cursor()
        for migration in MIGRATIONS:
            cur.execute(migration.read_text(encoding="utf-8"))
        ids = setup_fixtures(cur)
        matrix_checks(cur, ids)
        admin_reset_check(cur, ids)
        global_checks(cur)
        agent_checks(conn, ids)
    finally:
        conn.rollback()  # luôn hoàn tác: migration, dữ liệu mẫu, mọi thao tác ghi
        conn.close()
    return print_table()


if __name__ == "__main__":
    sys.exit(1 if main() else 0)
