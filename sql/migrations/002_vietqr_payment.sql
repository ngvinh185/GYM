-- =====================================================================
-- 002_vietqr_payment.sql: thanh toán chuyển khoản VietQR / tiền mặt, admin xác nhận
-- =====================================================================
-- Chạy sau 001_rls_realtime.sql, nguyên khối trong MỘT transaction (Supabase SQL Editor: dán cả file).
-- Chạy được nhiều lần. Đặc tả: docs/payment/SPEC.md.
--
-- Hội viên chỉ tạo đơn qua rpc create_payment (DB sinh mã đối soát, tính tiền theo giá khóa);
-- chỉ admin chuyển đơn sang đã thanh toán (rpc confirm_payment hoặc sửa tay).
-- =====================================================================

alter table public.class_enrollments add column if not exists payment_ref text;
create index if not exists class_enrollments_payment_ref_idx on public.class_enrollments (payment_ref);

-- Hội viên/HLV không tự chèn ghi danh nữa: đi qua create_payment (security definer).
drop policy if exists enrollments_insert_own on public.class_enrollments;

-- Non-admin (hội viên hủy đơn, HLV xoá học viên) chỉ được chuyển status sang 'cancelled'.
create or replace function public.enrollments_guard_payment() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('anon', 'authenticated')
     and public.app_role() is distinct from 'admin'
     and ((new.status is distinct from old.status and new.status <> 'cancelled')
          or to_jsonb(new) - 'status' - 'updated_at' is distinct from to_jsonb(old) - 'status' - 'updated_at') then
    raise exception 'Chỉ admin được xác nhận thanh toán hoặc sửa thông tin thanh toán' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists enrollments_guard_payment on public.class_enrollments;
create trigger enrollments_guard_payment before update on public.class_enrollments
  for each row execute function public.enrollments_guard_payment();

-- Mã đối soát: GH + 8 ký tự dễ đọc (bỏ 0/O/1/I), không trùng mã đã có.
create or replace function public.new_payment_ref() returns text
language plpgsql volatile set search_path = public as $$
declare
  chars constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  ref text;
begin
  loop
    ref := 'GH';
    for i in 1..8 loop
      ref := ref || substr(chars, 1 + floor(random() * length(chars))::int, 1);
    end loop;
    exit when not exists (select 1 from public.class_enrollments where payment_ref = ref);
  end loop;
  return ref;
end $$;
revoke execute on function public.new_payment_ref() from public, anon, authenticated;

create or replace function public.create_payment(p_course_ids uuid[], p_method text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := public.app_uid();
  ids uuid[] := array(select distinct unnest(p_course_ids));
  names text;
  refs text[];
  n_pending int;
  ref text;
  total numeric := 0;
  c record;
begin
  if uid is null then
    raise exception 'Bạn cần đăng nhập' using errcode = '42501';
  end if;
  if p_method is null or p_method not in ('transfer', 'cash') then
    raise exception 'Phương thức thanh toán không hợp lệ' using errcode = '22023';
  end if;
  if coalesce(cardinality(ids), 0) = 0 then
    raise exception 'Chưa chọn khóa học' using errcode = '22023';
  end if;
  if (select count(*) from public.courses where id = any (ids) and is_active) <> cardinality(ids) then
    raise exception 'Khóa học không tồn tại hoặc đã đóng đăng ký' using errcode = 'GH002';
  end if;

  perform 1 from public.class_enrollments where user_id = uid and course_id = any (ids) for update;

  select string_agg(c2.course_name, ', ') into names
    from public.class_enrollments e join public.courses c2 on c2.id = e.course_id
   where e.user_id = uid and e.course_id = any (ids) and e.status in ('active', 'completed');
  if names is not null then
    raise exception 'Bạn đã đăng ký khóa: %', names using errcode = 'GH001';
  end if;

  -- Đơn chờ có mã (không tính đơn chờ cũ chưa có mã từ thời thanh toán giả lập: mở lại như đơn hủy)
  select array_agg(distinct payment_ref), count(*) into refs, n_pending
    from public.class_enrollments
   where user_id = uid and course_id = any (ids) and status = 'pending' and payment_ref is not null;
  if n_pending > 0 then
    -- Mọi khóa đã nằm trong cùng một đơn chờ: trả lại cả đơn đó (kể cả khóa khác cùng giỏ)
    if n_pending = cardinality(ids) and cardinality(refs) = 1 then
      update public.class_enrollments set payment_method = p_method where payment_ref = refs[1];
      select sum(payment_amount) into total from public.class_enrollments where payment_ref = refs[1];
      return jsonb_build_object('ref', refs[1], 'total', total, 'method', p_method);
    end if;
    raise exception 'Có khóa đang chờ thanh toán ở đơn khác, hãy thanh toán hoặc hủy đơn đó trước'
      using errcode = 'GH005';
  end if;

  ref := public.new_payment_ref();
  for c in select * from public.courses where id = any (ids) loop
    insert into public.class_enrollments
      (user_id, course_id, status, payment_status, payment_method, payment_amount, payment_ref,
       payment_date, enrollment_date)
    values (uid, c.id, 'pending', 'pending', p_method, c.price, ref, null, now())
    on conflict (user_id, course_id) do update
      set status = 'pending', payment_status = 'pending', payment_method = excluded.payment_method,
          payment_amount = excluded.payment_amount, payment_ref = excluded.payment_ref,
          payment_date = null, enrollment_date = excluded.enrollment_date;
    total := total + c.price;
  end loop;

  return jsonb_build_object('ref', ref, 'total', total, 'method', p_method);
end $$;
revoke execute on function public.create_payment(uuid[], text) from public, anon;
grant execute on function public.create_payment(uuid[], text) to authenticated;

-- Admin đã thấy tiền về (app ngân hàng / quầy): kích hoạt mọi khóa trong đơn, hoặc không khóa nào.
create or replace function public.confirm_payment(p_ref text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  full_names text;
  n int;
begin
  if public.app_role() is distinct from 'admin' then
    raise exception 'Chỉ admin được xác nhận thanh toán' using errcode = '42501';
  end if;

  perform 1 from public.class_enrollments where payment_ref = p_ref and status = 'pending' for update;
  if not found then
    raise exception 'Không có đơn chờ thanh toán với mã %', p_ref using errcode = 'GH003';
  end if;
  -- khoá khóa học để hai lần xác nhận cùng lúc không vượt sĩ số
  perform 1 from public.courses
   where id in (select course_id from public.class_enrollments where payment_ref = p_ref and status = 'pending')
   for update;

  -- cùng cách đếm với update_course_student_count: ghi danh active của tài khoản role user
  select string_agg(c.course_name, ', ') into full_names
    from public.courses c
   where c.id in (select course_id from public.class_enrollments where payment_ref = p_ref and status = 'pending')
     and (select count(*) from public.class_enrollments e join public.users u on u.id = e.user_id
           where e.course_id = c.id and e.status = 'active' and u.role = 'user') >= c.max_students;
  if full_names is not null then
    raise exception 'Khóa đã đầy: %', full_names using errcode = 'GH004';
  end if;

  update public.class_enrollments
     set status = 'active', payment_status = 'paid', payment_date = now()
   where payment_ref = p_ref and status = 'pending';
  get diagnostics n = row_count;
  return jsonb_build_object('ref', p_ref, 'confirmed', n);
end $$;
revoke execute on function public.confirm_payment(text) from public, anon;
grant execute on function public.confirm_payment(text) to authenticated;
