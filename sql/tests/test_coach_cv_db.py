"""Đơn xin làm HLV kèm CV ở seam bảng/RPC/Storage của Postgres (docs/coach-cv/SPEC.md, ticket 01)."""

import psycopg2

from test_payment_db import raises_code


def apply(db, who, specialization="Yoga", years=3, certification="ACE", **extra):
    cols = ["user_id", "specialization", "years_of_experience", "certification", *extra]
    vals = [db.ids[who], specialization, years, certification, *extra.values()]
    sql = f"insert into coach_applications ({', '.join(cols)}) values ({', '.join(['%s'] * len(cols))}) returning id::text"
    return db.run(who, sql, vals)[0][0]


def test_member_submits_own_application_and_sees_it_pending(db):
    db.user("an")
    app_id = apply(db, "an")
    rows = db.run("an", "select id::text, specialization, years_of_experience, certification, status, cv_path from coach_applications")
    assert rows == [(app_id, "Yoga", 3, "ACE", "pending", None)]


def test_member_cannot_submit_for_someone_else(db):
    db.user("an")
    db.user("binh")
    raises_code(
        lambda: db.run("an", "insert into coach_applications (user_id, specialization, years_of_experience) values (%s, 'Yoga', 1)",
                       (db.ids["binh"],)),
        "42501",
    )


def test_member_cannot_set_status_review_fields_or_cv_path_on_insert(db):
    db.user("an")
    db.user("admin", role="admin")
    for extra in (
        {"status": "approved"},
        {"status": "rejected"},
        {"reject_reason": "x"},
        {"reviewed_by": db.ids["admin"]},
        {"reviewed_at": "2026-01-01"},
        {"cv_path": f"{db.ids['an']}/x.pdf"},
    ):
        raises_code(lambda: apply(db, "an", **extra), "42501")


def test_a_second_pending_application_is_blocked_but_one_after_a_decision_is_allowed(db):
    db.user("an")
    first = apply(db, "an")
    raises_code(lambda: apply(db, "an"), "23505")
    db.cur.execute("update coach_applications set status = 'rejected', reject_reason = 'Thiếu chứng chỉ' where id = %s", (first,))
    apply(db, "an")
    assert db.run("an", "select status from coach_applications order by created_at, status") == [("pending",), ("rejected",)]


def test_member_cannot_update_or_delete_own_application(db):
    db.user("an")
    app_id = apply(db, "an")
    assert db.run("an", "update coach_applications set status = 'approved' where id = %s", (app_id,)) == 0
    assert db.run("an", "update coach_applications set specialization = 'Boxing' where id = %s", (app_id,)) == 0
    assert db.run("an", "delete from coach_applications where id = %s", (app_id,)) == 0
    assert db.scalar("select status || specialization from coach_applications where id = %s", (app_id,)) == "pendingYoga"


def test_members_see_only_their_own_applications_and_admin_sees_all(db):
    db.user("an")
    db.user("binh")
    db.user("admin", role="admin")
    apply(db, "an")
    apply(db, "binh")
    assert db.run("an", "select user_id::text from coach_applications") == [(db.ids["an"],)]
    assert len(db.run("admin", "select 1 from coach_applications")) == 2
    assert db.run(None, "select 1 from coach_applications") == []


def stored_file(db, name):
    db.cur.execute("insert into storage.objects (bucket_id, name) values ('coach-cvs', %s)", (name,))


def attach(db, who, app_id, path):
    return db.run(who, "select public.attach_coach_cv(%s, %s)", (app_id, path))


def test_owner_attaches_the_uploaded_cv_to_a_pending_application(db):
    db.user("an")
    app_id = apply(db, "an")
    path = f"{db.ids['an']}/{app_id}.pdf"
    stored_file(db, path)
    attach(db, "an", app_id, path)
    assert db.run("an", "select cv_path from coach_applications") == [(path,)]


def test_attach_refuses_a_path_outside_the_owners_folder_or_for_another_application(db):
    db.user("an")
    db.user("binh")
    app_id = apply(db, "an")
    other_id = apply(db, "binh")
    for path in (
        f"{db.ids['binh']}/{app_id}.pdf",
        f"{db.ids['an']}/{other_id}.pdf",
        f"{db.ids['an']}/{app_id}.png",
        f"{db.ids['an']}/x/{app_id}.pdf",
        None,
    ):
        if path:
            stored_file(db, path)
        message = raises_code(lambda: attach(db, "an", app_id, path), "GH102")
        assert "đường dẫn" in message.lower()
    assert db.scalar("select cv_path from coach_applications where id = %s", (app_id,)) is None


def test_attach_refuses_a_file_that_was_not_uploaded(db):
    db.user("an")
    app_id = apply(db, "an")
    raises_code(lambda: attach(db, "an", app_id, f"{db.ids['an']}/{app_id}.pdf"), "GH103")


def test_only_the_owner_can_attach_a_cv(db):
    db.user("an")
    db.user("binh")
    app_id = apply(db, "an")
    path = f"{db.ids['an']}/{app_id}.pdf"
    stored_file(db, path)
    raises_code(lambda: attach(db, "binh", app_id, path), "42501")
    raises_code(lambda: attach(db, None, app_id, path), "42501")
    raises_code(lambda: attach(db, "an", "00000000-0000-0000-0000-000000000000", path), "42501")


def test_attach_refuses_an_application_that_is_no_longer_pending(db):
    db.user("an")
    app_id = apply(db, "an")
    path = f"{db.ids['an']}/{app_id}.pdf"
    stored_file(db, path)
    db.cur.execute("update coach_applications set status = 'rejected', reject_reason = 'x' where id = %s", (app_id,))
    raises_code(lambda: attach(db, "an", app_id, path), "GH101")


def upload(db, who, name, bucket="coach-cvs"):
    return db.run(who, "insert into storage.objects (bucket_id, name) values (%s, %s)", (bucket, name))


def visible_files(db, who):
    return [n for (n,) in db.run(who, "select name from storage.objects where bucket_id = 'coach-cvs' order by name")]


def test_member_uploads_only_into_own_folder(db):
    db.user("an")
    db.user("binh")
    assert upload(db, "an", f"{db.ids['an']}/cv.pdf") == 1
    raises_code(lambda: upload(db, "an", f"{db.ids['binh']}/cv.pdf"), "42501")
    raises_code(lambda: upload(db, "an", "cv.pdf"), "42501")
    raises_code(lambda: upload(db, None, f"{db.ids['an']}/cv2.pdf"), "42501")


def test_cvs_are_readable_by_their_owner_and_admin_only(db):
    db.user("an")
    db.user("binh")
    db.user("admin", role="admin")
    upload(db, "an", f"{db.ids['an']}/cv.pdf")
    assert visible_files(db, "an") == [f"{db.ids['an']}/cv.pdf"]
    assert visible_files(db, "binh") == []
    assert visible_files(db, None) == []
    assert visible_files(db, "admin") == [f"{db.ids['an']}/cv.pdf"]


def test_members_cannot_overwrite_or_delete_a_cv(db):
    db.user("an")
    upload(db, "an", f"{db.ids['an']}/cv.pdf")
    assert db.run("an", "update storage.objects set name = name || '.bak'") == 0
    assert db.run("an", "delete from storage.objects") == 0


def test_applications_are_published_to_realtime(db):
    assert db.scalar(
        "select count(*) from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'coach_applications'"
    ) == 1


def test_the_migration_can_be_run_again_and_keeps_data(db):
    from conftest import ROOT

    db.user("an")
    apply(db, "an")
    db.cur.execute((ROOT / "sql" / "migrations" / "003_coach_cv.sql").read_text(encoding="utf-8"))
    assert db.scalar("select count(*) from coach_applications") == 1
    assert db.scalar("select file_size_limit from storage.buckets where id = 'coach-cvs'") == 5242880
    test_applications_are_published_to_realtime(db)
