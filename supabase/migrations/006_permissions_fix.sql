-- =====================================================================
-- 006 · Sửa phân quyền sau đợt rà soát khung (v0.4)
--
-- 1. Nhật ký hệ thống tách khỏi "Hệ thống" của Ban Thi công.
--    Trước: tích Xem ở "system" (để xem Đánh số phiếu / Số dư đầu kỳ của dự án) đọc được nhật ký TOÀN ERP
--    (dự án không được làm việc, hồ sơ nhân viên…). Nay:
--      · system = "Cài đặt thi công" (đánh số phiếu, số dư đầu kỳ) – giữ nguyên mã để mọi hàm BTC chạy như cũ.
--      · audit  = "Nhật ký hệ thống" (mới, không theo dự án) – chỉ người được tích riêng (và Quản trị) đọc nhật ký.
-- 2. Danh mục vật tư & danh mục thi công tách khỏi "Danh mục chung":
--      · item    = Danh mục vật tư, đơn vị tính, tổ đội, lý do hủy, danh mục chi phí (cán bộ công trường cần thêm mã).
--      · catalog = Khách hàng & NCC, phòng ban (thông tin thương mại / tổ chức).
-- 3. Quản trị: không tự bỏ quyền / tự ngừng hoạt động; không bỏ được Quản trị đang hoạt động cuối cùng (chặn ở DB).
-- 4. Lưu phân quyền một người trong MỘT giao dịch (hàm set_user_access): trước đây web xóa rồi ghi lại từng bảng,
--    lỗi giữa chừng thì người đó mất hết quyền.
--
-- Chuyển dữ liệu cũ:
--   · Ai đang có tích ở "catalog" được chép y nguyên sang "item" (không ai mất quyền đang dùng).
--   · KHÔNG tự cấp "audit" cho người đang có "system" (an toàn mặc định) → Quản trị tích lại nếu cần.
-- Quay lại:
--   drop trigger t_admin_guard on profiles; drop function admin_guard(); drop function set_user_access(uuid, jsonb, jsonb, uuid[]);
--   drop policy p_sel on audit_log; create policy p_sel on public.audit_log for select to authenticated using (has_perm(null, 'system', 'view'));
--   tạo lại chính sách units/items/crews/cancel_reasons/expense_categories như 001/002 (perm 'catalog');
--   delete from user_perms where module in ('audit','item'); delete from modules where code in ('audit','item');
--   update modules set name = 'Hệ thống (nhật ký, đánh số phiếu, số dư đầu kỳ)', grp = 'Quản trị hệ thống', sort = 120 where code = 'system';
-- =====================================================================

-- ---------- Phân hệ ----------
update public.modules set name = 'Cài đặt thi công (đánh số phiếu, số dư đầu kỳ)', grp = 'Ban Thi công', sort = 39 where code = 'system';
update public.modules set name = 'Danh mục chung (khách hàng & NCC, phòng ban)' where code = 'catalog';
insert into public.modules(code, name, grp, sort, project_scoped) values
  ('item',  'Danh mục vật tư, ĐVT, tổ đội, chi phí', 'Quản trị hệ thống', 101, false),
  ('audit', 'Nhật ký hệ thống (xem mọi thay đổi)',   'Quản trị hệ thống', 120, false);

insert into public.user_perms(user_id, module, can_view, can_edit, can_delete, can_approve)
select user_id, 'item', can_view, can_edit, can_delete, false from public.user_perms where module = 'catalog'
on conflict do nothing;

-- ---------- 1. Nhật ký ----------
drop policy if exists p_sel on public.audit_log;
create policy p_sel on public.audit_log for select to authenticated using (has_perm(null, 'audit', 'view'));

-- ---------- 2. Danh mục vật tư & danh mục thi công ----------
drop policy if exists p_ins on public.units;
drop policy if exists p_upd on public.units;
drop policy if exists p_del on public.units;
create policy p_ins on public.units for insert to authenticated with check (has_perm(null, 'item', 'edit'));
create policy p_upd on public.units for update to authenticated using (has_perm(null, 'item', 'edit')) with check (has_perm(null, 'item', 'edit'));
create policy p_del on public.units for delete to authenticated using (has_perm(null, 'item', 'delete'));

do $$
declare t text;
begin
  foreach t in array array['crews','cancel_reasons','expense_categories'] loop
    execute format('drop policy if exists p_ins on public.%I', t);
    execute format('drop policy if exists p_upd on public.%I', t);
    execute format('drop policy if exists p_del on public.%I', t);
    execute format('create policy p_ins on public.%I for insert to authenticated with check (has_perm(null, ''item'', ''edit''))', t);
    execute format('create policy p_upd on public.%I for update to authenticated using (has_perm(null, ''item'', ''edit'')) with check (has_perm(null, ''item'', ''edit''))', t);
    execute format('create policy p_del on public.%I for delete to authenticated using (has_perm(null, ''item'', ''delete''))', t);
  end loop;
end $$;

-- Vật tư: giữ quy tắc BTC – người tạo mã tự sửa / xóa được mã của mình
drop policy if exists p_ins on public.items;
drop policy if exists p_upd on public.items;
drop policy if exists p_del on public.items;
create policy p_ins on public.items for insert to authenticated with check (has_perm(null, 'item', 'edit'));
create policy p_upd on public.items for update to authenticated
  using (has_perm(null, 'item', 'edit') or (created_by = auth.uid() and is_active_user()))
  with check (has_perm(null, 'item', 'edit') or (created_by = auth.uid() and is_active_user()));
create policy p_del on public.items for delete to authenticated using (has_perm(null, 'item', 'delete') or (created_by = auth.uid() and is_active_user()));

-- ---------- 3. Bảo vệ Quản trị ----------
create or replace function public.admin_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.is_admin and old.active and not (new.is_admin and new.active) then
    if old.id = auth.uid() then
      raise exception 'Không tự bỏ quyền Quản trị hoặc tự ngừng hoạt động tài khoản của mình';
    end if;
    if not exists (select 1 from profiles where is_admin and active and id <> old.id) then
      raise exception 'Phải còn ít nhất một Quản trị đang hoạt động';
    end if;
  end if;
  return new;
end $$;
create trigger t_admin_guard before update on public.profiles for each row execute function public.admin_guard();

-- ---------- 4. Lưu phân quyền một lần ----------
-- p_info: {"full_name", "department_id", "active", "is_admin"}
-- p_perms: [{"module","can_view","can_edit","can_delete","can_approve"}, ...]  (chỉ dòng có Xem)
create or replace function public.set_user_access(p_user uuid, p_info jsonb, p_perms jsonb, p_projects uuid[])
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Chỉ Quản trị được phân quyền'; end if;
  update profiles set
    full_name = coalesce(nullif(trim(p_info->>'full_name'), ''), full_name),
    department_id = nullif(p_info->>'department_id', '')::uuid,
    active = coalesce((p_info->>'active')::boolean, active),
    is_admin = coalesce((p_info->>'is_admin')::boolean, is_admin)
  where id = p_user;
  if not found then raise exception 'Không tìm thấy người dùng'; end if;

  -- Chỉ ghi phần thay đổi để nhật ký gọn
  delete from user_perms u where u.user_id = p_user
    and not exists (select 1 from jsonb_array_elements(coalesce(p_perms, '[]')) x where x->>'module' = u.module and coalesce((x->>'can_view')::boolean, false));
  insert into user_perms(user_id, module, can_view, can_edit, can_delete, can_approve)
  select p_user, x->>'module', true,
         coalesce((x->>'can_edit')::boolean, false), coalesce((x->>'can_delete')::boolean, false), coalesce((x->>'can_approve')::boolean, false)
  from jsonb_array_elements(coalesce(p_perms, '[]')) x
  where coalesce((x->>'can_view')::boolean, false)
  on conflict (user_id, module) do update set
    can_view = true, can_edit = excluded.can_edit, can_delete = excluded.can_delete, can_approve = excluded.can_approve
  where (user_perms.can_edit, user_perms.can_delete, user_perms.can_approve) is distinct from (excluded.can_edit, excluded.can_delete, excluded.can_approve);

  delete from user_projects where user_id = p_user and not (project_id = any(coalesce(p_projects, '{}')));
  insert into user_projects(user_id, project_id) select p_user, unnest(coalesce(p_projects, '{}')) on conflict do nothing;
end $$;
revoke execute on function public.set_user_access(uuid, jsonb, jsonb, uuid[]) from public, anon;
grant execute on function public.set_user_access(uuid, jsonb, jsonb, uuid[]) to authenticated;
