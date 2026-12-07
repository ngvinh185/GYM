"""Hành vi thanh toán VietQR ở seam RPC/bảng của Postgres (docs/payment/SPEC.md)."""

import json
import re

import psycopg2


def create_payment(db, who, course_names, method="transfer"):
    ids = [db.ids[n] for n in course_names]
    (result,) = db.run(who, "select public.create_payment(%s::uuid[], %s)", (ids, method))[0]
    return result if isinstance(result, dict) else json.loads(result)


def my_enrollments(db, who):
    return db.run(
        who,
        """select c.course_name, e.status::text, e.payment_status, e.payment_method,
                  e.payment_amount::int, e.payment_ref
             from class_enrollments e join courses c on c.id = e.course_id order by c.course_name""",
    )


def test_transfer_for_one_course_creates_a_pending_order_priced_by_the_db(db):
    db.user("an")
    db.course("yoga", price=450000)
    payment = create_payment(db, "an", ["yoga"])
    assert re.fullmatch(r"GH[A-Z0-9]{8}", payment["ref"])
    assert payment["total"] == 450000
    assert payment["method"] == "transfer"
    assert my_enrollments(db, "an") == [("yoga", "pending", "pending", "transfer", 450000, payment["ref"])]


def raises_code(fn, code):
    try:
        fn()
    except psycopg2.Error as e:
        assert e.pgcode == code, f"{e.pgcode}: {e.diag.message_primary}"
        return e.diag.message_primary
    raise AssertionError(f"expected SQLSTATE {code}")


def test_paying_again_for_a_pending_course_returns_the_same_order(db):
    db.user("an")
    db.course("yoga", price=450000)
    first = create_payment(db, "an", ["yoga"])
    again = create_payment(db, "an", ["yoga"])
    assert again == first
    assert len(my_enrollments(db, "an")) == 1


def test_reopening_a_pending_order_after_a_price_change_charges_the_current_price(db):
    db.user("an")
    db.course("yoga", price=5000)
    first = create_payment(db, "an", ["yoga"])
    db.scalar("update courses set price = 10000 where id = %s returning id", (db.ids["yoga"],))
    again = create_payment(db, "an", ["yoga"])
    assert again == {"ref": first["ref"], "total": 10000, "method": "transfer"}
    assert my_enrollments(db, "an") == [("yoga", "pending", "pending", "transfer", 10000, first["ref"])]


def test_a_cancelled_course_reopens_as_a_new_pending_order(db):
    db.user("an")
    db.course("yoga", price=450000)
    first = create_payment(db, "an", ["yoga"])
    db.run("an", "update class_enrollments set status = 'cancelled'")
    second = create_payment(db, "an", ["yoga"])
    assert second["ref"] != first["ref"]
    assert my_enrollments(db, "an") == [("yoga", "pending", "pending", "transfer", 450000, second["ref"])]


def test_a_course_already_being_studied_is_refused(db):
    db.user("an")
    db.course("yoga")
    db.cur.execute(
        "insert into class_enrollments (user_id, course_id, status, payment_status) values (%s, %s, 'active', 'paid')",
        (db.ids["an"], db.ids["yoga"]),
    )
    message = raises_code(lambda: create_payment(db, "an", ["yoga"]), "GH001")
    assert "yoga" in message


def test_closed_or_unknown_courses_and_bad_input_are_refused(db):
    db.user("an")
    db.course("closed", active=False)
    db.ids["ghost"] = "00000000-0000-0000-0000-000000000000"
    raises_code(lambda: create_payment(db, "an", ["closed"]), "GH002")
    raises_code(lambda: create_payment(db, "an", ["ghost"]), "GH002")
    raises_code(lambda: create_payment(db, "an", []), "22023")
    db.course("yoga")
    raises_code(lambda: create_payment(db, "an", ["yoga"], method="card"), "22023")
    raises_code(lambda: db.run(None, "select public.create_payment(%s::uuid[], 'cash')", ([db.ids["yoga"]],)), "42501")


def test_a_cart_becomes_one_order_with_one_code_and_the_summed_price(db):
    db.user("an")
    db.course("yoga", price=450000)
    db.course("boxing", price=600000)
    order = create_payment(db, "an", ["yoga", "boxing", "yoga"])
    assert order["total"] == 1050000
    assert {row[5] for row in my_enrollments(db, "an")} == {order["ref"]}


def test_a_cart_with_a_course_already_studied_creates_nothing(db):
    db.user("an")
    db.course("yoga")
    db.course("boxing")
    db.cur.execute(
        "insert into class_enrollments (user_id, course_id, status, payment_status) values (%s, %s, 'active', 'paid')",
        (db.ids["an"], db.ids["boxing"]),
    )
    raises_code(lambda: create_payment(db, "an", ["yoga", "boxing"]), "GH001")
    assert [row[0] for row in my_enrollments(db, "an")] == ["boxing"]


def test_paying_now_for_one_course_of_a_pending_cart_returns_the_whole_cart_order(db):
    db.user("an")
    db.course("yoga", price=450000)
    db.course("boxing", price=600000)
    cart = create_payment(db, "an", ["yoga", "boxing"])
    again = create_payment(db, "an", ["yoga"], method="cash")
    assert again == {"ref": cart["ref"], "total": 1050000, "method": "cash"}


def test_a_cart_mixing_a_pending_order_with_new_courses_is_refused(db):
    db.user("an")
    db.course("yoga")
    db.course("boxing")
    create_payment(db, "an", ["yoga"])
    raises_code(lambda: create_payment(db, "an", ["yoga", "boxing"]), "GH005")


def test_cash_at_the_counter_is_a_pending_order_too(db):
    db.user("an")
    db.course("yoga", price=450000)
    order = create_payment(db, "an", ["yoga"], method="cash")
    assert my_enrollments(db, "an") == [("yoga", "pending", "pending", "cash", 450000, order["ref"])]


def test_two_members_never_share_an_order_code(db):
    db.user("an")
    db.user("binh")
    db.course("yoga")
    assert create_payment(db, "an", ["yoga"])["ref"] != create_payment(db, "binh", ["yoga"])["ref"]


def confirm(db, who, ref):
    (result,) = db.run(who, "select public.confirm_payment(%s)", (ref,))[0]
    return result if isinstance(result, dict) else json.loads(result)


def test_admin_confirming_an_order_activates_every_course_in_it(db):
    db.user("boss", role="admin")
    db.user("an")
    db.course("yoga", price=450000)
    db.course("boxing", price=600000)
    order = create_payment(db, "an", ["yoga", "boxing"])
    assert confirm(db, "boss", order["ref"]) == {"ref": order["ref"], "confirmed": 2}
    rows = db.run("an", "select status::text, payment_status, payment_date is not null from class_enrollments")
    assert rows == [("active", "paid", True), ("active", "paid", True)]
    seats = db.run(
        "an", "select current_students from courses where id = any(%s::uuid[])", ([db.ids["yoga"], db.ids["boxing"]],)
    )
    assert seats == [(1,), (1,)]


def test_only_admin_can_confirm_and_only_a_pending_order(db):
    db.user("boss", role="admin")
    db.user("hlv", role="coach")
    db.user("an")
    db.course("yoga", coach="hlv")
    order = create_payment(db, "an", ["yoga"])
    raises_code(lambda: confirm(db, "an", order["ref"]), "42501")
    raises_code(lambda: confirm(db, "hlv", order["ref"]), "42501")
    raises_code(lambda: confirm(db, "boss", "GHNOTEXIST"), "GH003")
    confirm(db, "boss", order["ref"])
    raises_code(lambda: confirm(db, "boss", order["ref"]), "GH003")


def test_confirming_into_a_full_course_changes_nothing(db):
    db.user("boss", role="admin")
    db.user("an")
    db.user("binh")
    db.course("yoga", max_students=1)
    db.course("boxing")
    first = create_payment(db, "an", ["yoga"])
    second = create_payment(db, "binh", ["yoga", "boxing"])
    confirm(db, "boss", first["ref"])
    message = raises_code(lambda: confirm(db, "boss", second["ref"]), "GH004")
    assert "yoga" in message
    assert db.run("binh", "select status::text from class_enrollments") == [("pending",), ("pending",)]


def test_member_cannot_insert_an_enrollment_directly(db):
    db.user("an")
    db.course("yoga")
    raises_code(
        lambda: db.run(
            "an",
            """insert into class_enrollments (user_id, course_id, status, payment_status)
               values (%s, %s, 'active', 'paid')""",
            (db.ids["an"], db.ids["yoga"]),
        ),
        "42501",
    )


def test_member_cannot_mark_own_order_paid_or_active(db):
    db.user("an")
    db.course("yoga")
    create_payment(db, "an", ["yoga"])
    for change in ("payment_status = 'paid'", "status = 'active'", "payment_amount = 1", "payment_ref = 'GHAAAAAAAA'"):
        raises_code(lambda: db.run("an", f"update class_enrollments set {change}"), "42501")


def test_member_can_still_cancel_own_order(db):
    db.user("an")
    db.course("yoga")
    create_payment(db, "an", ["yoga"])
    db.run("an", "update class_enrollments set status = 'cancelled', updated_at = now()")
    assert my_enrollments(db, "an")[0][1] == "cancelled"


def test_coach_can_still_remove_a_student(db):
    db.user("hlv", role="coach")
    db.user("an")
    db.course("yoga", coach="hlv")
    create_payment(db, "an", ["yoga"])
    assert db.run("hlv", "update class_enrollments set status = 'cancelled'") == 1


def test_the_migration_can_be_run_again(db):
    from conftest import ROOT

    db.cur.execute((ROOT / "sql" / "migrations" / "002_vietqr_payment.sql").read_text(encoding="utf-8"))


def test_member_sees_only_own_enrollments(db):
    db.user("an")
    db.user("binh")
    db.course("yoga")
    db.cur.execute(
        "insert into class_enrollments (user_id, course_id) values (%s, %s), (%s, %s)",
        (db.ids["an"], db.ids["yoga"], db.ids["binh"], db.ids["yoga"]),
    )
    rows = db.run("an", "select user_id::text from class_enrollments")
    assert rows == [(db.ids["an"],)]
