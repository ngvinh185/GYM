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


# ---------- Ticket 02: admin duyệt / từ chối, chuyển yêu cầu cũ ----------


def approve(db, who, app_id):
    return db.run(who, "select public.approve_coach_application(%s)", (app_id,))[0][0]


def reject(db, who, app_id, reason):
    return db.run(who, "select public.reject_coach_application(%s, %s)", (app_id, reason))[0][0]


def test_only_admin_approves_or_rejects(db):
    db.user("an")
    db.user("hlv", role="coach")
    app_id = apply(db, "an")
    for who in ("an", "hlv", None):
        raises_code(lambda: approve(db, who, app_id), "42501")
        raises_code(lambda: reject(db, who, app_id, "Thiếu chứng chỉ"), "42501")
    assert db.scalar("select status from coach_applications where id = %s", (app_id,)) == "pending"


def test_approving_makes_the_member_a_coach_with_the_application_details(db):
    db.user("an")
    db.user("admin", role="admin")
    db.cur.execute("update users set requested_role = 'coach' where id = %s", (db.ids["an"],))
    app_id = apply(db, "an", specialization="Boxing", years=5, certification="NASM")
    approve(db, "admin", app_id)
    assert db.scalar(
        "select status || '|' || reviewed_by::text || '|' || (reviewed_at is not null)::text from coach_applications where id = %s",
        (app_id,),
    ) == f"approved|{db.ids['admin']}|true"
    db.cur.execute(
        "select role::text, specialization, years_of_experience, certification, requested_role from users where id = %s",
        (db.ids["an"],),
    )
    assert db.cur.fetchone() == ("coach", "Boxing", 5, "NASM", None)


def test_rejecting_requires_a_reason_and_records_it(db):
    db.user("an")
    db.user("admin", role="admin")
    db.cur.execute("update users set requested_role = 'coach' where id = %s", (db.ids["an"],))
    app_id = apply(db, "an")
    for blank in (None, "", "   "):
        message = raises_code(lambda: reject(db, "admin", app_id, blank), "22023")
        assert "lý do" in message.lower()
    reject(db, "admin", app_id, "  Thiếu chứng chỉ  ")
    db.cur.execute(
        "select status, reject_reason, reviewed_by::text, reviewed_at is not null from coach_applications where id = %s", (app_id,)
    )
    assert db.cur.fetchone() == ("rejected", "Thiếu chứng chỉ", db.ids["admin"], True)
    assert db.scalar("select role::text || coalesce(requested_role, '-') from users where id = %s", (db.ids["an"],)) == "user-"


def test_an_application_that_is_no_longer_pending_cannot_be_reviewed_again(db):
    db.user("an")
    db.user("binh")
    db.user("admin", role="admin")
    approved = apply(db, "an")
    approve(db, "admin", approved)
    rejected = apply(db, "binh")
    reject(db, "admin", rejected, "Thiếu chứng chỉ")
    for app_id in (approved, rejected):
        raises_code(lambda: approve(db, "admin", app_id), "GH101")
        raises_code(lambda: reject(db, "admin", app_id, "Lý do khác"), "GH101")
    raises_code(lambda: approve(db, "admin", "00000000-0000-0000-0000-000000000000"), "GH101")


def test_member_can_apply_again_after_being_rejected(db):
    db.user("an")
    db.user("admin", role="admin")
    reject(db, "admin", apply(db, "an"), "Thiếu chứng chỉ")
    apply(db, "an", specialization="Pilates")
    assert db.run("an", "select specialization, status from coach_applications order by status") == [
        ("Pilates", "pending"),
        ("Yoga", "rejected"),
    ]


def rerun_migration(db):
    from conftest import ROOT

    db.cur.execute((ROOT / "sql" / "migrations" / "003_coach_cv.sql").read_text(encoding="utf-8"))


def test_legacy_coach_requests_become_one_pending_application_without_cv(db):
    db.user("cu")  # yêu cầu cũ có thông tin chuyên môn
    db.user("trong")  # yêu cầu cũ không có thông tin
    db.user("dang_cho")  # đã có đơn chờ
    db.user("hlv", role="coach")  # đã là HLV
    db.cur.execute(
        "update users set requested_role = 'coach', specialization = 'Gym', years_of_experience = 4, certification = 'ACE' where id = %s",
        (db.ids["cu"],),
    )
    for name in ("trong", "dang_cho", "hlv"):
        db.cur.execute("update users set requested_role = 'coach' where id = %s", (db.ids[name],))
    apply(db, "dang_cho")
    rerun_migration(db)
    rerun_migration(db)
    rows = db.scalar(
        """select json_agg(json_build_array(u.full_name, a.specialization, a.years_of_experience, a.certification, a.cv_path, a.status)
                           order by u.full_name)
             from coach_applications a join users u on u.id = a.user_id"""
    )
    assert rows == [
        ["cu", "Gym", 4, "ACE", None, "pending"],
        ["dang_cho", "Yoga", 3, "ACE", None, "pending"],
        ["trong", "Chưa cập nhật", 0, None, None, "pending"],
    ]
