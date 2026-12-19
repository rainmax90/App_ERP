-- =====================================================================
-- 008 · Công nợ – Kế toán (v0.4): NHẬP DỮ LIỆU TỪ EXCEL (app kế toán riêng là sổ chính thức)
--
-- Theo chế độ kế toán doanh nghiệp Việt Nam – Thông tư 99/2025/TT-BTC (hiệu lực 01/01/2026, thay Thông tư 200/2014):
--   · Hệ thống tài khoản KHÔNG gõ sẵn trong ERP: nhập từ file "Danh mục tài khoản" xuất ra từ app kế toán
--     (để luôn khớp tài khoản chi tiết công ty đang dùng; tài khoản cấp 1 theo Phụ lục II TT99).
--   · Bút toán dạng định khoản kép: mỗi dòng = TK Nợ / TK Có / Số tiền (đồng, làm tròn đồng). Nợ luôn = Có.
--   · Chỉ hạch toán vào tài khoản chi tiết (tài khoản không có tài khoản con).
--   · Số dư đầu năm: tổng dư Nợ = tổng dư Có; tài khoản theo dõi đối tượng (131, 331, 141…) nhập theo từng đối tượng.
--   · Báo cáo trong ERP là số quản trị đọc lại từ dữ liệu đã nhập (Bảng cân đối số phát sinh, Sổ chi tiết tài khoản,
--     Tổng hợp công nợ, Chi phí – doanh thu theo công trình); báo cáo tài chính nộp cơ quan nhà nước lập ở app kế toán.
--   · Nhập lại một kỳ = thay toàn bộ bút toán trong khoảng ngày đó (một giao dịch, lỗi thì không đổi gì).
-- Quyền: phân hệ "finance" – Xem: xem báo cáo · Sửa: nhập file · Xóa: xóa lần nhập.
--
-- Chuyển dữ liệu cũ: chưa có. Quay lại: drop table acc_entries, acc_opening, acc_imports, acc_accounts cascade;
--   drop function acc_import, acc_opening_at, acc_trial_balance, acc_ledger, acc_partner_balance, acc_project_report, acc_dashboard.
-- =====================================================================

update public.modules set name = 'Công nợ – Kế toán (nhập từ app kế toán)' where code = 'finance';

create table public.acc_accounts (
  code text primary key check (code ~ '^[0-9]{3}[0-9A-Za-z_.]*$'),
  name text not null,
  parent_code text references public.acc_accounts(code) on update cascade,
  balance_side text not null default 'DC' check (balance_side in ('D','C','DC')),   -- dư Nợ / dư Có / lưỡng tính
  track_partner boolean not null default false,                                     -- theo dõi chi tiết đối tượng
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table public.acc_imports (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('accounts','opening','journal')),
  file_name text,
  from_date date, to_date date,      -- bút toán: khoảng ngày được thay
  year int,                          -- số dư đầu năm
  row_count int not null default 0,
  total_amount numeric(20,0) not null default 0,
  note text,
  created_by uuid default auth.uid(), created_at timestamptz not null default now()
);

create table public.acc_opening (
  id bigserial primary key,
  import_id uuid not null references public.acc_imports(id) on delete cascade,
  year int not null,
  account text not null references public.acc_accounts(code) on update cascade,
  partner_code text not null default '',
  partner_id uuid references public.partners(id) on delete set null,
  debit numeric(18,0) not null default 0 check (debit >= 0),
  credit numeric(18,0) not null default 0 check (credit >= 0)
);
create index on public.acc_opening (year, account);

create table public.acc_entries (
  id bigserial primary key,
  import_id uuid not null references public.acc_imports(id) on delete cascade,
  date date not null,                              -- ngày hạch toán
  voucher_no text,
  voucher_date date,
  description text,
  debit_account text not null references public.acc_accounts(code) on update cascade,
  credit_account text not null references public.acc_accounts(code) on update cascade,
  amount numeric(18,0) not null check (amount > 0),
  debit_partner_code text not null default '',
  credit_partner_code text not null default '',
  debit_partner_id uuid references public.partners(id) on delete set null,
  credit_partner_id uuid references public.partners(id) on delete set null,
  project_code text not null default '',           -- công trình / vụ việc (khớp mã dự án ERP, vd. TS-Mas-004)
  project_id uuid references public.projects(id) on delete set null,
  cost_item text,                                  -- khoản mục chi phí
  constraint acc_entries_sides_chk check (debit_account <> credit_account)
);
create index on public.acc_entries (date);
create index on public.acc_entries (debit_account, date);
create index on public.acc_entries (credit_account, date);
create index on public.acc_entries (project_code);

-- Tài khoản chi tiết = không có tài khoản con
create view public.v_acc_accounts with (security_invoker = true) as
select a.*, length(a.code) - 2 as level_hint,
  not exists (select 1 from public.acc_accounts c where c.parent_code = a.code) as is_detail
from public.acc_accounts a;

-- ---------- RLS: đọc theo Xem ở finance; ghi chỉ qua hàm acc_import (kiểm tra đủ quy tắc) ----------
alter table public.acc_accounts enable row level security;
alter table public.acc_imports enable row level security;
alter table public.acc_opening enable row level security;
alter table public.acc_entries enable row level security;
create policy p_sel on public.acc_accounts for select to authenticated using (has_perm(null, 'finance', 'view'));
create policy p_sel on public.acc_imports for select to authenticated using (has_perm(null, 'finance', 'view'));
create policy p_del on public.acc_imports for delete to authenticated using (has_perm(null, 'finance', 'delete'));
create policy p_sel on public.acc_opening for select to authenticated using (has_perm(null, 'finance', 'view'));
create policy p_sel on public.acc_entries for select to authenticated using (has_perm(null, 'finance', 'view'));
create trigger t_log after insert or delete on public.acc_imports for each row execute function public.log_change();

-- ---------- Nhập file ----------
-- p_kind 'accounts': p_rows [{code, name, balance_side, track_partner}]
-- p_kind 'opening' : p_meta {year, file_name}; p_rows [{account, partner_code, debit, credit}]
-- p_kind 'journal' : p_meta {from_date, to_date, file_name}; p_rows [{date, voucher_no, voucher_date, description,
--                    debit_account, credit_account, amount, debit_partner_code, credit_partner_code, project_code, cost_item}]
create or replace function public.acc_import(p_kind text, p_meta jsonb, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare imp uuid; n int; tot numeric; bad text; d1 date; d2 date; y int; td numeric; tc numeric;
begin
  if not has_perm(null, 'finance', 'edit') then raise exception 'Cần tích Sửa ở Công nợ – Kế toán để nhập file'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'File không có dòng dữ liệu'; end if;
  n := jsonb_array_length(p_rows);

  if p_kind = 'accounts' then
    select x->>'code' into bad from jsonb_array_elements(p_rows) x
      where coalesce(x->>'code', '') !~ '^[0-9]{3}[0-9A-Za-z_.]*$' or coalesce(trim(x->>'name'), '') = '' limit 1;
    if found then raise exception 'Số hiệu tài khoản "%" không hợp lệ hoặc thiếu tên (số hiệu bắt đầu bằng 3 chữ số)', bad; end if;
    insert into acc_accounts(code, name, balance_side, track_partner, updated_at)
    select distinct on (x->>'code') x->>'code', trim(x->>'name'),
      coalesce(nullif(x->>'balance_side', ''), 'DC'), coalesce((x->>'track_partner')::boolean, false), now()
    from jsonb_array_elements(p_rows) x
    on conflict (code) do update set name = excluded.name, balance_side = excluded.balance_side,
      track_partner = excluded.track_partner, active = true, updated_at = now();
    -- Tài khoản cha = tài khoản có số hiệu là phần đầu dài nhất
    update acc_accounts a set parent_code = (
      select p.code from acc_accounts p where a.code like p.code || '%' and p.code <> a.code order by length(p.code) desc limit 1);
    insert into acc_imports(kind, file_name, row_count, note) values ('accounts', p_meta->>'file_name', n, 'Danh mục tài khoản') returning id into imp;
    return jsonb_build_object('import_id', imp, 'rows', n);
  end if;

  if p_kind = 'opening' then
    y := (p_meta->>'year')::int;
    if y is null or y < 2000 or y > 2100 then raise exception 'Năm số dư không hợp lệ'; end if;
    select x->>'account' into bad from jsonb_array_elements(p_rows) x
      where not exists (select 1 from v_acc_accounts a where a.code = x->>'account' and a.is_detail) limit 1;
    if found then raise exception 'Tài khoản "%" chưa có trong danh mục hoặc không phải tài khoản chi tiết', bad; end if;
    select sum(coalesce((x->>'debit')::numeric, 0)), sum(coalesce((x->>'credit')::numeric, 0)) into td, tc from jsonb_array_elements(p_rows) x;
    if round(td) <> round(tc) then
      raise exception 'Số dư đầu năm lệch: tổng dư Nợ % ≠ tổng dư Có % (chênh %)', to_char(td, 'FM999G999G999G999G999'), to_char(tc, 'FM999G999G999G999G999'), to_char(td - tc, 'FM999G999G999G999G990');
    end if;
    delete from acc_imports where kind = 'opening' and year = y;
    insert into acc_imports(kind, file_name, year, row_count, total_amount, note) values ('opening', p_meta->>'file_name', y, n, round(td), 'Số dư đầu năm ' || y) returning id into imp;
    insert into acc_opening(import_id, year, account, partner_code, partner_id, debit, credit)
    select imp, y, x->>'account', coalesce(trim(x->>'partner_code'), ''),
      (select id from partners where code = trim(x->>'partner_code')),
      round(coalesce((x->>'debit')::numeric, 0)), round(coalesce((x->>'credit')::numeric, 0))
    from jsonb_array_elements(p_rows) x;
    return jsonb_build_object('import_id', imp, 'rows', n, 'total', round(td));
  end if;

  if p_kind = 'journal' then
    d1 := (p_meta->>'from_date')::date; d2 := (p_meta->>'to_date')::date;
    if d1 is null or d2 is null or d2 < d1 then raise exception 'Khoảng ngày của lần nhập không hợp lệ'; end if;
    select x->>'date' into bad from jsonb_array_elements(p_rows) x where (x->>'date')::date not between d1 and d2 limit 1;
    if found then raise exception 'Có bút toán ngày % nằm ngoài khoảng % – %', bad, to_char(d1, 'DD/MM/YYYY'), to_char(d2, 'DD/MM/YYYY'); end if;
    select coalesce(x->>'debit_account', '') || ' / ' || coalesce(x->>'credit_account', '') into bad from jsonb_array_elements(p_rows) x
      where not exists (select 1 from v_acc_accounts a where a.code = x->>'debit_account' and a.is_detail)
         or not exists (select 1 from v_acc_accounts a where a.code = x->>'credit_account' and a.is_detail) limit 1;
    if found then raise exception 'Định khoản Nợ / Có "%" dùng tài khoản chưa có trong danh mục hoặc không phải tài khoản chi tiết', bad; end if;
    select x->>'voucher_no' into bad from jsonb_array_elements(p_rows) x where coalesce((x->>'amount')::numeric, 0) <= 0 limit 1;
    if found then raise exception 'Chứng từ "%" có số tiền không lớn hơn 0', coalesce(bad, '(không số)'); end if;
    select x->>'voucher_no' into bad from jsonb_array_elements(p_rows) x where x->>'debit_account' = x->>'credit_account' limit 1;
    if found then raise exception 'Chứng từ "%" có TK Nợ trùng TK Có', coalesce(bad, '(không số)'); end if;

    -- Thay toàn bộ bút toán trong khoảng ngày (xóa lần nhập cũ nằm trọn trong khoảng; phần lệch khoảng thì xóa từng dòng)
    delete from acc_entries where date between d1 and d2;
    delete from acc_imports i where i.kind = 'journal' and not exists (select 1 from acc_entries e where e.import_id = i.id);
    select sum(round((x->>'amount')::numeric)) into tot from jsonb_array_elements(p_rows) x;
    insert into acc_imports(kind, file_name, from_date, to_date, row_count, total_amount, note)
    values ('journal', p_meta->>'file_name', d1, d2, n, tot, 'Bút toán ' || to_char(d1, 'DD/MM/YYYY') || ' – ' || to_char(d2, 'DD/MM/YYYY')) returning id into imp;
    insert into acc_entries(import_id, date, voucher_no, voucher_date, description, debit_account, credit_account, amount,
      debit_partner_code, credit_partner_code, debit_partner_id, credit_partner_id, project_code, project_id, cost_item)
    select imp, (x->>'date')::date, nullif(trim(x->>'voucher_no'), ''), nullif(x->>'voucher_date', '')::date, x->>'description',
      x->>'debit_account', x->>'credit_account', round((x->>'amount')::numeric),
      coalesce(trim(x->>'debit_partner_code'), ''), coalesce(trim(x->>'credit_partner_code'), ''),
      (select id from partners where code = trim(x->>'debit_partner_code')), (select id from partners where code = trim(x->>'credit_partner_code')),
      coalesce(trim(x->>'project_code'), ''), (select id from projects where code = trim(x->>'project_code')), nullif(trim(x->>'cost_item'), '')
    from jsonb_array_elements(p_rows) x;
    return jsonb_build_object('import_id', imp, 'rows', n, 'total', tot);
  end if;

  raise exception 'Loại dữ liệu nhập không hợp lệ';
end $$;
revoke execute on function public.acc_import(text, jsonb, jsonb) from public, anon;
grant execute on function public.acc_import(text, jsonb, jsonb) to authenticated;

-- ---------- Báo cáo (chạy với quyền người xem, RLS áp dụng) ----------
-- Số dư đầu ngày p_date theo tài khoản + đối tượng: số dư đầu năm gần nhất (≤ năm p_date) + phát sinh từ đầu năm đó tới trước p_date
create or replace function public.acc_opening_at(p_date date)
returns table(account text, partner_code text, net numeric)
language sql stable security invoker set search_path = public as $$
  with b as (select max(year) y from acc_opening where year <= extract(year from p_date)::int),
  s as (select coalesce(make_date((select y from b), 1, 1), '0001-01-01'::date) d0)
  select account, partner_code, sum(net) from (
    select o.account, o.partner_code, o.debit - o.credit net from acc_opening o where o.year = (select y from b)
    union all
    select e.debit_account, e.debit_partner_code, e.amount from acc_entries e where e.date >= (select d0 from s) and e.date < p_date
    union all
    select e.credit_account, e.credit_partner_code, -e.amount from acc_entries e where e.date >= (select d0 from s) and e.date < p_date
  ) t group by 1, 2
$$;

-- Bảng cân đối số phát sinh (tài khoản chi tiết; web cộng lên cấp cha).
-- Tài khoản theo dõi đối tượng / lưỡng tính: số dư trình bày cả hai bên theo từng đối tượng (không bù trừ).
create or replace function public.acc_trial_balance(p_from date, p_to date)
returns table(account text, open_debit numeric, open_credit numeric, debit numeric, credit numeric, close_debit numeric, close_credit numeric)
language sql stable security invoker set search_path = public as $$
  with o as (select * from acc_opening_at(p_from)),
  m as (
    select debit_account account, debit_partner_code partner_code, amount d, 0::numeric c from acc_entries where date between p_from and p_to
    union all
    select credit_account, credit_partner_code, 0, amount from acc_entries where date between p_from and p_to),
  k as (
    select coalesce(o.account, mm.account) account, coalesce(o.partner_code, mm.partner_code) partner_code,
      coalesce(o.net, 0) onet, coalesce(mm.d, 0) d, coalesce(mm.c, 0) c
    from o full join (select account, partner_code, sum(d) d, sum(c) c from m group by 1, 2) mm
      on mm.account = o.account and mm.partner_code = o.partner_code),
  -- tài khoản không theo dõi đối tượng: gộp mọi đối tượng thành một số dư
  g as (
    select k.account, case when a.track_partner or a.balance_side = 'DC' then k.partner_code else '' end pk,
      sum(onet) onet, sum(d) d, sum(c) c
    from k join acc_accounts a on a.code = k.account group by 1, 2)
  select account,
    sum(greatest(onet, 0)), sum(greatest(-onet, 0)), sum(d), sum(c),
    sum(greatest(onet + d - c, 0)), sum(greatest(-(onet + d - c), 0))
  from g group by account
  having sum(abs(onet)) + sum(d) + sum(c) + sum(abs(onet + d - c)) <> 0
  order by account
$$;

-- Sổ chi tiết tài khoản (tài khoản và các tài khoản con), có thể lọc một đối tượng
create or replace function public.acc_ledger(p_account text, p_from date, p_to date, p_partner text default null)
returns table(id bigint, date date, voucher_no text, voucher_date date, description text, account text, contra text,
              partner_code text, project_code text, debit numeric, credit numeric)
language sql stable security invoker set search_path = public as $$
  select e.id, e.date, e.voucher_no, e.voucher_date, e.description, e.debit_account, e.credit_account, e.debit_partner_code, e.project_code, e.amount, 0
  from acc_entries e where e.date between p_from and p_to and e.debit_account like p_account || '%'
    and (p_partner is null or e.debit_partner_code = p_partner)
  union all
  select e.id, e.date, e.voucher_no, e.voucher_date, e.description, e.credit_account, e.debit_account, e.credit_partner_code, e.project_code, 0, e.amount
  from acc_entries e where e.date between p_from and p_to and e.credit_account like p_account || '%'
    and (p_partner is null or e.credit_partner_code = p_partner)
  order by 2, 3, 1
$$;

-- Tổng hợp công nợ theo đối tượng (vd. 131 phải thu khách hàng, 331 phải trả người bán)
create or replace function public.acc_partner_balance(p_account text, p_from date, p_to date)
returns table(partner_code text, partner_id uuid, partner_name text, open_net numeric, debit numeric, credit numeric, close_net numeric)
language sql stable security invoker set search_path = public as $$
  with o as (select partner_code, sum(net) net from acc_opening_at(p_from) where account like p_account || '%' group by 1),
  m as (
    select pc, sum(d) d, sum(c) c from (
      select debit_partner_code pc, amount d, 0::numeric c from acc_entries where date between p_from and p_to and debit_account like p_account || '%'
      union all
      select credit_partner_code, 0, amount from acc_entries where date between p_from and p_to and credit_account like p_account || '%') t group by 1)
  select coalesce(o.partner_code, m.pc) pc, p.id, p.name, coalesce(o.net, 0), coalesce(m.d, 0), coalesce(m.c, 0),
    coalesce(o.net, 0) + coalesce(m.d, 0) - coalesce(m.c, 0)
  from o full join m on m.pc = o.partner_code
  left join partners p on p.code = coalesce(o.partner_code, m.pc)
  where coalesce(o.net, 0) <> 0 or coalesce(m.d, 0) <> 0 or coalesce(m.c, 0) <> 0
  order by 1
$$;

-- Chi phí – doanh thu theo công trình (bỏ bút toán kết chuyển với TK 911 để không triệt tiêu số liệu)
--   NVL trực tiếp = Nợ 621 · Nhân công TT = Nợ 622 · Máy thi công = Nợ 623 · SX chung = Nợ 627
--   Doanh thu = Có 511 − Nợ 511 · Giá vốn = Nợ 632 − Có 632
create or replace function public.acc_project_report(p_from date, p_to date)
returns table(project_code text, project_id uuid, project_name text, c621 numeric, c622 numeric, c623 numeric, c627 numeric, revenue numeric, cogs numeric)
language sql stable security invoker set search_path = public as $$
  select e.project_code, max(pr.id::text)::uuid, max(pr.name),
    sum(case when e.debit_account like '621%' then e.amount else 0 end),
    sum(case when e.debit_account like '622%' then e.amount else 0 end),
    sum(case when e.debit_account like '623%' then e.amount else 0 end),
    sum(case when e.debit_account like '627%' then e.amount else 0 end),
    sum(case when e.credit_account like '511%' and e.debit_account not like '911%' then e.amount
             when e.debit_account like '511%' and e.credit_account not like '911%' then -e.amount else 0 end),
    sum(case when e.debit_account like '632%' and e.credit_account not like '911%' then e.amount
             when e.credit_account like '632%' and e.debit_account not like '911%' then -e.amount else 0 end)
  from acc_entries e left join projects pr on pr.code = e.project_code
  where e.date between p_from and p_to and e.project_code <> ''
  group by e.project_code order by e.project_code
$$;

-- Chỉ số trang Kế toán tại ngày p_date (cuối ngày)
create or replace function public.acc_dashboard(p_date date)
returns table(cash numeric, receivable numeric, payable numeric, revenue_ytd numeric, last_entry date)
language sql stable security invoker set search_path = public as $$
  with tb as (select * from acc_trial_balance(make_date(extract(year from p_date)::int, 1, 1), p_date))
  select
    (select coalesce(sum(close_debit - close_credit), 0) from tb where account like '11%'),
    (select coalesce(sum(close_debit), 0) from tb where account like '131%'),
    (select coalesce(sum(close_credit), 0) from tb where account like '331%'),
    (select coalesce(sum(case when credit_account like '511%' and debit_account not like '911%' then amount
                              when debit_account like '511%' and credit_account not like '911%' then -amount else 0 end), 0)
       from acc_entries where date between make_date(extract(year from p_date)::int, 1, 1) and p_date),
    (select max(date) from acc_entries)
$$;
