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
