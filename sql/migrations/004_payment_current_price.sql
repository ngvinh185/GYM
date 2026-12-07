-- =====================================================================
-- 004_payment_current_price.sql: đơn chờ thanh toán luôn tính theo giá hiện tại của khóa
-- =====================================================================
-- Chạy sau 003_coach_cv.sql (Supabase SQL Editor: dán cả file). Chạy được nhiều lần.
--
-- Lỗi: hội viên tạo đơn lúc khóa giá 5.000đ, admin đổi giá thành 10.000đ, hội viên mở lại đơn
-- thì trang hiện tổng 10.000đ (giá hiện tại) nhưng mã QR vẫn 5.000đ (số tiền lưu lúc tạo đơn).
-- Sửa: mở lại một đơn chờ thì cập nhật payment_amount theo giá hiện tại rồi mới tính tổng.
-- =====================================================================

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
      -- Đơn chưa trả tiền: tính lại theo giá hiện tại để mã QR khớp với tổng trang hiển thị
      update public.class_enrollments e set payment_method = p_method, payment_amount = c2.price
        from public.courses c2 where c2.id = e.course_id and e.payment_ref = refs[1];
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
