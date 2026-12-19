-- =====================================================================
-- 010 · Nhân sự đợt 2 – TÍNH LƯƠNG (v0.4)
--
-- Căn cứ (tham số có ngày hiệu lực, đổi luật thì THÊM dòng mới ở "Tham số nhân sự", không sửa code):
--   · Bảo hiểm bắt buộc (Luật BHXH 2024, Luật BHYT, Luật Việc làm): NLĐ 8% BHXH + 1,5% BHYT + 1% BHTN = 10,5%;
--     DN 17,5% BHXH (gồm TNLĐ-BNN 0,5%) + 3% BHYT + 1% BHTN = 21,5%; KPCĐ 2% (DN).
--     Lương đóng BHXH, BHYT tối đa 20 × lương cơ sở (2.340.000 đ → 46.800.000 đ); BHTN tối đa 20 × lương tối thiểu vùng.
--     Lương tối thiểu vùng I từ 01/01/2026: 5.310.000 đ (Nghị định 293/2025/NĐ-CP) – công ty khác vùng thì sửa tham số.
--   · Thuế TNCN từ tiền lương (kỳ tính thuế 2026): giảm trừ bản thân 15.500.000 đ/tháng, người phụ thuộc 6.200.000 đ/người/tháng;
--     biểu lũy tiến 5 bậc (Luật Thuế TNCN 2025, Điều 9): đến 10 tr 5% · 10–30 tr 10% · 30–60 tr 20% · 60–100 tr 30% · trên 100 tr 35%.
--     Phần tiền làm thêm giờ trả cao hơn giờ thường không tính thuế.
-- Cách tính (một nơi: hàm payroll_calc):
--   Ngày công hưởng lương = công thực tế + nghỉ lễ + phép năm + công tác (từ Chấm công & đơn đã duyệt).
--   Lương thời gian = lương cơ bản × ngày công hưởng lương / công định mức của kỳ (làm tròn đồng).
--   Phụ cấp (chịu thuế / không chịu thuế) tính theo tỷ lệ ngày công như lương.
--   Đơn giá giờ = lương cơ bản / công định mức / 8.
--   Tăng ca: giờ tăng ca CBNV (giờ thực) × đơn giá giờ × hệ số TC_CBNV (mặc định 150%);
--            giờ tăng ca CN và HCĐ (file máy chấm công đã nhân hệ số) × đơn giá giờ.
--   Phần miễn thuế của tăng ca: CBNV = phần trên 100%; CN, HCĐ ước theo hệ số TC_CN (mặc định 150%).
--   Thưởng, tạm ứng, khấu trừ khác: nhập tay trên bảng lương (giữ nguyên khi tính lại).
--   Nhân viên thử việc (status thu_viec) không trích bảo hiểm.
-- Quyền: phân hệ "payroll" – Xem: xem bảng lương, lương nhân viên · Sửa: nhập lương, tính bảng lương ·
--        Duyệt: khóa / mở bảng lương. Nhân viên xem phiếu lương của mình khi bảng lương đã khóa.
--
-- Chuyển dữ liệu cũ: chưa có (lương từ HRM chuyển ở bước riêng). Quay lại:
--   drop table payroll_lines, payrolls, employee_salaries, hr_tax_brackets cascade; drop function payroll_calc, payroll_set_status, pit_monthly, hr_param;
--   delete from hr_params where code in (các mã thêm ở mục 1); delete from modules where code = 'payroll';
-- =====================================================================

insert into public.modules(code, name, grp, sort, project_scoped) values ('payroll', 'Tính lương', 'Hành chính – Nhân sự', 94, false);

-- ---------- 1. Tham số ----------
insert into public.hr_params(code, name, value, effective_from) values
  ('BHXH_NLD', 'BHXH người lao động (%)', 8, '2026-01-01'),
  ('BHYT_NLD', 'BHYT người lao động (%)', 1.5, '2026-01-01'),
  ('BHTN_NLD', 'BHTN người lao động (%)', 1, '2026-01-01'),
  ('BHXH_DN', 'BHXH doanh nghiệp, gồm TNLĐ-BNN (%)', 17.5, '2026-01-01'),
  ('BHYT_DN', 'BHYT doanh nghiệp (%)', 3, '2026-01-01'),
  ('BHTN_DN', 'BHTN doanh nghiệp (%)', 1, '2026-01-01'),
  ('KPCD_DN', 'Kinh phí công đoàn doanh nghiệp (%)', 2, '2026-01-01'),
  ('LUONG_CO_SO', 'Lương cơ sở (đ) – trần BHXH, BHYT = 20 lần', 2340000, '2026-01-01'),
  ('LUONG_TT_VUNG', 'Lương tối thiểu vùng của công ty (đ) – trần BHTN = 20 lần', 5310000, '2026-01-01'),
  ('GTGC_BAN_THAN', 'Giảm trừ gia cảnh bản thân (đ/tháng)', 15500000, '2026-01-01'),
  ('GTGC_NPT', 'Giảm trừ mỗi người phụ thuộc (đ/tháng)', 6200000, '2026-01-01'),
  ('TC_CBNV', 'Hệ số tăng ca CBNV – giờ thực (%)', 150, '2026-01-01'),
  ('TC_CN', 'Hệ số bình quân tăng ca CN / HCĐ đã nhân sẵn (%) – để tách phần miễn thuế', 150, '2026-01-01');

create table public.hr_tax_brackets (
  effective_from date not null,
  up_to numeric,                     -- null = bậc cuối
  rate numeric not null,             -- %
  primary key (effective_from, rate)
);
insert into public.hr_tax_brackets values
  ('2026-01-01', 10000000, 5), ('2026-01-01', 30000000, 10), ('2026-01-01', 60000000, 20),
  ('2026-01-01', 100000000, 30), ('2026-01-01', null, 35);

create or replace function public.hr_param(p_code text, p_date date) returns numeric
language sql stable security definer set search_path = public as $$
  select value from hr_params where code = p_code and effective_from <= p_date order by effective_from desc limit 1
$$;

-- Thuế TNCN tháng theo biểu lũy tiến từng phần có hiệu lực tại p_date
create or replace function public.pit_monthly(p_income numeric, p_date date) returns numeric
language sql stable security definer set search_path = public as $$
  with b as (
    select up_to, rate, coalesce(lag(up_to) over (order by up_to nulls last), 0) lo
    from hr_tax_brackets where effective_from = (select max(effective_from) from hr_tax_brackets where effective_from <= p_date))
  select coalesce(round(sum(greatest(0, least(p_income, coalesce(up_to, p_income)) - lo) * rate / 100)), 0) from b where p_income > lo
$$;

-- ---------- 2. Lương nhân viên (lịch sử, theo ngày hiệu lực) ----------
create table public.employee_salaries (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  effective_from date not null,
  base_salary numeric(18,0) not null check (base_salary >= 0),            -- lương cơ bản / tháng (theo HĐLĐ)
  insurance_salary numeric(18,0) not null check (insurance_salary >= 0),  -- lương đóng bảo hiểm
  allowance numeric(18,0) not null default 0 check (allowance >= 0),       -- phụ cấp chịu thuế / tháng
  allowance_free numeric(18,0) not null default 0 check (allowance_free >= 0), -- phụ cấp không chịu thuế (ăn ca, điện thoại theo quy chế…)
  dependents int not null default 0 check (dependents between 0 and 20),   -- số người phụ thuộc đã đăng ký
  note text,
  created_by uuid, created_at timestamptz default now(),
  updated_by uuid, updated_at timestamptz default now(),
  unique (employee_id, effective_from)
);

-- ---------- 3. Bảng lương theo kỳ công ----------
create table public.payrolls (
  id uuid primary key default gen_random_uuid(),
  period_id int not null unique references public.hr_periods(id),
  status text not null default 'draft' check (status in ('draft','locked')),
  calculated_at timestamptz,
  locked_by uuid, locked_at timestamptz,
  note text,
  created_by uuid, created_at timestamptz default now(),
  updated_by uuid, updated_at timestamptz default now()
);
create table public.payroll_lines (
  id uuid primary key default gen_random_uuid(),
  payroll_id uuid not null references public.payrolls(id) on delete cascade,
  employee_id uuid not null references public.employees(id),
  paid_days numeric(8,2) not null default 0,
  std_days numeric(8,2) not null default 0,
  base_salary numeric(18,0) not null default 0,
  time_pay numeric(18,0) not null default 0,
  allowance numeric(18,0) not null default 0,
  allowance_free numeric(18,0) not null default 0,
  ot_pay numeric(18,0) not null default 0,
  ot_free numeric(18,0) not null default 0,        -- phần tăng ca không chịu thuế
  bonus numeric(18,0) not null default 0,          -- nhập tay
  gross numeric(18,0) not null default 0,
  ins_salary numeric(18,0) not null default 0,
  emp_bhxh numeric(18,0) not null default 0, emp_bhyt numeric(18,0) not null default 0, emp_bhtn numeric(18,0) not null default 0,
  co_bhxh numeric(18,0) not null default 0, co_bhyt numeric(18,0) not null default 0, co_bhtn numeric(18,0) not null default 0, co_kpcd numeric(18,0) not null default 0,
  dependents int not null default 0,
  taxable numeric(18,0) not null default 0,         -- thu nhập chịu thuế
  assessable numeric(18,0) not null default 0,      -- thu nhập tính thuế
  pit numeric(18,0) not null default 0,
  advance numeric(18,0) not null default 0,         -- tạm ứng (nhập tay)
  other_deduction numeric(18,0) not null default 0, -- khấu trừ khác (nhập tay)
  net numeric(18,0) not null default 0,             -- thực lĩnh
  company_cost numeric(18,0) not null default 0,    -- tổng chi phí DN = gross + BH DN + KPCĐ
  note text,
  unique (payroll_id, employee_id)
);
create index on public.payroll_lines (employee_id);

-- Không sửa bảng lương đã khóa (chỉ người có Duyệt mở lại bằng payroll_set_status)
create or replace function public.payroll_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare st text;
begin
  select status into st from payrolls where id = coalesce(new.payroll_id, old.payroll_id);
  if st = 'locked' then raise exception 'Bảng lương đã khóa, không sửa được'; end if;
  return coalesce(new, old);
end $$;
create trigger t_guard before insert or update or delete on public.payroll_lines for each row execute function public.payroll_guard();
create or replace function public.payroll_row_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' and old.status = 'locked' then raise exception 'Bảng lương đã khóa, không xóa được'; end if;
  if tg_op = 'UPDATE' and new.status is distinct from old.status and current_setting('hr.payroll_status', true) is distinct from 'on' then
    raise exception 'Đổi trạng thái bằng nút Khóa / Mở bảng lương';
  end if;
  return coalesce(new, old);
end $$;
create trigger t_guard before update or delete on public.payrolls for each row execute function public.payroll_row_guard();

-- Tính (lại) bảng lương của một kỳ: giữ thưởng, tạm ứng, khấu trừ khác, ghi chú đã nhập
create or replace function public.payroll_calc(p_period int) returns uuid
language plpgsql security definer set search_path = public as $$
declare pr payrolls; per hr_periods; d date; r record; pid uuid;
  k_bhxh numeric; k_bhyt numeric; k_bhtn numeric; c_bhxh numeric; c_bhyt numeric; c_bhtn numeric; c_kpcd numeric;
  cap_bh numeric; cap_tn numeric; gt_self numeric; gt_dep numeric; tc_cbnv numeric; tc_cn numeric;
  v record;
begin
  if not has_perm(null, 'payroll', 'edit') then raise exception 'Cần tích Sửa ở Tính lương'; end if;
  select * into per from hr_periods where id = p_period;
  if per.id is null then raise exception 'Không tìm thấy kỳ công'; end if;
  if per.status <> 'khoa' then raise exception 'Kỳ công %/% chưa khóa – khóa kỳ ở Chấm công trước khi tính lương', per.month, per.year; end if;
  if coalesce(per.std_days, 0) <= 0 then raise exception 'Kỳ công chưa có công định mức'; end if;
  d := make_date(per.year, per.month, 1);
  select * into pr from payrolls where period_id = p_period;
  if pr.id is null then insert into payrolls(period_id) values (p_period) returning * into pr; end if;
  if pr.status = 'locked' then raise exception 'Bảng lương đã khóa'; end if;
  pid := pr.id;

  k_bhxh := hr_param('BHXH_NLD', d); k_bhyt := hr_param('BHYT_NLD', d); k_bhtn := hr_param('BHTN_NLD', d);
  c_bhxh := hr_param('BHXH_DN', d); c_bhyt := hr_param('BHYT_DN', d); c_bhtn := hr_param('BHTN_DN', d); c_kpcd := hr_param('KPCD_DN', d);
  cap_bh := 20 * hr_param('LUONG_CO_SO', d); cap_tn := 20 * hr_param('LUONG_TT_VUNG', d);
  gt_self := hr_param('GTGC_BAN_THAN', d); gt_dep := hr_param('GTGC_NPT', d);
  tc_cbnv := coalesce(hr_param('TC_CBNV', d), 150); tc_cn := coalesce(hr_param('TC_CN', d), 150);
  if k_bhxh is null or gt_self is null or cap_bh is null then raise exception 'Thiếu tham số bảo hiểm / giảm trừ có hiệu lực tại %', to_char(d, 'MM/YYYY'); end if;

  -- Bỏ dòng của người không còn trong chấm công kỳ này
  delete from payroll_lines l where l.payroll_id = pid and not exists (select 1 from timesheets t where t.period_id = p_period and t.employee_id = l.employee_id);

  for r in
    select e.id emp, e.status, t.cong_tt + coalesce(t.le, 0) + coalesce(t.phep, 0) + coalesce(t.cong_tac, 0) paid,
      coalesce(o.gio_thuong, 0) h_cbnv, coalesce(o.gio_tc_qd, 0) + coalesce(o.gio_hcd, 0) h_cn,
      s.base_salary, s.insurance_salary, s.allowance, s.allowance_free, s.dependents
    from timesheets t join employees e on e.id = t.employee_id
    left join overtime o on o.period_id = t.period_id and o.employee_id = t.employee_id
    left join lateral (select * from employee_salaries x where x.employee_id = e.id and x.effective_from <= (d + interval '1 month - 1 day')::date
                       order by x.effective_from desc limit 1) s on true
    where t.period_id = p_period
  loop
    select
      round(coalesce(r.base_salary, 0) * r.paid / per.std_days) tp,
      round(coalesce(r.allowance, 0) * r.paid / per.std_days) al,
      round(coalesce(r.allowance_free, 0) * r.paid / per.std_days) af,
      coalesce(r.base_salary, 0) / per.std_days / 8 hourly
    into v;
    declare
      ot1 numeric := round(v.hourly * r.h_cbnv * tc_cbnv / 100);
      ot2 numeric := round(v.hourly * r.h_cn);
      ot numeric := ot1 + ot2;
      otf numeric := round(v.hourly * r.h_cbnv * greatest(tc_cbnv - 100, 0) / 100) + round(ot2 * greatest(1 - 100 / nullif(tc_cn, 0), 0));
      bonus numeric := coalesce((select bonus from payroll_lines where payroll_id = pid and employee_id = r.emp), 0);
      adv numeric := coalesce((select advance from payroll_lines where payroll_id = pid and employee_id = r.emp), 0);
      oth numeric := coalesce((select other_deduction from payroll_lines where payroll_id = pid and employee_id = r.emp), 0);
      ins boolean := r.status <> 'thu_viec' and coalesce(r.insurance_salary, 0) > 0;
      bh numeric := least(coalesce(r.insurance_salary, 0), cap_bh);
      tn numeric := least(coalesce(r.insurance_salary, 0), cap_tn);
      e1 numeric; e2 numeric; e3 numeric; gross numeric; taxable numeric; assess numeric; pit numeric;
    begin
      e1 := case when ins then round(bh * k_bhxh / 100) else 0 end;
      e2 := case when ins then round(bh * k_bhyt / 100) else 0 end;
      e3 := case when ins then round(tn * k_bhtn / 100) else 0 end;
      gross := v.tp + v.al + v.af + ot + bonus;
      taxable := gross - v.af - otf;
      assess := greatest(0, taxable - e1 - e2 - e3 - gt_self - coalesce(r.dependents, 0) * gt_dep);
      pit := pit_monthly(assess, d);
      insert into payroll_lines as l (payroll_id, employee_id, paid_days, std_days, base_salary, time_pay, allowance, allowance_free, ot_pay, ot_free, bonus,
        gross, ins_salary, emp_bhxh, emp_bhyt, emp_bhtn, co_bhxh, co_bhyt, co_bhtn, co_kpcd, dependents, taxable, assessable, pit, advance, other_deduction, net, company_cost)
      values (pid, r.emp, r.paid, per.std_days, coalesce(r.base_salary, 0), v.tp, v.al, v.af, ot, otf, bonus,
        gross, case when ins then bh else 0 end, e1, e2, e3,
        case when ins then round(bh * c_bhxh / 100) else 0 end, case when ins then round(bh * c_bhyt / 100) else 0 end,
        case when ins then round(tn * c_bhtn / 100) else 0 end, case when ins then round(bh * c_kpcd / 100) else 0 end,
        coalesce(r.dependents, 0), taxable, assess, pit, adv, oth,
        gross - e1 - e2 - e3 - pit - adv - oth,
        gross + case when ins then round(bh * c_bhxh / 100) + round(bh * c_bhyt / 100) + round(tn * c_bhtn / 100) + round(bh * c_kpcd / 100) else 0 end)
      on conflict (payroll_id, employee_id) do update set
        paid_days = excluded.paid_days, std_days = excluded.std_days, base_salary = excluded.base_salary, time_pay = excluded.time_pay,
        allowance = excluded.allowance, allowance_free = excluded.allowance_free, ot_pay = excluded.ot_pay, ot_free = excluded.ot_free,
        gross = excluded.gross, ins_salary = excluded.ins_salary, emp_bhxh = excluded.emp_bhxh, emp_bhyt = excluded.emp_bhyt, emp_bhtn = excluded.emp_bhtn,
        co_bhxh = excluded.co_bhxh, co_bhyt = excluded.co_bhyt, co_bhtn = excluded.co_bhtn, co_kpcd = excluded.co_kpcd, dependents = excluded.dependents,
        taxable = excluded.taxable, assessable = excluded.assessable, pit = excluded.pit, net = excluded.net, company_cost = excluded.company_cost;
    end;
  end loop;
  update payrolls set calculated_at = now() where id = pid;
  return pid;
end $$;

-- Sửa thưởng / tạm ứng / khấu trừ trên bảng lương rồi tính lại thuế, thực lĩnh của dòng đó
create or replace function public.payroll_adjust(p_line uuid, p_bonus numeric, p_advance numeric, p_other numeric, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare l payroll_lines; per hr_periods; d date;
begin
  if not has_perm(null, 'payroll', 'edit') then raise exception 'Cần tích Sửa ở Tính lương'; end if;
  if coalesce(p_bonus, 0) < 0 or coalesce(p_advance, 0) < 0 or coalesce(p_other, 0) < 0 then raise exception 'Số tiền không được âm'; end if;
  select * into l from payroll_lines where id = p_line;
  select h.* into per from hr_periods h join payrolls p on p.period_id = h.id where p.id = l.payroll_id;
  d := make_date(per.year, per.month, 1);
  l.gross := l.gross - l.bonus + round(coalesce(p_bonus, 0));
  l.taxable := l.taxable - l.bonus + round(coalesce(p_bonus, 0));
  l.assessable := greatest(0, l.taxable - l.emp_bhxh - l.emp_bhyt - l.emp_bhtn - hr_param('GTGC_BAN_THAN', d) - l.dependents * hr_param('GTGC_NPT', d));
  l.pit := pit_monthly(l.assessable, d);
  l.company_cost := l.company_cost - l.bonus + round(coalesce(p_bonus, 0));
  update payroll_lines set bonus = round(coalesce(p_bonus, 0)), advance = round(coalesce(p_advance, 0)), other_deduction = round(coalesce(p_other, 0)), note = p_note,
    gross = l.gross, taxable = l.taxable, assessable = l.assessable, pit = l.pit, company_cost = l.company_cost,
    net = l.gross - l.emp_bhxh - l.emp_bhyt - l.emp_bhtn - l.pit - round(coalesce(p_advance, 0)) - round(coalesce(p_other, 0))
  where id = p_line;
end $$;

create or replace function public.payroll_set_status(p_payroll uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not has_perm(null, 'payroll', 'approve') then raise exception 'Cần tích Duyệt ở Tính lương để khóa / mở bảng lương'; end if;
  if p_status not in ('draft','locked') then raise exception 'Trạng thái không hợp lệ'; end if;
  perform set_config('hr.payroll_status', 'on', true);
  update payrolls set status = p_status, locked_by = case when p_status = 'locked' then auth.uid() end,
    locked_at = case when p_status = 'locked' then now() end where id = p_payroll;
end $$;

do $$
declare f text;
begin
  foreach f in array array['payroll_calc(int)','payroll_adjust(uuid, numeric, numeric, numeric, text)','payroll_set_status(uuid, text)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ---------- 4. Trigger, RLS ----------
create trigger t_stamp before insert or update on public.employee_salaries for each row execute function public.stamp();
create trigger t_stamp before insert or update on public.payrolls for each row execute function public.stamp();
create trigger t_log after insert or update or delete on public.employee_salaries for each row execute function public.log_change();
create trigger t_log after insert or update or delete on public.payrolls for each row execute function public.log_change();

alter table public.hr_tax_brackets enable row level security;
alter table public.employee_salaries enable row level security;
alter table public.payrolls enable row level security;
alter table public.payroll_lines enable row level security;
create policy p_sel on public.hr_tax_brackets for select to authenticated using (is_active_user());
create policy p_all on public.hr_tax_brackets for all to authenticated using (is_admin()) with check (is_admin());
create policy p_sel on public.employee_salaries for select to authenticated using (has_perm(null, 'payroll', 'view') or employee_id = my_emp());
create policy p_ins on public.employee_salaries for insert to authenticated with check (has_perm(null, 'payroll', 'edit'));
create policy p_upd on public.employee_salaries for update to authenticated using (has_perm(null, 'payroll', 'edit')) with check (has_perm(null, 'payroll', 'edit'));
create policy p_del on public.employee_salaries for delete to authenticated using (has_perm(null, 'payroll', 'delete'));
create policy p_sel on public.payrolls for select to authenticated using (has_perm(null, 'payroll', 'view') or (status = 'locked' and my_emp() is not null));
create policy p_del on public.payrolls for delete to authenticated using (has_perm(null, 'payroll', 'delete'));
create policy p_sel on public.payroll_lines for select to authenticated using (
  has_perm(null, 'payroll', 'view') or (employee_id = my_emp() and exists (select 1 from payrolls p where p.id = payroll_id and p.status = 'locked')));
-- Tham số lương: chỉ người có Sửa ở Tính lương (tham số phép năm vẫn theo Hồ sơ nhân viên như 004)
drop policy if exists p_ins on public.hr_params;
drop policy if exists p_upd on public.hr_params;
create policy p_ins on public.hr_params for insert to authenticated with check (
  case when code = 'PHEP_NAM' then has_perm(null, 'hr', 'edit') else has_perm(null, 'payroll', 'edit') end);
create policy p_upd on public.hr_params for update to authenticated using (
  case when code = 'PHEP_NAM' then has_perm(null, 'hr', 'edit') else has_perm(null, 'payroll', 'edit') end) with check (
  case when code = 'PHEP_NAM' then has_perm(null, 'hr', 'edit') else has_perm(null, 'payroll', 'edit') end);
