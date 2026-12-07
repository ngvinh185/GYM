-- =====================================================================
-- 003_coach_cv.sql: đơn xin làm HLV kèm CV PDF, admin duyệt
-- =====================================================================
-- Chạy sau 002_vietqr_payment.sql, nguyên khối trong MỘT transaction (Supabase SQL Editor: dán cả file).
-- Chạy được nhiều lần. Đặc tả: docs/coach-cv/SPEC.md.
--
-- Hội viên chèn đơn của mình ở trạng thái chờ, rồi gắn CV qua rpc attach_coach_cv;
-- không ai trừ admin sửa hay xoá đơn. CV nằm trong bucket riêng tư coach-cvs,
-- đường dẫn <user_id>/<application_id>.pdf.
-- =====================================================================

create table if not exists public.coach_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  cv_path text,
  specialization text not null,
  years_of_experience int not null check (years_of_experience >= 0),
  certification text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reject_reason text,
  reviewed_by uuid references public.users (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

-- Mỗi người tối đa một đơn đang chờ
create unique index if not exists coach_applications_one_pending_idx
  on public.coach_applications (user_id) where status = 'pending';

alter table public.coach_applications enable row level security;

drop policy if exists coach_applications_admin_all on public.coach_applications;
create policy coach_applications_admin_all on public.coach_applications for all to authenticated
  using ((select public.app_role()) = 'admin') with check ((select public.app_role()) = 'admin');

drop policy if exists coach_applications_select_own on public.coach_applications;
create policy coach_applications_select_own on public.coach_applications for select to authenticated
  using (user_id = (select public.app_uid()));

drop policy if exists coach_applications_insert_own on public.coach_applications;
create policy coach_applications_insert_own on public.coach_applications for insert to authenticated
  with check (user_id = (select public.app_uid()) and status = 'pending' and cv_path is null
              and reject_reason is null and reviewed_by is null and reviewed_at is null);
-- Không có policy update/delete: chỉ admin (coach_applications_admin_all) sửa hay xoá đơn.

-- ---------- Storage: bucket riêng tư cho CV ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('coach-cvs', 'coach-cvs', false, 5242880, array['application/pdf'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Mỗi người ghi/đọc thư mục mang id của mình; admin đọc mọi CV. Không ai sửa/xoá qua API.
drop policy if exists coach_cvs_insert_own on storage.objects;
create policy coach_cvs_insert_own on storage.objects for insert to authenticated
  with check (bucket_id = 'coach-cvs' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists coach_cvs_select_own on storage.objects;
create policy coach_cvs_select_own on storage.objects for select to authenticated
  using (bucket_id = 'coach-cvs' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists coach_cvs_select_admin on storage.objects;
create policy coach_cvs_select_admin on storage.objects for select to authenticated
  using (bucket_id = 'coach-cvs' and (select public.app_role()) = 'admin');

-- Người nộp ghi cv_path qua hàm này (họ không có quyền update đơn).
create or replace function public.attach_coach_cv(p_id uuid, p_path text) returns void
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := public.app_uid();
  app public.coach_applications;
begin
  select * into app from public.coach_applications where id = p_id and user_id = uid for update;
  if uid is null or not found then
    raise exception 'Không tìm thấy đơn đăng ký HLV của bạn' using errcode = '42501';
  end if;
  if app.status <> 'pending' then
    raise exception 'Đơn đăng ký HLV không còn ở trạng thái chờ duyệt' using errcode = 'GH101';
  end if;
  if p_path is distinct from uid::text || '/' || p_id::text || '.pdf' then
    raise exception 'Đường dẫn CV không hợp lệ' using errcode = 'GH102';
  end if;
  if not exists (select 1 from storage.objects where bucket_id = 'coach-cvs' and name = p_path) then
    raise exception 'Chưa tải CV lên, hãy tải lại file' using errcode = 'GH103';
  end if;
  update public.coach_applications set cv_path = p_path where id = p_id;
end $$;
revoke execute on function public.attach_coach_cv(uuid, text) from public, anon;
grant execute on function public.attach_coach_cv(uuid, text) to authenticated;

-- ---------- Realtime ----------
do $$
begin
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'coach_applications') then
    alter publication supabase_realtime add table public.coach_applications;
  end if;
end $$;

-- ---------- Admin duyệt / từ chối (SECURITY DEFINER: chạy dưới owner nên users_guard_privileged không chặn) ----------
create or replace function public.approve_coach_application(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  app public.coach_applications;
begin
  if public.app_role() is distinct from 'admin' then
    raise exception 'Chỉ admin được duyệt đơn đăng ký HLV' using errcode = '42501';
  end if;
  select * into app from public.coach_applications where id = p_id and status = 'pending' for update;
  if not found then
    raise exception 'Đơn đăng ký HLV không còn ở trạng thái chờ duyệt' using errcode = 'GH101';
  end if;
  update public.coach_applications
     set status = 'approved', reviewed_by = public.app_uid(), reviewed_at = now()
   where id = p_id;
  update public.users
     set role = 'coach', specialization = app.specialization, years_of_experience = app.years_of_experience,
         certification = app.certification, requested_role = null
   where id = app.user_id;
  return jsonb_build_object('id', p_id, 'status', 'approved');
end $$;
revoke execute on function public.approve_coach_application(uuid) from public, anon;
grant execute on function public.approve_coach_application(uuid) to authenticated;

create or replace function public.reject_coach_application(p_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  app public.coach_applications;
begin
  if public.app_role() is distinct from 'admin' then
    raise exception 'Chỉ admin được từ chối đơn đăng ký HLV' using errcode = '42501';
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'Hãy nhập lý do từ chối' using errcode = '22023';
  end if;
  select * into app from public.coach_applications where id = p_id and status = 'pending' for update;
  if not found then
    raise exception 'Đơn đăng ký HLV không còn ở trạng thái chờ duyệt' using errcode = 'GH101';
  end if;
  update public.coach_applications
     set status = 'rejected', reject_reason = btrim(p_reason), reviewed_by = public.app_uid(), reviewed_at = now()
   where id = p_id;
  update public.users set requested_role = null where id = app.user_id;
  return jsonb_build_object('id', p_id, 'status', 'rejected');
end $$;
revoke execute on function public.reject_coach_application(uuid, text) from public, anon;
grant execute on function public.reject_coach_application(uuid, text) to authenticated;

-- ---------- Yêu cầu HLV cũ (users.requested_role) thành đơn chờ chưa có CV ----------
insert into public.coach_applications (user_id, specialization, years_of_experience, certification)
select u.id,
       coalesce(nullif(btrim(u.specialization), ''), 'Chưa cập nhật'),
       greatest(coalesce(u.years_of_experience, 0), 0),
       nullif(btrim(u.certification), '')
  from public.users u
 where u.requested_role = 'coach' and u.role::text <> 'coach'
   and not exists (select 1 from public.coach_applications a where a.user_id = u.id and a.status = 'pending');
