-- =====================================================================
-- 004 · Hành chính – Nhân sự, đợt 1: Hồ sơ nhân viên · Chấm công & tăng ca · Nghỉ phép & công tác
--
-- Nguồn: app HRM V2.0 (D:\App_pc\App_HR_V2.0\app-tinh-luong, schema + V1.1/V1.4/V1.6/V1.8).
-- Chỗ khác HRM để khớp khung ERP:
--   · Đăng nhập bằng email (tài khoản ERP), không tạo tài khoản theo CCCD. Hồ sơ nối với tài khoản qua employees.user_id.
--   · Quyền theo dấu tích (has_perm), không theo vai trò admin/hr/ketoan/giamdoc/nhanvien:
--       hr          Hồ sơ nhân viên         Xem / Sửa / Xóa hồ sơ, hợp đồng, chức vụ
--       hr_private  CCCD & ngân hàng        Xem / Sửa thông tin nhạy cảm (tách riêng như HRM)
--       timesheet   Chấm công & tăng ca     Xem / Sửa (nhập BCC) / Xóa / Duyệt = chốt công, mở lại kỳ
--       leave       Nghỉ phép & công tác    Xem / Sửa (lập đơn hộ) / Xóa / Duyệt = duyệt, từ chối đơn
--     Ai có tài khoản nối với hồ sơ thì tự xem hồ sơ của mình, tự gửi / sửa / rút đơn chờ duyệt của mình.
--   · Phòng ban dùng bảng departments chung của ERP (Danh mục chung), không tạo bảng riêng.
--   · Tên bảng kỳ: hr_periods (HRM: periods), tham số: hr_params (HRM: params) để không lẫn với khóa sổ của BTC.
--   · CHƯA chuyển phần lương (đợt sau, cần anh duyệt): lương cơ bản, lương BHXH, phụ cấp, người phụ thuộc,
--     lịch sử lương, mức lương trên hợp đồng, bảng lương. Kỳ công hiện chỉ có 2 trạng thái dùng: Nhập liệu ↔ Đã khóa
--     (các trạng thái chờ kế toán / giám đốc giữ sẵn trong ràng buộc cho đợt lương).
-- Chuyển dữ liệu cũ: ERP chưa có dữ liệu nhân sự. Chuyển từ Supabase của HRM làm ở bước riêng (đối chiếu phòng ban theo tên).
-- Quay lại: drop table timesheet_days, timesheets, overtime, leave_requests, hr_periods, contracts, employee_private,
--   employees, positions, work_sites, hr_params cascade; drop function my_emp, hr_guard_period, set_hr_period_status,
--   hr_guard_leave; delete from modules where code in ('hr_private','timesheet','leave');
-- =====================================================================
SET check_function_bodies = false;

-- ---------- Phân hệ ----------
update public.modules set name = 'Hồ sơ nhân viên', sort = 90 where code = 'hr';
insert into public.modules(code, name, grp, sort, project_scoped) values
  ('hr_private', 'Hồ sơ – CCCD & ngân hàng', 'Hành chính – Nhân sự', 91, false),
  ('timesheet',  'Chấm công & tăng ca',      'Hành chính – Nhân sự', 92, false),
  ('leave',      'Nghỉ phép & công tác',     'Hành chính – Nhân sự', 93, false);

-- ---------- Danh mục nhân sự ----------
create table public.positions (
  id uuid primary key default gen_random_uuid(),
  code text unique,
  name text not null unique,
  sort int not null default 0,
  created_by uuid, created_at timestamptz default now(),
  updated_by uuid, updated_at timestamptz default now()
);

-- Địa điểm làm việc (đọc từ cột "Ca làm" của file máy chấm công) → nhóm khu vực dùng cho công dự án
create table public.work_sites (
  id serial primary key,
  name text not null unique,
  khu_vuc text not null check (khu_vuc in ('van_phong','trong_hn','ngoai_hn')),
  created_at timestamptz default now()
);

-- Tham số có hiệu lực theo ngày (đợt này: PHEP_NAM – số ngày phép năm tiêu chuẩn)
create table public.hr_params (
  id serial primary key,
  code text not null,
  name text not null,
  value numeric not null,
  effective_from date not null,
  note text,
  unique (code, effective_from)
);
insert into public.hr_params(code, name, value, effective_from) values ('PHEP_NAM', 'Số ngày phép năm tiêu chuẩn', 12, '2020-01-01');

-- ---------- Hồ sơ nhân viên ----------
create table public.employees (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,                       -- mã NV, ví dụ NV0012
  full_name text not null,
  department_id uuid references public.departments(id),
  position_id uuid references public.positions(id),
  birth_date date,
  gender text,
  phone text,
  email text,
  join_date date,
  probation_end date,
  status text not null default 'dang_lam' check (status in ('thu_viec','dang_lam','nghi_viec')),
  leave_date date,
  bhxh_no text,
  bhxh_from date,
  kcb_place text,
  tax_code text,
  user_id uuid unique references public.profiles(id) on delete set null,   -- tài khoản ERP của người này
  created_by uuid, created_at timestamptz default now(),
  updated_by uuid, updated_at timestamptz default now()
);

-- Thông tin nhạy cảm tách riêng (HRM): chỉ người có tích "CCCD & ngân hàng" và chính người đó xem
create table public.employee_private (
  employee_id uuid primary key references public.employees(id) on delete cascade,
  cccd text unique check (cccd is null or cccd ~ '^\d{12}$'),
  cccd_date date,
  cccd_place text,
  cccd_front_path text,
  cccd_back_path text,
  address text,
  bank_name text,
  bank_account text
);

create table public.contracts (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  contract_no text,
  type text,
  start_date date,
  end_date date,
  file_path text,
  note text
);

create or replace function public.my_emp() returns uuid
language sql stable security definer set search_path = public as $$
  select id from employees where user_id = auth.uid()
$$;

-- ---------- Kỳ công ----------
create table public.hr_periods (
  id serial primary key,
  year int not null,
  month int not null check (month between 1 and 12),
  std_days numeric not null,
  status text not null default 'nhap' check (status in ('nhap','cho_ke_toan','cho_giam_doc','da_duyet','khoa')),
  locked_at timestamptz,
  unique (year, month)
);

-- Tổng hợp công của kỳ (1 dòng / người)
create table public.timesheets (
  period_id int not null references public.hr_periods(id) on delete cascade,
  employee_id uuid not null references public.employees(id),
  cong_tt numeric not null default 0,
  cong_khoan numeric default 0,
  le numeric default 0,
  phep numeric default 0,
  khong_luong numeric default 0,
  cong_tac numeric default 0,
  cong_da_trong_hn numeric default 0,
  cong_da_ngoai_hn numeric default 0,
  source text,                                   -- cbnv | cn
  note text,
  primary key (period_id, employee_id)
);

-- Giờ tăng ca của kỳ (1 dòng / người). Cột gio_nghi… giữ như HRM để đọc số liệu kiểu cũ khi chuyển dữ liệu.
create table public.overtime (
  period_id int not null references public.hr_periods(id) on delete cascade,
  employee_id uuid not null references public.employees(id),
  gio_thuong numeric default 0,
  gio_tc_qd numeric default 0,
  gio_hcd numeric default 0,
  gio_nghi numeric default 0,
  gio_le numeric default 0,
  gio_dem numeric default 0,
  gio_tc_dem numeric default 0,
  note text,
  primary key (period_id, employee_id)
);

-- Chi tiết từng ngày
create table public.timesheet_days (
  period_id int not null references public.hr_periods(id) on delete cascade,
  employee_id uuid not null references public.employees(id),
  day smallint not null check (day between 1 and 31),
  cong numeric not null default 0,
  ky_hieu text,
  nl numeric not null default 0,
  tc_gio numeric not null default 0,
  hcd_gio numeric not null default 0,
  ck numeric not null default 0,
  shifts jsonb,
  primary key (period_id, employee_id, day)
);

-- Kỳ không ở trạng thái Nhập liệu thì không sửa được số liệu của kỳ
create or replace function public.hr_guard_period() returns trigger
language plpgsql security definer set search_path = public as $$
declare st text; pid int;
begin
  pid := (case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end ->> 'period_id')::int;
  select status into st from hr_periods where id = pid;
  if st is distinct from 'nhap' and current_setting('hr.period_delete', true) is distinct from 'on' then
    raise exception 'Kỳ công này đã khóa, không sửa được. Người có tích Duyệt ở Chấm công mở lại kỳ trước.';
  end if;
  return coalesce(new, old);
end $$;
create trigger t_guard before insert or update or delete on public.timesheets for each row execute function public.hr_guard_period();
create trigger t_guard before insert or update or delete on public.overtime for each row execute function public.hr_guard_period();
create trigger t_guard before insert or update or delete on public.timesheet_days for each row execute function public.hr_guard_period();

-- Trạng thái kỳ chỉ đổi qua hàm (đợt này: Nhập liệu → Đã khóa, Đã khóa → Nhập liệu), cần tích Duyệt ở Chấm công
create or replace function public.hr_guard_period_row() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' and new.status <> 'nhap' then raise exception 'Kỳ mới phải ở trạng thái Nhập liệu'; end if;
  if tg_op = 'UPDATE' and new.status is distinct from old.status and current_setting('hr.period_status', true) is distinct from 'on' then
    raise exception 'Đổi trạng thái kỳ bằng nút Khóa kỳ / Mở lại';
  end if;
  if tg_op = 'UPDATE' and old.status <> 'nhap' and new.status = old.status and new.std_days is distinct from old.std_days then
    raise exception 'Kỳ đã khóa, không sửa công định mức được';
  end if;
  return new;
end $$;
create trigger t_guard before insert or update on public.hr_periods for each row execute function public.hr_guard_period_row();

create or replace function public.set_hr_period_status(p_period int, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare cur text;
begin
  if not has_perm(null, 'timesheet', 'approve') then raise exception 'Cần tích Duyệt ở Chấm công & tăng ca'; end if;
  select status into cur from hr_periods where id = p_period for update;
  if cur is null then raise exception 'Không thấy kỳ công'; end if;
  if not ((cur = 'nhap' and p_status = 'khoa') or (cur = 'khoa' and p_status = 'nhap')) then
    raise exception 'Không chuyển được từ "%" sang "%"', cur, p_status;
  end if;
  perform set_config('hr.period_status', 'on', true);
  update hr_periods set status = p_status, locked_at = case when p_status = 'khoa' then now() end where id = p_period;
  perform set_config('hr.period_status', 'off', true);
end $$;

-- Xóa kỳ (đang Nhập liệu): xóa luôn số liệu của kỳ
create or replace function public.hr_period_cascade() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.status <> 'nhap' then raise exception 'Chỉ xóa được kỳ đang Nhập liệu'; end if;
  perform set_config('hr.period_delete', 'on', true);
  return old;
end $$;
create trigger t_del before delete on public.hr_periods for each row execute function public.hr_period_cascade();

-- ---------- Đơn nghỉ phép & công tác ----------
create table public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id),
  type text not null check (type in ('phep_nam','khong_luong','cong_tac','om_dau','khac')),
  from_date date not null,
  to_date date not null,
  days numeric not null check (days >= 0),
  reason text,
  status text not null default 'cho_duyet' check (status in ('cho_duyet','da_duyet','tu_choi')),
  decided_by uuid references public.profiles(id),
  decided_at timestamptz,
  created_by uuid, created_at timestamptz default now(),
  updated_by uuid, updated_at timestamptz default now(),
  constraint leave_dates_chk check (to_date >= from_date)
);

-- Duyệt / từ chối cần tích Duyệt; đơn đã duyệt không sửa (chỉ xóa); sửa đơn bị từ chối = gửi lại (về Chờ duyệt)
create or replace function public.hr_guard_leave() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and old.status = 'da_duyet' then raise exception 'Đơn đã duyệt không sửa được, chỉ xóa'; end if;
  if new.status in ('da_duyet','tu_choi') and (tg_op = 'INSERT' or new.status is distinct from old.status) then
    if not has_perm(null, 'leave', 'approve') then raise exception 'Cần tích Duyệt ở Nghỉ phép & công tác'; end if;
    new.decided_by := auth.uid(); new.decided_at := now();
  elsif new.status = 'cho_duyet' then
    new.decided_by := null; new.decided_at := null;
  end if;
  return new;
end $$;
create trigger t_guard before insert or update on public.leave_requests for each row execute function public.hr_guard_leave();

-- ---------- Người tạo / sửa, nhật ký ----------
create trigger t_stamp before insert or update on public.positions for each row execute function public.stamp();
create trigger t_stamp before insert or update on public.employees for each row execute function public.stamp();
create trigger t_stamp before insert or update on public.leave_requests for each row execute function public.stamp();
-- employee_private không ghi nhật ký (nhật ký ai có tích Hệ thống cũng đọc được, không để lộ CCCD / tài khoản ngân hàng).
-- timesheet_days, overtime không ghi (mỗi lần nhập BCC hàng chục nghìn dòng); timesheets ghi 1 dòng / người.
create trigger t_log after insert or update or delete on public.positions for each row execute function public.log_change();
create trigger t_log after insert or update or delete on public.work_sites for each row execute function public.log_change();
create trigger t_log after insert or update or delete on public.hr_params for each row execute function public.log_change();
create trigger t_log after insert or update or delete on public.employees for each row execute function public.log_change();
create trigger t_log after insert or update or delete on public.contracts for each row execute function public.log_change();
create trigger t_log after insert or update or delete on public.hr_periods for each row execute function public.log_change();
create trigger t_log after insert or update or delete on public.timesheets for each row execute function public.log_change();
create trigger t_log after insert or update or delete on public.leave_requests for each row execute function public.log_change();

-- ---------- Phân quyền ----------
alter table public.positions enable row level security;
alter table public.work_sites enable row level security;
alter table public.hr_params enable row level security;
alter table public.employees enable row level security;
alter table public.employee_private enable row level security;
alter table public.contracts enable row level security;
alter table public.hr_periods enable row level security;
alter table public.timesheets enable row level security;
alter table public.overtime enable row level security;
alter table public.timesheet_days enable row level security;
alter table public.leave_requests enable row level security;

-- Danh mục nhân sự: ai đang hoạt động cũng xem; sửa theo tích ở Hồ sơ nhân viên (địa điểm: thêm cả người nhập chấm công)
create policy p_sel on public.positions for select to authenticated using (is_active_user());
create policy p_ins on public.positions for insert to authenticated with check (has_perm(null, 'hr', 'edit'));
create policy p_upd on public.positions for update to authenticated using (has_perm(null, 'hr', 'edit')) with check (has_perm(null, 'hr', 'edit'));
create policy p_del on public.positions for delete to authenticated using (has_perm(null, 'hr', 'delete'));

create policy p_sel on public.work_sites for select to authenticated using (is_active_user());
create policy p_ins on public.work_sites for insert to authenticated with check (has_perm(null, 'hr', 'edit') or has_perm(null, 'timesheet', 'edit'));
create policy p_upd on public.work_sites for update to authenticated using (has_perm(null, 'hr', 'edit')) with check (has_perm(null, 'hr', 'edit'));
create policy p_del on public.work_sites for delete to authenticated using (has_perm(null, 'hr', 'delete'));

create policy p_sel on public.hr_params for select to authenticated using (is_active_user());
create policy p_ins on public.hr_params for insert to authenticated with check (has_perm(null, 'hr', 'edit'));
create policy p_upd on public.hr_params for update to authenticated using (has_perm(null, 'hr', 'edit')) with check (has_perm(null, 'hr', 'edit'));
create policy p_del on public.hr_params for delete to authenticated using (has_perm(null, 'hr', 'delete'));

-- Hồ sơ: người có Xem ở Hồ sơ / Chấm công / Nghỉ phép thấy danh sách; ai cũng thấy hồ sơ của chính mình
create policy p_sel on public.employees for select to authenticated using (
  has_perm(null, 'hr', 'view') or has_perm(null, 'timesheet', 'view') or has_perm(null, 'leave', 'view') or user_id = auth.uid());
create policy p_ins on public.employees for insert to authenticated with check (has_perm(null, 'hr', 'edit'));
create policy p_upd on public.employees for update to authenticated using (has_perm(null, 'hr', 'edit')) with check (has_perm(null, 'hr', 'edit'));
create policy p_del on public.employees for delete to authenticated using (has_perm(null, 'hr', 'delete'));

create policy p_sel on public.employee_private for select to authenticated using (has_perm(null, 'hr_private', 'view') or employee_id = my_emp());
create policy p_ins on public.employee_private for insert to authenticated with check (has_perm(null, 'hr_private', 'edit'));
create policy p_upd on public.employee_private for update to authenticated using (has_perm(null, 'hr_private', 'edit')) with check (has_perm(null, 'hr_private', 'edit'));
create policy p_del on public.employee_private for delete to authenticated using (has_perm(null, 'hr_private', 'edit'));

create policy p_sel on public.contracts for select to authenticated using (has_perm(null, 'hr', 'view') or employee_id = my_emp());
create policy p_ins on public.contracts for insert to authenticated with check (has_perm(null, 'hr', 'edit'));
create policy p_upd on public.contracts for update to authenticated using (has_perm(null, 'hr', 'edit')) with check (has_perm(null, 'hr', 'edit'));
create policy p_del on public.contracts for delete to authenticated using (has_perm(null, 'hr', 'delete'));

-- Chấm công
create policy p_sel on public.hr_periods for select to authenticated using (has_perm(null, 'timesheet', 'view'));
create policy p_ins on public.hr_periods for insert to authenticated with check (has_perm(null, 'timesheet', 'edit'));
create policy p_upd on public.hr_periods for update to authenticated using (has_perm(null, 'timesheet', 'edit')) with check (has_perm(null, 'timesheet', 'edit'));
create policy p_del on public.hr_periods for delete to authenticated using (has_perm(null, 'timesheet', 'delete'));

create policy p_sel on public.timesheets for select to authenticated using (has_perm(null, 'timesheet', 'view'));
create policy p_ins on public.timesheets for insert to authenticated with check (has_perm(null, 'timesheet', 'edit'));
create policy p_upd on public.timesheets for update to authenticated using (has_perm(null, 'timesheet', 'edit')) with check (has_perm(null, 'timesheet', 'edit'));
create policy p_del on public.timesheets for delete to authenticated using (has_perm(null, 'timesheet', 'delete'));

create policy p_sel on public.overtime for select to authenticated using (has_perm(null, 'timesheet', 'view'));
create policy p_ins on public.overtime for insert to authenticated with check (has_perm(null, 'timesheet', 'edit'));
create policy p_upd on public.overtime for update to authenticated using (has_perm(null, 'timesheet', 'edit')) with check (has_perm(null, 'timesheet', 'edit'));
create policy p_del on public.overtime for delete to authenticated using (has_perm(null, 'timesheet', 'delete'));

-- Chi tiết ngày: nhập lại BCC thay chi tiết của người có trong file → người có Sửa xóa được
create policy p_sel on public.timesheet_days for select to authenticated using (has_perm(null, 'timesheet', 'view'));
create policy p_ins on public.timesheet_days for insert to authenticated with check (has_perm(null, 'timesheet', 'edit'));
create policy p_upd on public.timesheet_days for update to authenticated using (has_perm(null, 'timesheet', 'edit')) with check (has_perm(null, 'timesheet', 'edit'));
create policy p_del on public.timesheet_days for delete to authenticated using (has_perm(null, 'timesheet', 'edit'));

-- Đơn: người có Xem thấy tất cả, nhân viên thấy đơn của mình; tự gửi / sửa / rút đơn chưa duyệt của mình
create policy p_sel on public.leave_requests for select to authenticated using (has_perm(null, 'leave', 'view') or employee_id = my_emp());
create policy p_ins on public.leave_requests for insert to authenticated with check (
  has_perm(null, 'leave', 'edit') or (employee_id = my_emp() and status = 'cho_duyet'));
create policy p_upd on public.leave_requests for update to authenticated
  using (has_perm(null, 'leave', 'edit') or has_perm(null, 'leave', 'approve') or (employee_id = my_emp() and status <> 'da_duyet'))
  with check (has_perm(null, 'leave', 'edit') or has_perm(null, 'leave', 'approve') or (employee_id = my_emp() and status = 'cho_duyet'));
create policy p_del on public.leave_requests for delete to authenticated using (
  has_perm(null, 'leave', 'delete') or (employee_id = my_emp() and status = 'cho_duyet'));

revoke execute on function public.set_hr_period_status(int, text) from public, anon;
grant execute on function public.set_hr_period_status(int, text) to authenticated;

-- ---------- File đính kèm ----------
-- Thư mục trong kho "files": hr-cccd/<mã hồ sơ>/… (ảnh CCCD, cần tích CCCD & ngân hàng), hr-hd/<mã hồ sơ>/… (bản scan hợp đồng)
create or replace function public.can_use_folder(folder text) returns boolean
language sql stable security definer set search_path = public as $$
  select folder = 'catalog'
    or (folder = 'hr-cccd' and has_perm(null, 'hr_private', 'view'))
    or (folder = 'hr-hd' and has_perm(null, 'hr', 'view'))
    or exists (select 1 from projects p where p.id::text = folder and public.in_project(p.id))
$$;
create or replace function public.can_write_folder(folder text) returns boolean
language sql stable security definer set search_path = public as $$
  select case folder
    when 'hr-cccd' then has_perm(null, 'hr_private', 'edit')
    when 'hr-hd' then has_perm(null, 'hr', 'edit')
    else public.can_use_folder(folder) end
$$;
