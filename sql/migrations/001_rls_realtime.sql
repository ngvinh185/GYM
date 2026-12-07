-- =====================================================================
-- 001_rls_realtime.sql: RLS, quyền cột trên users, realtime
-- =====================================================================
-- Chạy được nhiều lần (idempotent). Chạy nguyên khối trong MỘT transaction:
--   Supabase SQL Editor (dán cả file)  hoặc  psql -1 -f sql/migrations/001_rls_realtime.sql
-- Kiểm tra trước khi áp thật: backend/.venv python sql/tests/check_rls.py (luôn ROLLBACK).
--
-- Danh tính: backend ký JWT {sub: users.id, role: "authenticated", aud: "authenticated"} bằng
-- JWT secret của Supabase, nên auth.uid() = users.id. Vai trò app (admin/coach/user) KHÔNG nằm
-- trong token: public.app_role() tra từ users.role (chỉ tài khoản is_active).
--
-- MA TRẬN QUYỀN (bảng x vai trò x thao tác). "-" = cấm. Cột phải: trang/hàm frontend cần quyền đó.
--
-- users            anon             user            coach                    admin  | caller
--   select         coach active (*) mình + coach    mình + coach + học viên  tất cả | home-data loadHomeData, coaches.html loadCoaches,
--                                                    của khóa mình                    | user/coach embed users(full_name), coach loadProfileData,
--                                                                                     | loadStudents/showStudentDetail/loadCourseStudents, admin load*
--   insert         -                -               -                        -      | đăng ký đi qua backend POST /auth/signup
--   update         -                mình (**)       mình (**)                tất cả | user updateProfile, coach profile-form,
--                                                                                     | admin approve/rejectCoachRequest, toggleUserStatus, deleteCoach
--   delete         -                -               -                        tất cả | admin deleteUser
-- courses
--   select         is_active        active + đã ĐK  active + của mình        tất cả | home-data, services loadCourses, user-dashboard, coach load*, admin
--   insert         -                -               coach_id = mình          tất cả | coach create-course form, admin saveCourse
--   update         -                -               của mình                 tất cả | coach edit-course form, admin saveCourse/deleteCoach
--   delete         -                -               -                        tất cả | admin deleteCourse
--   (current_students do trigger update_course_student_count giữ, trình duyệt không ghi)
-- schedules
--   select         của khóa thấy được (như courses) + coach_id = mình       tất cả | home-data, user loadUpcomingClasses/loadMySchedule, coach load*
--   ins/upd/del    -                -               -                        tất cả | admin saveSchedule/deleteSchedule/editScheduleGlobal/deleteCoach
-- class_enrollments
--   select         -                của mình       của khóa mình            tất cả | user-dashboard, services loadOrders, coach loadStudents, admin
--   insert         -                của mình       (của mình)               tất cả | user enrollCourse, processPayment
--   update         -                của mình       của khóa mình            tất cả | user processPayment/cancelEnrollment, coach removeStudent,
--                                                                                     | admin changeEnrollmentStatus
--   delete         -                -               -                        tất cả | admin deleteEnrollment, deleteCourse
-- course_lessons
--   select         của khóa thấy được (như courses)                         tất cả | home.mjs showRoadmap, user loadCourseRoadmap, coach loadCourseLessons
--   ins/upd/del    -                -               của khóa mình            tất cả | coach lesson-form, deleteLesson
-- lesson_plans
--   select         -                -               coach_id = mình          tất cả | coach loadDashboardData
--   ins/upd/del    -                -               -                        tất cả | (không có caller; admin theo thiết kế "admin làm được mọi thứ")
-- checkpoint_*, v_course_details, v_enrollment_details, v_schedule_details: thu hồi khỏi anon/authenticated
--   (frontend không dùng; view của postgres bỏ qua RLS).
-- rpc admin_reset_user_password: chỉ admin (admin resetUserPassword), hash bằng pgcrypto bcrypt.
--
-- (*)  anon chỉ đọc cột công khai: id, full_name, avatar_url, role, is_active, bio, specialization,
--      years_of_experience, certification, created_at. Không ai (anon/authenticated) đọc được password_hash.
-- (**) authenticated chỉ UPDATE được full_name, phone, date_of_birth, gender, avatar_url, specialization,
--      role, is_active, requested_role; trigger users_guard_privileged chặn non-admin đổi
--      role / is_active / requested_role.
-- Realtime: courses, schedules, class_enrollments, course_lessons, lesson_plans (KHÔNG có users:
--      sẽ phát cả password_hash).
-- =====================================================================

-- ---------- Helper (SECURITY DEFINER: đọc users/courses không qua RLS, tránh đệ quy policy) ----------
create or replace function public.app_uid() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.users where id = auth.uid() and is_active
$$;

create or replace function public.app_role() returns text
language sql stable security definer set search_path = public as $$
  select role::text from public.users where id = auth.uid() and is_active
$$;

create or replace function public.is_course_coach(p_course_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.app_role() = 'coach'
     and exists (select 1 from public.courses where id = p_course_id and coach_id = public.app_uid())
$$;

create or replace function public.is_enrolled(p_course_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.class_enrollments
                 where course_id = p_course_id and user_id = public.app_uid())
$$;

create or replace function public.is_student_of_coach(p_user_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.app_role() = 'coach'
     and exists (select 1 from public.class_enrollments e
                 join public.courses c on c.id = e.course_id
                 where e.user_id = p_user_id and c.coach_id = public.app_uid())
$$;

-- ---------- Bật RLS ----------
alter table public.users             enable row level security;
alter table public.courses           enable row level security;
alter table public.schedules         enable row level security;
alter table public.class_enrollments enable row level security;
alter table public.course_lessons    enable row level security;
alter table public.lesson_plans      enable row level security;

-- ---------- Policies ----------
-- admin: mọi thao tác trên mọi bảng
do $$
declare t text;
begin
  foreach t in array array['users','courses','schedules','class_enrollments','course_lessons','lesson_plans'] loop
    execute format('drop policy if exists %I on public.%I', t || '_admin_all', t);
    execute format(
      'create policy %I on public.%I for all to authenticated
         using ((select public.app_role()) = ''admin'') with check ((select public.app_role()) = ''admin'')',
      t || '_admin_all', t);
  end loop;
end $$;

-- users
drop policy if exists users_select_public_coaches on public.users;
create policy users_select_public_coaches on public.users for select to anon, authenticated
  using (role = 'coach' and is_active);
drop policy if exists users_select_self on public.users;
create policy users_select_self on public.users for select to authenticated
  using (id = (select public.app_uid()));
drop policy if exists users_select_students on public.users;
create policy users_select_students on public.users for select to authenticated
  using (public.is_student_of_coach(id));
drop policy if exists users_update_self on public.users;
create policy users_update_self on public.users for update to authenticated
  using (id = (select public.app_uid())) with check (id = (select public.app_uid()));

-- courses
drop policy if exists courses_select on public.courses;
create policy courses_select on public.courses for select to anon, authenticated
  using (is_active or coach_id = (select public.app_uid()) or public.is_enrolled(id));
drop policy if exists courses_coach_insert on public.courses;
create policy courses_coach_insert on public.courses for insert to authenticated
  with check ((select public.app_role()) = 'coach' and coach_id = (select public.app_uid()));
drop policy if exists courses_coach_update on public.courses;
create policy courses_coach_update on public.courses for update to authenticated
  using ((select public.app_role()) = 'coach' and coach_id = (select public.app_uid()))
  with check ((select public.app_role()) = 'coach' and coach_id = (select public.app_uid()));

-- schedules: thấy lịch của khóa mình thấy được (RLS của courses áp trong subquery)
drop policy if exists schedules_select on public.schedules;
create policy schedules_select on public.schedules for select to anon, authenticated
  using (coach_id = (select public.app_uid())
         or exists (select 1 from public.courses c where c.id = schedules.course_id));

-- class_enrollments
drop policy if exists enrollments_select on public.class_enrollments;
create policy enrollments_select on public.class_enrollments for select to authenticated
  using (user_id = (select public.app_uid()) or public.is_course_coach(course_id));
drop policy if exists enrollments_insert_own on public.class_enrollments;
create policy enrollments_insert_own on public.class_enrollments for insert to authenticated
  with check (user_id = (select public.app_uid()));
drop policy if exists enrollments_update on public.class_enrollments;
create policy enrollments_update on public.class_enrollments for update to authenticated
  using (user_id = (select public.app_uid()) or public.is_course_coach(course_id))
  with check (user_id = (select public.app_uid()) or public.is_course_coach(course_id));

-- course_lessons
drop policy if exists lessons_select on public.course_lessons;
create policy lessons_select on public.course_lessons for select to anon, authenticated
  using (exists (select 1 from public.courses c where c.id = course_lessons.course_id));
drop policy if exists lessons_coach_write on public.course_lessons;
create policy lessons_coach_write on public.course_lessons for all to authenticated
  using (public.is_course_coach(course_id)) with check (public.is_course_coach(course_id));

-- lesson_plans
drop policy if exists plans_select_coach on public.lesson_plans;
create policy plans_select_coach on public.lesson_plans for select to authenticated
  using (coach_id = (select public.app_uid()));

-- ---------- Quyền cột trên users ----------
revoke select, insert, update, delete, truncate, references, trigger on public.users from anon, authenticated;
grant select (id, full_name, avatar_url, role, is_active, bio, specialization, years_of_experience,
              certification, created_at) on public.users to anon;
grant select (id, email, full_name, phone, avatar_url, date_of_birth, gender, address, role, is_active,
              bio, specialization, years_of_experience, certification, requested_role, created_at,
              updated_at) on public.users to authenticated;
grant update (full_name, phone, date_of_birth, gender, avatar_url, specialization,
              role, is_active, requested_role) on public.users to authenticated;
grant delete on public.users to authenticated;

-- TRUNCATE bỏ qua RLS: không ai ngoài backend được dùng
revoke truncate, references, trigger on public.courses, public.schedules, public.class_enrollments,
  public.course_lessons, public.lesson_plans from anon, authenticated;

-- Non-admin không tự đổi role / is_active / requested_role (quyền cột vẫn mở cho admin)
create or replace function public.users_guard_privileged() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('anon', 'authenticated')
     and public.app_role() is distinct from 'admin'
     and (new.role, new.is_active, new.requested_role)
         is distinct from (old.role, old.is_active, old.requested_role) then
    raise exception 'Chỉ admin được đổi role, is_active, requested_role' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists users_guard_privileged on public.users;
create trigger users_guard_privileged before update on public.users
  for each row execute function public.users_guard_privileged();

-- ---------- Bảng/view nội bộ ----------
revoke all on public.checkpoints, public.checkpoint_blobs, public.checkpoint_writes,
  public.checkpoint_migrations from anon, authenticated;
revoke all on public.v_course_details, public.v_enrollment_details, public.v_schedule_details
  from anon, authenticated;

-- ---------- Sĩ số khóa học: trigger đếm lại (chạy quyền definer vì user không được sửa courses) ----------
create or replace function public.update_course_student_count() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.courses c
     set current_students = (select count(*) from public.class_enrollments e
                             join public.users u on u.id = e.user_id
                             where e.course_id = c.id and e.status = 'active' and u.role = 'user')
   where c.id in (new.course_id, old.course_id);
  return null;
end $$;
-- đồng bộ một lần số đã lệch do code cũ cộng/trừ ở trình duyệt
with actual as (
  select c.id, (select count(*) from public.class_enrollments e
                join public.users u on u.id = e.user_id
                where e.course_id = c.id and e.status = 'active' and u.role = 'user') as n
  from public.courses c
)
update public.courses c set current_students = a.n
  from actual a where a.id = c.id and c.current_students is distinct from a.n;

-- ---------- Reset mật khẩu (admin): hash bcrypt ở DB, không lưu mật khẩu thô ----------
create or replace function public.admin_reset_user_password(target_user_id uuid, new_password text)
returns json language plpgsql security definer set search_path = public as $$
begin
  if public.app_role() is distinct from 'admin' then
    raise exception 'Chỉ admin mới có quyền reset password' using errcode = '42501';
  end if;
  if length(coalesce(new_password, '')) < 6 then
    raise exception 'Mật khẩu phải có ít nhất 6 ký tự';
  end if;
  update public.users
     set password_hash = extensions.crypt(new_password, extensions.gen_salt('bf', 10))
   where id = target_user_id;
  if not found then
    raise exception 'Không tìm thấy user';
  end if;
  return json_build_object('success', true, 'message', 'Password updated');
end $$;
revoke execute on function public.admin_reset_user_password(uuid, text) from public, anon;
grant execute on function public.admin_reset_user_password(uuid, text) to authenticated;

-- ---------- Realtime ----------
do $$
declare t text;
begin
  foreach t in array array['courses','schedules','class_enrollments','course_lessons','lesson_plans'] loop
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
