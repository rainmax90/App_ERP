-- =====================================================================
-- 007 · Các phân hệ nghiệp vụ (v0.4): Kinh doanh & Đấu thầu · Thiết kế – BOQ · Thanh quyết toán ·
--       Mua hàng – XNK · Tổng kho · Nhà máy
--
-- Khung chứng từ dùng chung (một nơi, mọi phân hệ dùng lại):
--   · Bảng doc_types khai báo mỗi loại chứng từ: phân hệ (mã quyền), tiền tố số, trạng thái còn sửa được,
--     trạng thái cần tích Duyệt khi chuyển vào / chuyển ra.
--   · Trigger doc_guard: tự đánh số PREFIX-YYMM-0001; chỉ sửa / xóa khi còn ở trạng thái sửa được;
--     đổi trạng thái kiểm quyền Sửa / Duyệt theo dự án; ghi người & giờ đổi trạng thái.
--   · Trigger doc_line_guard: dòng chi tiết chỉ sửa khi chứng từ cha ở trạng thái cho phép.
--   · RLS sinh theo cùng một khuôn: Xem / Sửa / Xóa theo phân hệ (+ dự án nếu phân hệ theo dự án).
-- Số lượng tối đa 2 số lẻ; thành tiền = làm tròn từng dòng (đồng) rồi mới cộng.
-- Tổng kho / Nhà máy chỉ quản lý SỐ LƯỢNG (giá vốn tính ở app kế toán).
--
-- Chuyển dữ liệu cũ: chưa có dữ liệu (các phân hệ mới). Danh mục vật tư thêm loại 'TP' (thành phẩm / hàng hóa),
--   không ảnh hưởng mã VT / CCDC / TS đang có.
-- Quay lại: drop các bảng mục 2–7 (cascade), drop table doc_types; drop function doc_guard, doc_line_guard,
--   next_doc_no, doc_status_vi, wh_check, opportunity_to_project, claim_fill; trả lại ràng buộc items_kind_check như 002.
-- =====================================================================

-- ---------- 1. Khung chứng từ dùng chung ----------
create table public.doc_types (
  tbl text primary key,
  module text not null references public.modules(code),
  prefix text,                                   -- null: lấy theo cột "type" của chứng từ (phiếu kho)
  editable text[] not null,                      -- trạng thái còn sửa / xóa được; phần tử đầu = trạng thái khi tạo
  enter_approve text[] not null default '{}',    -- chuyển VÀO các trạng thái này cần tích Duyệt
  leave_approve text[] not null default '{}'     -- chuyển RA khỏi các trạng thái này cần tích Duyệt
);
alter table public.doc_types enable row level security;
create policy p_sel on public.doc_types for select to authenticated using (true);

create or replace function public.doc_status_vi(s text) returns text language sql immutable as $$
  select case s
    when 'draft' then 'Nháp' when 'sent' then 'Đã gửi' when 'submitted' then 'Đã gửi duyệt' when 'approved' then 'Đã duyệt'
    when 'active' then 'Đang hiệu lực' when 'closed' then 'Đã đóng' when 'cancelled' then 'Đã hủy' when 'won' then 'Thắng'
    when 'lost' then 'Thua / dừng' when 'ordered' then 'Đã đặt hàng' when 'done' then 'Hoàn thành' when 'posted' then 'Đã ghi sổ'
    when 'planned' then 'Kế hoạch' when 'released' then 'Đã phát lệnh' when 'in_progress' then 'Đang sản xuất' when 'paid' then 'Đã thanh toán'
    when 'superseded' then 'Đã thay thế' when 'shipping' then 'Đang vận chuyển' when 'arrived' then 'Đã về cảng'
    when 'cleared' then 'Đã thông quan' when 'received' then 'Đã nhập kho' when 'lead' then 'Tiếp cận' when 'survey' then 'Khảo sát & tư vấn'
    when 'quote' then 'Báo giá' when 'bid' then 'Đấu thầu' when 'negotiate' then 'Thương thảo HĐ' else s end
$$;

create or replace function public.next_doc_no(p_prefix text, p_date date) returns text
language plpgsql security definer set search_path = public as $$
declare k text := 'D|' || p_prefix || '|' || to_char(p_date, 'YYMM'); v int;
begin
  insert into counters(key, n) values (k, 1) on conflict (key) do update set n = counters.n + 1 returning counters.n into v;
  return p_prefix || '-' || to_char(p_date, 'YYMM') || '-' || lpad(v::text, 4, '0');
end $$;

create or replace function public.doc_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare d doc_types; o jsonb; n jsonb; proj uuid; need text;
begin
  select * into d from doc_types where tbl = tg_table_name;
  if d.tbl is null then raise exception 'Chưa khai báo loại chứng từ %', tg_table_name; end if;

  if tg_op = 'DELETE' then
    if not (old.status = any(d.editable)) then
      raise exception 'Chứng từ % đang "%", không xóa được', coalesce(old.no, ''), doc_status_vi(old.status);
    end if;
    return old;
  end if;

  n := to_jsonb(new);
  if tg_op = 'INSERT' then
    if new.status is null then new.status := d.editable[1]; end if;
    if not (new.status = any(d.editable)) then
      raise exception 'Chứng từ mới phải ở trạng thái "%"', doc_status_vi(d.editable[1]);
    end if;
    if new.no is null or new.no = '' then
      new.no := next_doc_no(coalesce(d.prefix, n->>'type'), coalesce((n->>'date')::date, current_date));
    end if;
    return new;
  end if;

  o := to_jsonb(old);
  if new.no is distinct from old.no then raise exception 'Không đổi được số chứng từ'; end if;
  proj := coalesce(n->>'project_id', o->>'project_id')::uuid;
  if new.status is distinct from old.status then
    need := case when new.status = any(d.enter_approve) or old.status = any(d.leave_approve) then 'approve' else 'edit' end;
    if not has_perm(proj, d.module, need) then
      raise exception 'Cần tích % để chuyển "%" → "%"', case need when 'approve' then 'Duyệt' else 'Sửa' end,
        doc_status_vi(old.status), doc_status_vi(new.status);
    end if;
    new.status_by := auth.uid();
    new.status_at := now();
  else
    if not has_perm(proj, d.module, 'edit') then raise exception 'Bạn không có quyền Sửa chứng từ này'; end if;
    if not (old.status = any(d.editable))
       and (n - array['updated_at', 'updated_by']) is distinct from (o - array['updated_at', 'updated_by']) then
      raise exception 'Chứng từ % đang "%", không sửa được', coalesce(old.no, ''), doc_status_vi(old.status);
    end if;
  end if;
  return new;
end $$;

-- Dòng chi tiết: tham số trigger = bảng cha, cột khóa ngoại, các trạng thái cha cho phép sửa dòng (cách nhau dấu phẩy)
create or replace function public.doc_line_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare hdr text := tg_argv[0]; fk text := tg_argv[1]; allowed text[] := string_to_array(tg_argv[2], ','); hid uuid; st text;
begin
  if tg_op = 'UPDATE' and (to_jsonb(new)->>fk) is distinct from (to_jsonb(old)->>fk) then
    raise exception 'Không chuyển dòng sang chứng từ khác';
  end if;
  hid := (case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end ->> fk)::uuid;
  execute format('select status from public.%I where id = $1', hdr) into st using hid;
  -- st null: chứng từ cha đang bị xóa (xóa dây chuyền) → cho qua
  if st is not null and not (st = any(allowed)) then
    raise exception 'Chứng từ đang "%", không sửa dòng chi tiết được', doc_status_vi(st);
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

-- Danh mục vật tư thêm loại TP = thành phẩm / hàng hóa (đá thành phẩm bán, sản phẩm nhà máy)
alter table public.items drop constraint items_kind_check;
alter table public.items add constraint items_kind_check check (kind = any (array['VT','CCDC','TS','TP']));

-- ---------- 2. Kinh doanh & Đấu thầu (Ban KTKT) ----------
-- Người liên hệ của khách hàng / CĐT / tổng thầu / KTS
create table public.partner_contacts (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.partners(id) on delete cascade,
  full_name text not null,
  position text,
  phone text,
  email text,
  is_primary boolean not null default false,
  note text,
  created_by uuid, created_at timestamptz default now(),
  updated_by uuid, updated_at timestamptz default now()
);

-- Dự án tiềm năng (cơ hội): theo dõi từ lúc tiếp cận đến ký hợp đồng
create table public.opportunities (
  id uuid primary key default gen_random_uuid(),
  no text unique,
  date date not null default current_date,       -- ngày ghi nhận
  name text not null,                             -- tên dự án / công trình
  location text,
  segment text check (segment in ('Chung cư','Khách sạn – Resort','Văn phòng – TTTM','Biệt thự – Nhà phố','Công trình công cộng','Nhà máy – Khác')),
  investor_id uuid references public.partners(id),     -- Chủ đầu tư
  contractor_id uuid references public.partners(id),   -- Tổng thầu
  architect_id uuid references public.partners(id),    -- Kiến trúc sư / tư vấn thiết kế
  source text,                                    -- nguồn: giới thiệu, đấu thầu công khai, KTS, khách cũ…
  stone_area numeric(18,2),                       -- khối lượng đá dự kiến (m²)
  est_value numeric(18,0),                        -- giá trị dự kiến (đồng, trước VAT)
  expected_date date,                             -- dự kiến ký HĐ
  probability int check (probability between 0 and 100),
  owner_id uuid references public.profiles(id),   -- người phụ trách
  status text not null default 'lead' check (status in ('lead','survey','quote','bid','negotiate','won','lost')),
  lost_reason text,
  project_id uuid references public.projects(id), -- dự án thi công tạo ra khi thắng
  note text,
  status_by uuid, status_at timestamptz,
  created_by uuid, created_at timestamptz default now(),
  updated_by uuid, updated_at timestamptz default now()
);

-- Nhật ký chăm sóc khách hàng
create table public.sales_activities (
  id uuid primary key default gen_random_uuid(),
  date date not null default current_date,
  kind text not null check (kind in ('Gọi điện','Gặp mặt','Gửi mẫu đá','Khảo sát công trình','Gửi báo giá','Thăm nhà máy / kho','Khác')),
  partner_id uuid references public.partners(id) on delete cascade,
  opportunity_id uuid references public.opportunities(id) on delete cascade,
  contact_id uuid references public.partner_contacts(id) on delete set null,
  content text not null,
  next_action text,
  next_date date,
  owner_id uuid references public.profiles(id) default auth.uid(),
  created_by uuid, created_at timestamptz default now(),
  updated_by uuid, updated_at timestamptz default now(),
  constraint sales_activities_target_chk check (partner_id is not null or opportunity_id is not null)
);

-- Báo giá / hồ sơ dự thầu
create table public.quotations (
  id uuid primary key default gen_random_uuid(),
  no text unique,
  date date not null default current_date,
  kind text not null default 'quote' check (kind in ('quote','bid')),   -- báo giá / hồ sơ dự thầu
  opportunity_id uuid references public.opportunities(id),
  partner_id uuid not null references public.partners(id),
  valid_until date,
  vat_rate numeric(5,2) not null default 10 check (vat_rate >= 0),
  terms text,                                      -- điều kiện giao hàng, thanh toán, bảo hành
  status text not null default 'draft' check (status in ('draft','sent','won','lost','cancelled')),
  note text,
  status_by uuid, status_at timestamptz,
  created_by uuid, created_at timestamptz default now(),
  updated_by uuid, updated_at timestamptz default now()
);
create table public.quotation_lines (
  id uuid primary key default gen_random_uuid(),
  quotation_id uuid not null references public.quotations(id) on delete cascade,
  sort int not null default 0,
  item_id uuid references public.items(id),
  description text not null,                       -- tên đá, vị trí sử dụng
  spec text,                                       -- kích thước, độ dày, bề mặt (bóng, mờ, khò…)
  unit_id uuid references public.units(id),
  qty numeric(18,2) not null default 0 check (qty >= 0),
  unit_price numeric(18,2) not null default 0 check (unit_price >= 0),
  amount numeric(18,0) generated always as (round(qty * unit_price, 0)) stored,
  note text
);

-- ---------- 3. Thiết kế – BOQ (theo dự án) ----------
create table public.boqs (
  id uuid primary key default gen_random_uuid(),
  no text unique,
  date date not null default current_date,
  project_id uuid not null references public.projects(id),
  opportunity_id uuid references public.opportunities(id),
  name text not null,                              -- ví dụ: BOQ đá sảnh + hành lang, lần 2
  version int not null default 1 check (version > 0),
  status text not null default 'draft' check (status in ('draft','approved','superseded')),
  note text,
  status_by uuid, status_at timestamptz,
  created_by uuid, created_at timestamptz default now(),
  updated_by uuid, updated_at timestamptz default now()
);
create table public.boq_lines (
  id uuid primary key default gen_random_uuid(),
  boq_id uuid not null references public.boqs(id) on delete cascade,
  sort int not null default 0,
  location text,                                   -- vị trí / hạng mục (vd. T1.T05 – sảnh thang)
  item_id uuid references public.items(id),
  description text not null,
  spec text,
  unit_id uuid references public.units(id),
  qty numeric(18,2) not null default 0 check (qty >= 0),
  unit_price numeric(18,2) not null default 0 check (unit_price >= 0),
  amount numeric(18,0) generated always as (round(qty * unit_price, 0)) stored,
  note text
);

-- ---------- 4. Thanh quyết toán (theo dự án) ----------
-- Hợp đồng với CĐT / khách hàng
create table public.sales_contracts (
  id uuid primary key default gen_random_uuid(),
  no text unique,
  date date not null default current_date,         -- ngày ký
  project_id uuid not null references public.projects(id),
  partner_id uuid not null references public.partners(id),
  contract_no text not null,                       -- số hợp đồng trên giấy
  name text,
  vat_rate numeric(5,2) not null default 10 check (vat_rate >= 0),
  advance_amount numeric(18,0) not null default 0 check (advance_amount >= 0),   -- tạm ứng HĐ (trước VAT)
  retention_pct numeric(5,2) not null default 5 check (retention_pct between 0 and 100), -- giữ lại bảo hành
  end_date date,
  status text not null default 'draft' check (status in ('draft','active','closed','cancelled')),
  note text,
  status_by uuid, status_at timestamptz,
  created_by uuid, created_at timestamptz default now(),
  updated_by uuid, updated_at timestamptz default now()
);
create table public.sales_contract_lines (
  id uuid primary key default gen_random_uuid(),
  contract_id uuid not null references public.sales_contracts(id) on delete cascade,
  sort int not null default 0,
  location text,
  item_id uuid references public.items(id),
  description text not null,
  spec text,
  unit_id uuid references public.units(id),
  qty numeric(18,2) not null default 0 check (qty >= 0),
  unit_price numeric(18,2) not null default 0 check (unit_price >= 0),
  amount numeric(18,0) generated always as (round(qty * unit_price, 0)) stored
);

-- Nghiệm thu & đề nghị thanh toán từng đợt (đợt cuối = quyết toán)
create table public.payment_claims (
  id uuid primary key default gen_random_uuid(),
  no text unique,
  date date not null default current_date,
  contract_id uuid not null references public.sales_contracts(id),
  project_id uuid references public.projects(id),   -- tự lấy theo hợp đồng
  period_no int,                                    -- đợt thứ mấy, tự đánh
  from_date date, to_date date,
  is_final boolean not null default false,          -- hồ sơ quyết toán
  advance_recovery numeric(18,0) not null default 0 check (advance_recovery >= 0),   -- thu hồi tạm ứng
  retention numeric(18,0) not null default 0 check (retention >= 0),                 -- giữ lại bảo hành
  approved_amount numeric(18,0),                    -- giá trị CĐT xác nhận (trước VAT)
  status text not null default 'draft' check (status in ('draft','submitted','approved','paid','cancelled')),
  note text,
  status_by uuid, status_at timestamptz,
  created_by uuid, created_at timestamptz default now(),
  updated_by uuid, updated_at timestamptz default now()
);
create table public.payment_claim_lines (
  id uuid primary key default gen_random_uuid(),
  claim_id uuid not null references public.payment_claims(id) on delete cascade,
  sort int not null default 0,
  contract_line_id uuid references public.sales_contract_lines(id),   -- trống = phát sinh ngoài HĐ
  description text not null,
  unit_id uuid references public.units(id),
  qty numeric(18,2) not null default 0 check (qty >= 0),               -- khối lượng đợt này
  unit_price numeric(18,2) not null default 0 check (unit_price >= 0),
  amount numeric(18,0) generated always as (round(qty * unit_price, 0)) stored
);

-- Thanh toán tổ đội (khoán nhân công thi công ốp lát)
create table public.crew_settlements (
  id uuid primary key default gen_random_uuid(),
  no text unique,
  date date not null default current_date,
  project_id uuid not null references public.projects(id),
  crew_id uuid not null references public.crews(id),
  from_date date, to_date date,
  advance_paid numeric(18,0) not null default 0 check (advance_paid >= 0),   -- đã tạm ứng
  deduction numeric(18,0) not null default 0 check (deduction >= 0),         -- khấu trừ (vật tư vượt định mức, phạt…)
  deduction_note text,
  status text not null default 'draft' check (status in ('draft','submitted','approved','paid','cancelled')),
  note text,
  status_by uuid, status_at timestamptz,
  created_by uuid, created_at timestamptz default now(),
  updated_by uuid, updated_at timestamptz default now()
);
create table public.crew_settlement_lines (
  id uuid primary key default gen_random_uuid(),
  settlement_id uuid not null references public.crew_settlements(id) on delete cascade,
  sort int not null default 0,
  location text,
  description text not null,                       -- công việc: ốp đá tường, lát sàn, lắp ke…
  unit_id uuid references public.units(id),
  qty numeric(18,2) not null default 0 check (qty >= 0),
  unit_price numeric(18,2) not null default 0 check (unit_price >= 0),   -- đơn giá khoán
  amount numeric(18,0) generated always as (round(qty * unit_price, 0)) stored
);

-- ---------- 5. Mua hàng – XNK ----------
create table public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  no text unique,
  date date not null default current_date,
  kind text not null default 'domestic' check (kind in ('domestic','import')),
  partner_id uuid not null references public.partners(id),     -- nhà cung cấp
  currency text not null default 'VND' check (currency ~ '^[A-Z]{3}$'),
  fx_rate numeric(18,4) not null default 1 check (fx_rate > 0), -- tỷ giá quy đổi VND (tham khảo)
  warehouse_id uuid references public.warehouses(id),          -- kho nhận
  project_id uuid references public.projects(id),              -- mua cho dự án (nếu có)
  expected_date date,
  incoterm text,                                                -- FOB, CIF, EXW…
  payment_terms text,
  vat_rate numeric(5,2) not null default 10 check (vat_rate >= 0),
  status text not null default 'draft' check (status in ('draft','approved','ordered','done','cancelled')),
  note text,
  status_by uuid, status_at timestamptz,
  created_by uuid, created_at timestamptz default now(),
  updated_by uuid, updated_at timestamptz default now()
);
create table public.purchase_order_lines (
  id uuid primary key default gen_random_uuid(),
  po_id uuid not null references public.purchase_orders(id) on delete cascade,
  sort int not null default 0,
  item_id uuid not null references public.items(id),
  spec text,
  qty numeric(18,2) not null default 0 check (qty >= 0),
  unit_price numeric(18,2) not null default 0 check (unit_price >= 0),   -- theo nguyên tệ
  amount numeric(18,2) generated always as (round(qty * unit_price, 2)) stored,
  note text
);

-- Lô hàng nhập khẩu
create table public.import_shipments (
  id uuid primary key default gen_random_uuid(),
  no text unique,
  date date not null default current_date,
  po_id uuid not null references public.purchase_orders(id),
  bl_no text,                 -- số vận đơn
  containers text,            -- số container
  vessel text,
  etd date, eta date, arrival_date date,
  customs_no text,            -- số tờ khai hải quan
  customs_date date,
  freight numeric(18,0) not null default 0,
  insurance numeric(18,0) not null default 0,
  import_duty numeric(18,0) not null default 0,
  import_vat numeric(18,0) not null default 0,
  other_costs numeric(18,0) not null default 0,
  status text not null default 'planned' check (status in ('planned','shipping','arrived','cleared','received','cancelled')),
  note text,
  status_by uuid, status_at timestamptz,
  created_by uuid, created_at timestamptz default now(),
  updated_by uuid, updated_at timestamptz default now()
);

-- ---------- 6. Nhà máy ----------
create table public.production_orders (
  id uuid primary key default gen_random_uuid(),
  no text unique,
  date date not null default current_date,
  project_id uuid references public.projects(id),
  partner_id uuid references public.partners(id),
  product_item_id uuid not null references public.items(id),   -- thành phẩm
  spec text,                                                    -- quy cách, bề mặt
  planned_qty numeric(18,2) not null check (planned_qty > 0),
  due_date date,
  warehouse_id uuid references public.warehouses(id),          -- kho nhận thành phẩm / xuất nguyên liệu
  status text not null default 'planned' check (status in ('planned','released','in_progress','done','cancelled')),
  note text,
  status_by uuid, status_at timestamptz,
  created_by uuid, created_at timestamptz default now(),
  updated_by uuid, updated_at timestamptz default now()
);
-- Sản lượng theo ca / công đoạn
create table public.production_logs (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.production_orders(id) on delete cascade,
  sort int not null default 0,
  date date not null default current_date,
  shift text check (shift in ('Ca 1','Ca 2','Ca 3','Hành chính')),
  stage text not null check (stage in ('Xẻ khối','Cắt quy cách','Mài – đánh bóng','Khò lửa / xử lý bề mặt','Hoàn thiện – đóng kiện','Khác')),
  machine text,
  worker text,
  qty_ok numeric(18,2) not null default 0 check (qty_ok >= 0),
  qty_scrap numeric(18,2) not null default 0 check (qty_scrap >= 0),
  note text
);

-- ---------- 7. Tổng kho (số lượng; giá vốn ở app kế toán) ----------
-- Loại phiếu: NM nhập mua · NSX nhập thành phẩm SX · NTL nhập trả lại · XDA xuất cho dự án · XSX xuất cho SX ·
--             XB xuất bán · XH xuất hủy · CK chuyển kho · KK điều chỉnh kiểm kê (số lượng âm / dương)
create table public.wh_vouchers (
  id uuid primary key default gen_random_uuid(),
  no text unique,
  type text not null check (type in ('NM','NSX','NTL','XDA','XSX','XB','XH','CK','KK')),
  date date not null default current_date,
  warehouse_id uuid not null references public.warehouses(id),
  to_warehouse_id uuid references public.warehouses(id),
  partner_id uuid references public.partners(id),
  project_id uuid references public.projects(id),
  po_id uuid references public.purchase_orders(id),
  btc_po_id uuid references public.pos(id),                    -- PO cấp vật tư của Ban Thi công
  production_order_id uuid references public.production_orders(id),
  person text,                                                  -- người giao / người nhận
  status text not null default 'draft' check (status in ('draft','posted','cancelled')),
  note text,
  status_by uuid, status_at timestamptz,
  created_by uuid, created_at timestamptz default now(),
  updated_by uuid, updated_at timestamptz default now(),
  constraint wh_ck_chk check (type <> 'CK' or (to_warehouse_id is not null and to_warehouse_id <> warehouse_id))
);
create table public.wh_lines (
  id uuid primary key default gen_random_uuid(),
  voucher_id uuid not null references public.wh_vouchers(id) on delete cascade,
  sort int not null default 0,
  item_id uuid not null references public.items(id),
  lot_no text not null default '',          -- số lô / kiện / block
  qty numeric(18,2) not null,               -- KK được âm; loại khác phải > 0 (kiểm lúc ghi sổ)
  pieces int,                               -- số tấm / viên
  po_line_id uuid references public.purchase_order_lines(id),
  note text
);

-- Nhập xuất đã ghi sổ (có dấu): + vào kho, − ra kho
create view public.v_wh_moves with (security_invoker = true) as
select v.id voucher_id, v.no, v.type, v.date, v.warehouse_id, l.item_id, l.lot_no, l.id line_id,
  case when v.type in ('NM','NSX','NTL','KK') then l.qty else -l.qty end qty
from public.wh_vouchers v join public.wh_lines l on l.voucher_id = v.id where v.status = 'posted'
union all
select v.id, v.no, v.type, v.date, v.to_warehouse_id, l.item_id, l.lot_no, l.id, l.qty
from public.wh_vouchers v join public.wh_lines l on l.voucher_id = v.id where v.status = 'posted' and v.type = 'CK';

create view public.v_wh_stock with (security_invoker = true) as
select warehouse_id, item_id, lot_no, sum(qty) qty from public.v_wh_moves group by 1, 2, 3 having sum(qty) <> 0;

-- Kiểm tra khi ghi sổ / bỏ ghi sổ: số lượng hợp lệ, không để tồn âm
create or replace function public.wh_check() returns trigger
language plpgsql security definer set search_path = public as $$
declare bad record;
begin
  if new.status is not distinct from old.status then return null; end if;
  if new.status = 'posted' then
    if not exists (select 1 from wh_lines where voucher_id = new.id) then raise exception 'Phiếu chưa có dòng nào'; end if;
    if new.type <> 'KK' and exists (select 1 from wh_lines where voucher_id = new.id and qty <= 0) then
      raise exception 'Số lượng phải lớn hơn 0 (chỉ phiếu kiểm kê mới được âm)';
    end if;
    if new.type = 'KK' and exists (select 1 from wh_lines where voucher_id = new.id and qty = 0) then
      raise exception 'Dòng kiểm kê có số lượng chênh lệch = 0';
    end if;
  end if;
  -- Tồn sau thay đổi của các mã vật tư / lô có trong phiếu
  select m.warehouse_id, i.code, m.lot_no, sum(m.qty) q into bad
  from (select warehouse_id, item_id, lot_no, case when v.type in ('NM','NSX','NTL','KK') then l.qty else -l.qty end qty
        from wh_vouchers v join wh_lines l on l.voucher_id = v.id where v.status = 'posted'
        union all
        select to_warehouse_id, item_id, lot_no, l.qty from wh_vouchers v join wh_lines l on l.voucher_id = v.id
        where v.status = 'posted' and v.type = 'CK') m
  join items i on i.id = m.item_id
  where (m.item_id, m.lot_no) in (select item_id, lot_no from wh_lines where voucher_id = new.id)
  group by m.warehouse_id, i.code, m.lot_no having sum(m.qty) < 0 limit 1;
  if bad.code is not null then
    raise exception 'Không đủ tồn: % % (lô "%") sẽ âm % ', bad.code,
      (select name from warehouses where id = bad.warehouse_id), bad.lot_no, round(bad.q, 2);
  end if;
  return null;
end $$;

-- Tiến độ nhận hàng của đơn mua
create view public.v_po_progress with (security_invoker = true) as
select l.id po_line_id, l.po_id, l.item_id, l.qty,
  coalesce((select sum(wl.qty) from public.wh_lines wl join public.wh_vouchers wv on wv.id = wl.voucher_id
            where wl.po_line_id = l.id and wv.status = 'posted' and wv.type = 'NM'), 0) received
from public.purchase_order_lines l;

-- Tiến độ lệnh sản xuất
create view public.v_production_progress with (security_invoker = true) as
select o.id order_id, o.planned_qty,
  coalesce((select sum(l.qty) from public.wh_lines l join public.wh_vouchers v on v.id = l.voucher_id
            where v.production_order_id = o.id and v.status = 'posted' and v.type = 'NSX' and l.item_id = o.product_item_id), 0) received,
  coalesce((select sum(qty_ok) from public.production_logs where order_id = o.id and stage = 'Hoàn thiện – đóng kiện'), 0) finished,
  coalesce((select sum(qty_scrap) from public.production_logs where order_id = o.id), 0) scrap
from public.production_orders o;

-- Tổng hợp hợp đồng CĐT
create view public.v_contract_summary with (security_invoker = true) as
select c.id contract_id, c.project_id,
  coalesce((select sum(amount) from public.sales_contract_lines where contract_id = c.id), 0) contract_value,
  coalesce((select sum(coalesce(p.approved_amount, 0)) from public.payment_claims p where p.contract_id = c.id and p.status in ('approved','paid')), 0) approved,
  coalesce((select sum(p.retention) from public.payment_claims p where p.contract_id = c.id and p.status in ('approved','paid')), 0) retention,
  coalesce((select sum(p.advance_recovery) from public.payment_claims p where p.contract_id = c.id and p.status in ('approved','paid')), 0) advance_recovered,
  coalesce((select sum(coalesce(p.approved_amount, 0)) from public.payment_claims p where p.contract_id = c.id and p.status = 'paid'), 0) paid
from public.sales_contracts c;

-- Khối lượng đã nghiệm thu lũy kế theo dòng hợp đồng
create view public.v_contract_line_progress with (security_invoker = true) as
select l.id contract_line_id, l.contract_id, l.qty,
  coalesce((select sum(cl.qty) from public.payment_claim_lines cl join public.payment_claims p on p.id = cl.claim_id
            where cl.contract_line_id = l.id and p.status in ('approved','paid')), 0) approved_qty,
  coalesce((select sum(cl.qty) from public.payment_claim_lines cl join public.payment_claims p on p.id = cl.claim_id
            where cl.contract_line_id = l.id and p.status <> 'cancelled'), 0) claimed_qty
from public.sales_contract_lines l;

-- ---------- 8. Khai báo loại chứng từ ----------
insert into public.doc_types(tbl, module, prefix, editable, enter_approve, leave_approve) values
  ('opportunities',     'sales',      'CH',   '{lead,survey,quote,bid,negotiate,won,lost}', '{}', '{}'),
  ('quotations',        'sales',      'BG',   '{draft}',            '{sent}',            '{won,lost}'),
  ('boqs',              'design',     'BOQ',  '{draft}',            '{approved}',        '{approved,superseded}'),
  ('sales_contracts',   'settlement', 'HD',   '{draft}',            '{active}',          '{active,closed}'),
  ('payment_claims',    'settlement', 'TT',   '{draft}',            '{approved,paid}',   '{approved,paid}'),
  ('crew_settlements',  'settlement', 'TD',   '{draft}',            '{approved,paid}',   '{approved,paid}'),
  ('purchase_orders',   'purchase',   'DMH',  '{draft}',            '{approved}',        '{approved,ordered,done}'),
  ('import_shipments',  'purchase',   'LH',   '{planned,shipping,arrived,cleared}', '{}', '{received}'),
  ('production_orders', 'factory',    'LSX',  '{planned}',          '{released}',        '{done}'),
  ('wh_vouchers',       'warehouse',  null,   '{draft}',            '{}',                '{posted}');

-- ---------- 9. Trigger ----------
-- Số đợt thanh toán + dự án theo hợp đồng
create or replace function public.claim_fill() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select project_id into new.project_id from sales_contracts where id = new.contract_id;
  if tg_op = 'INSERT' and new.period_no is null then
    select coalesce(max(period_no), 0) + 1 into new.period_no from payment_claims where contract_id = new.contract_id;
  end if;
  return new;
end $$;
create trigger a_fill before insert or update of contract_id on public.payment_claims for each row execute function public.claim_fill();
create trigger t_wh_check after update of status on public.wh_vouchers for each row execute function public.wh_check();

do $$
declare t text;
begin
  -- chứng từ
  foreach t in array array['opportunities','quotations','boqs','sales_contracts','payment_claims','crew_settlements',
                           'purchase_orders','import_shipments','production_orders','wh_vouchers'] loop
    execute format('create trigger t_doc before insert or update or delete on public.%I for each row execute function public.doc_guard()', t);
    execute format('create trigger t_stamp before insert or update on public.%I for each row execute function public.stamp()', t);
    execute format('create trigger t_log after insert or update or delete on public.%I for each row execute function public.log_change()', t);
  end loop;
  foreach t in array array['partner_contacts','sales_activities'] loop
    execute format('create trigger t_stamp before insert or update on public.%I for each row execute function public.stamp()', t);
    execute format('create trigger t_log after insert or update or delete on public.%I for each row execute function public.log_change()', t);
  end loop;
end $$;

-- dòng chi tiết: (bảng dòng, bảng cha, khóa ngoại, trạng thái cha cho sửa dòng)
do $$
declare r text[];
begin
  foreach r slice 1 in array array[
    ['quotation_lines',       'quotations',        'quotation_id',  'draft'],
    ['boq_lines',             'boqs',              'boq_id',        'draft'],
    ['sales_contract_lines',  'sales_contracts',   'contract_id',   'draft'],
    ['payment_claim_lines',   'payment_claims',    'claim_id',      'draft'],
    ['crew_settlement_lines', 'crew_settlements',  'settlement_id', 'draft'],
    ['purchase_order_lines',  'purchase_orders',   'po_id',         'draft'],
    ['production_logs',       'production_orders', 'order_id',      'released,in_progress'],
    ['wh_lines',              'wh_vouchers',       'voucher_id',    'draft']] loop
    execute format('create trigger t_line before insert or update or delete on public.%I for each row execute function public.doc_line_guard(%L, %L, %L)', r[1], r[2], r[3], r[4]);
    execute format('create trigger t_log after insert or update or delete on public.%I for each row execute function public.log_change()', r[1]);
    execute format('create index on public.%I (%I)', r[1], r[3]);
  end loop;
end $$;

-- ---------- 10. Phân quyền (RLS) ----------
-- Chứng từ: (bảng, phân hệ, có cột project_id)
do $$
declare r text[]; p text;
begin
  foreach r slice 1 in array array[
    ['opportunities','sales','0'], ['quotations','sales','0'], ['boqs','design','1'], ['sales_contracts','settlement','1'],
    ['payment_claims','settlement','1'], ['crew_settlements','settlement','1'], ['purchase_orders','purchase','0'],
    ['import_shipments','purchase','0'], ['production_orders','factory','0'], ['wh_vouchers','warehouse','0']] loop
    p := case r[3] when '1' then 'project_id' else 'null' end;
    execute format('alter table public.%I enable row level security', r[1]);
    execute format('create policy p_sel on public.%I for select to authenticated using (has_perm(%s, %L, ''view''))', r[1], p, r[2]);
    execute format('create policy p_ins on public.%I for insert to authenticated with check (has_perm(%s, %L, ''edit''))', r[1], p, r[2]);
    execute format('create policy p_upd on public.%I for update to authenticated using (has_perm(%s, %L, ''edit'') or has_perm(%s, %L, ''approve'')) with check (has_perm(%s, %L, ''edit'') or has_perm(%s, %L, ''approve''))',
      r[1], p, r[2], p, r[2], p, r[2], p, r[2]);
    execute format('create policy p_del on public.%I for delete to authenticated using (has_perm(%s, %L, ''delete'') or (created_by = auth.uid() and has_perm(%s, %L, ''edit'')))', r[1], p, r[2], p, r[2]);
  end loop;
end $$;

-- Dòng chi tiết: theo quyền ở chứng từ cha (bảng dòng, bảng cha, khóa ngoại, phân hệ, cha có project_id)
do $$
declare r text[]; p text; cond text;
begin
  foreach r slice 1 in array array[
    ['quotation_lines','quotations','quotation_id','sales','0'], ['boq_lines','boqs','boq_id','design','1'],
    ['sales_contract_lines','sales_contracts','contract_id','settlement','1'], ['payment_claim_lines','payment_claims','claim_id','settlement','1'],
    ['crew_settlement_lines','crew_settlements','settlement_id','settlement','1'], ['purchase_order_lines','purchase_orders','po_id','purchase','0'],
    ['production_logs','production_orders','order_id','factory','0'], ['wh_lines','wh_vouchers','voucher_id','warehouse','0']] loop
    p := case r[5] when '1' then 'h.project_id' else 'null' end;
    cond := format('exists (select 1 from public.%I h where h.id = %I and has_perm(%s, %L, ', r[2], r[3], p, r[4]);
    execute format('alter table public.%I enable row level security', r[1]);
    execute format('create policy p_sel on public.%I for select to authenticated using (%s''view'')))', r[1], cond);
    execute format('create policy p_ins on public.%I for insert to authenticated with check (%s''edit'')))', r[1], cond);
    execute format('create policy p_upd on public.%I for update to authenticated using (%s''edit''))) with check (%s''edit'')))', r[1], cond, cond);
    execute format('create policy p_del on public.%I for delete to authenticated using (%s''edit'')))', r[1], cond);
  end loop;
end $$;

-- Xem chéo giữa các bộ phận (chỉ đọc) để làm việc nối tiếp:
--   · Thủ kho thấy đơn mua đã duyệt (nhập hàng theo đơn), PO cấp vật tư Ban Thi công đã gửi Tổng kho, lệnh sản xuất đã phát.
--   · Mua hàng thấy phiếu nhập kho theo đơn mua của mình; Nhà máy thấy phiếu kho theo lệnh sản xuất.
create policy p_sel_wh on public.purchase_orders for select to authenticated
  using (status in ('approved','ordered','done') and has_perm(null, 'warehouse', 'view'));
create policy p_sel_wh on public.purchase_order_lines for select to authenticated
  using (exists (select 1 from public.purchase_orders h where h.id = po_id and h.status in ('approved','ordered','done')) and has_perm(null, 'warehouse', 'view'));
create policy p_sel_wh on public.production_orders for select to authenticated
  using (status in ('released','in_progress','done') and has_perm(null, 'warehouse', 'view'));
create policy p_sel_wh on public.pos for select to authenticated
  using (status in ('sent','supplying','done','closed') and has_perm(null, 'warehouse', 'view'));
create policy p_sel_wh on public.po_lines for select to authenticated
  using (exists (select 1 from public.pos h where h.id = po_id and h.status in ('sent','supplying','done','closed')) and has_perm(null, 'warehouse', 'view'));
create policy p_sel_x on public.wh_vouchers for select to authenticated
  using ((po_id is not null and has_perm(null, 'purchase', 'view')) or (production_order_id is not null and has_perm(null, 'factory', 'view')));
create policy p_sel_x on public.wh_lines for select to authenticated
  using (exists (select 1 from public.wh_vouchers h where h.id = voucher_id
    and ((h.po_id is not null and has_perm(null, 'purchase', 'view')) or (h.production_order_id is not null and has_perm(null, 'factory', 'view')))));

-- Người liên hệ, nhật ký chăm sóc: Kinh doanh (người có Xem ở Danh mục chung cũng xem được người liên hệ)
alter table public.partner_contacts enable row level security;
create policy p_sel on public.partner_contacts for select to authenticated using (has_perm(null, 'sales', 'view') or has_perm(null, 'catalog', 'view'));
create policy p_ins on public.partner_contacts for insert to authenticated with check (has_perm(null, 'sales', 'edit') or has_perm(null, 'catalog', 'edit'));
create policy p_upd on public.partner_contacts for update to authenticated using (has_perm(null, 'sales', 'edit') or has_perm(null, 'catalog', 'edit'))
  with check (has_perm(null, 'sales', 'edit') or has_perm(null, 'catalog', 'edit'));
create policy p_del on public.partner_contacts for delete to authenticated using (has_perm(null, 'sales', 'delete') or has_perm(null, 'catalog', 'delete'));

alter table public.sales_activities enable row level security;
create policy p_sel on public.sales_activities for select to authenticated using (has_perm(null, 'sales', 'view'));
create policy p_ins on public.sales_activities for insert to authenticated with check (has_perm(null, 'sales', 'edit'));
create policy p_upd on public.sales_activities for update to authenticated using (has_perm(null, 'sales', 'delete') or (created_by = auth.uid() and has_perm(null, 'sales', 'edit')))
  with check (has_perm(null, 'sales', 'edit'));
create policy p_del on public.sales_activities for delete to authenticated using (has_perm(null, 'sales', 'delete') or (created_by = auth.uid() and has_perm(null, 'sales', 'edit')));

-- ---------- 11. Thắng thầu → tạo dự án thi công ----------
-- Cần tích Duyệt ở Kinh doanh. Dự án mới gắn Khách hàng / CĐT của cơ hội; mã dự án do người dùng đặt (vd. TS-Mas-004).
create or replace function public.opportunity_to_project(p_id uuid, p_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare o opportunities; pid uuid;
begin
  if not has_perm(null, 'sales', 'approve') then raise exception 'Cần tích Duyệt ở Kinh doanh & Đấu thầu'; end if;
  select * into o from opportunities where id = p_id for update;
  if o.id is null then raise exception 'Không tìm thấy dự án tiềm năng'; end if;
  if o.status <> 'won' then raise exception 'Chỉ tạo dự án thi công khi đã chuyển "Thắng"'; end if;
  if o.project_id is not null then raise exception 'Đã tạo dự án thi công cho cơ hội này'; end if;
  if coalesce(trim(p_code), '') = '' then raise exception 'Nhập mã dự án'; end if;
  insert into projects(code, name, customer_id, owner_name)
  values (trim(p_code), o.name, o.investor_id, (select name from partners where id = o.investor_id))
  returning id into pid;
  update opportunities set project_id = pid where id = p_id;
  return pid;
end $$;
revoke execute on function public.opportunity_to_project(uuid, text) from public, anon;
grant execute on function public.opportunity_to_project(uuid, text) to authenticated;

create index on public.opportunities (status);
create index on public.wh_lines (item_id, lot_no);
create index on public.wh_vouchers (status, type);
create index on public.sales_activities (next_date);
