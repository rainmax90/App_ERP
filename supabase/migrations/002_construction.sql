-- =====================================================================
-- 002 · Ban Thi công (chuyển nguyên từ app BTC v3.1, migration 001–017)
--
-- Nguồn: app "Quản lý Dự án – Ban Thi công" (D:\App_quanly_duan). Toàn bộ bảng, hàm ghi sổ, quy tắc khóa sổ,
-- đánh số phiếu, năm tài chính, tài sản & CCDC, quỹ, tiến độ được lấy từ trạng thái cuối của BTC
-- (chạy 001→017 rồi xuất cấu trúc), KHÔNG viết lại.
-- Chỗ khác BTC để khớp khung ERP (001_core):
--   · Dùng chung bảng của khung: profiles, projects, user_perms, user_projects, units, audit_log
--     và hàm is_admin, has_perm, in_project, handle_new_user, password_changed.
--   · projects thêm cột của BTC (owner_name, ngày, hạn mức quỹ, kho dự án, tên cấp vị trí).
--   · Phân hệ BTC thêm vào bảng modules (Ban Thi công, theo dự án). "catalog" của BTC gộp vào
--     "Danh mục chung" của ERP; "system" của BTC gộp với "Nhật ký hệ thống" → "Hệ thống".
--   · Bỏ bảng cũ project_roles và hàm has_role / has_any_role (BTC đã thay bằng dấu tích từ v2.3).
--   · Xóa dự án chỉ qua hàm project_delete (quy tắc BTC: chưa phát sinh mới xóa được).
-- Chuyển dữ liệu cũ: ERP chưa có dữ liệu. Chuyển dữ liệu thật từ Supabase "ban-thi-cong" làm ở bước riêng.
-- Quay lại: chưa có dữ liệu thật thì tạo lại project Supabase và chỉ chạy 001.
-- =====================================================================
SET check_function_bodies = false;

-- ---------- Bảng dùng chung: thêm cột BTC cần ----------
alter table public.projects
  add column if not exists owner_name text,
  add column if not exists start_date date,
  add column if not exists end_date date,
  add column if not exists cash_limit numeric(18,2) not null default 5000000,
  add column if not exists warehouse_id uuid,
  add column if not exists level_names text[] not null default '{}';
alter table public.units add column if not exists active boolean not null default true;

-- ---------- Phân hệ Ban Thi công ----------
delete from public.modules where code = 'construction';
update public.modules set name = 'Danh mục chung (gồm danh mục vật tư)' where code = 'catalog';
update public.modules set name = 'Hệ thống (nhật ký, đánh số phiếu, số dư đầu kỳ)', project_scoped = true where code = 'system';
insert into public.modules(code, name, grp, sort, project_scoped) values
  ('zone',     'Dự án, vị trí, hạng mục', 'Ban Thi công', 31, true),
  ('po',       'Cấp vật tư (PO)',         'Ban Thi công', 32, true),
  ('stock',    'Kho dự án',               'Ban Thi công', 33, true),
  ('asset',    'Tài sản & CCDC',          'Ban Thi công', 34, true),
  ('cash',     'Quỹ tiền mặt',            'Ban Thi công', 35, true),
  ('progress', 'Tiến độ thi công',        'Ban Thi công', 36, true),
  ('report',   'Báo cáo thi công',        'Ban Thi công', 37, true),
  ('lock',     'Khóa sổ',                 'Ban Thi công', 38, true);

-- Dự án: xóa qua project_delete (BTC), không xóa thẳng
drop policy if exists p_del on public.projects;

-- =====================================================================
-- Phần chuyển nguyên từ BTC (bảng, hàm, trigger, chính sách)
-- =====================================================================
-- FUNCTION: add_images(text, uuid, text[])
CREATE OR REPLACE FUNCTION public.add_images(p_table text, p_id uuid, p_paths text[]) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare proj uuid; st text; creator uuid;
begin
  if p_table = 'progress_updates' then
    select project_id, created_by into proj, creator from progress_updates where id = p_id;
    if proj is null then raise exception 'Không tìm thấy lần cập nhật'; end if;
    if not (creator = auth.uid() or has_perm(proj, 'progress', 'delete')) then raise exception 'Chỉ người nhập hoặc người có quyền Xóa ở Tiến độ được thêm ảnh'; end if;
    update progress_updates set images = images || p_paths where id = p_id;
    return;
  end if;
  if p_table not in ('stock_vouchers','cash_vouchers','asset_vouchers') then raise exception 'Bảng không hợp lệ'; end if;
  execute format('select project_id, status from %I where id = $1', p_table) into proj, st using p_id;
  if proj is null then raise exception 'Không tìm thấy phiếu'; end if;
  if not (is_admin() or in_project(proj)) then raise exception 'Bạn không thuộc dự án này'; end if;
  if st = 'cancelled' then raise exception 'Phiếu đã hủy'; end if;
  perform set_config('app.rpc', 'on', true);
  execute format('update %I set images = images || $1, updated_at = now(), updated_by = auth.uid() where id = $2', p_table) using p_paths, p_id;
end $_$;

-- FUNCTION: assert_cash_ok(uuid)
CREATE OR REPLACE FUNCTION public.assert_cash_ok(p uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  return;
end $$;

-- FUNCTION: assert_open(uuid, date)
CREATE OR REPLACE FUNCTION public.assert_open(p uuid, d date) RETURNS void
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if d is not null and not exists (select 1 from fiscal_years where year = extract(year from d)::int) then
    raise exception 'Năm tài chính % chưa được tạo (Hệ thống → Năm tài chính)', extract(year from d);
  end if;
  if exists (select 1 from period_locks where project_id = p and month = date_trunc('month', d)::date and locked) then
    raise exception 'Kỳ %/% đã khóa sổ, không tạo hay sửa phiếu được', extract(month from d), extract(year from d);
  end if;
end $$;

-- FUNCTION: assert_stock_ok(uuid, uuid)
CREATE OR REPLACE FUNCTION public.assert_stock_ok(wh uuid, itm uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  return;
end $$;

-- FUNCTION: asset_action(uuid, text, text)
CREATE OR REPLACE FUNCTION public.asset_action(p_id uuid, p_action text, p_reason text DEFAULT NULL::text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v asset_vouchers; uid uuid := auth.uid();
begin
  perform set_config('app.rpc', 'on', true);
  select * into v from asset_vouchers where id = p_id for update;
  if not found then raise exception 'Không tìm thấy phiếu'; end if;
  if not in_project(v.project_id) then raise exception 'Bạn không có quyền ở dự án này'; end if;

  if p_action = 'submit' then
    if v.status <> 'draft' then raise exception 'Phiếu không ở trạng thái Nháp'; end if;
    if not has_perm(v.project_id, 'asset', 'edit') then raise exception 'Bạn không có quyền Sửa ở CCDC & Tài sản'; end if;
    if v.type = 'GIAO' then
      if coalesce(trim(v.holder), '') = '' then raise exception 'Phải chọn Người nhận'; end if;
      if v.handed_at is null then raise exception 'Phải ghi Ngày giờ bàn giao'; end if;
      update asset_vouchers set date = (handed_at at time zone 'Asia/Ho_Chi_Minh')::date where id = v.id returning * into v;
    end if;
    perform assert_open(v.project_id, v.date);
    if not exists (select 1 from asset_voucher_lines where voucher_id = v.id) then raise exception 'Phiếu chưa có dòng'; end if;
    if v.type = 'DIEU_CHUYEN' and v.to_project_id = v.project_id then raise exception 'Nơi đến phải khác dự án hiện tại'; end if;
    if exists (select asset_id from asset_voucher_lines where voucher_id = v.id and asset_id is not null group by asset_id having count(*) > 1) then
      raise exception 'Một thẻ chỉ ghi một dòng trong phiếu';
    end if;
    update asset_vouchers set status = 'posted', posted_at = now(), posted_by = uid, reject_reason = null where id = v.id returning * into v;
    perform asset_post_lines(v);

  elsif p_action = 'withdraw' then
    if v.status <> 'pending' then raise exception 'Phiếu không ở trạng thái Chờ duyệt'; end if;
    if v.created_by <> uid and not is_admin() then raise exception 'Chỉ người lập được rút lại'; end if;
    update asset_vouchers set status = 'draft' where id = v.id;

  elsif p_action in ('unpost','cancel') then
    if p_action = 'cancel' and v.status in ('draft','pending') then
      if v.created_by <> uid and not has_perm(v.project_id, 'asset', 'edit') then raise exception 'Không có quyền hủy phiếu này'; end if;
      update asset_vouchers set status = 'cancelled', reject_reason = p_reason where id = v.id;
      return 'cancelled';
    end if;
    if v.status <> 'posted' then raise exception 'Phiếu chưa ghi sổ'; end if;
    perform assert_open(v.project_id, v.date);
    if not can_unpost_m(v.project_id, v.created_by, v.posted_at, 'asset') then
      raise exception 'Bạn cần quyền Sửa ở phân hệ này để bỏ ghi sổ / hủy phiếu';
    end if;
    perform asset_unpost_lines(v);
    update asset_vouchers set status = case when p_action = 'cancel' then 'cancelled' else 'draft' end,
      posted_at = null, posted_by = null, approved_by = null where id = v.id;
  else
    raise exception 'Thao tác không hợp lệ: %', p_action;
  end if;
  return (select status from asset_vouchers where id = v.id);
end $$;

-- FUNCTION: asset_delete(uuid)
CREATE OR REPLACE FUNCTION public.asset_delete(p_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare a assets;
begin
  perform set_config('app.rpc', 'on', true);
  select * into a from assets where id = p_id for update;
  if not found then raise exception 'Không tìm thấy thẻ'; end if;
  if not has_perm(a.project_id, 'asset', 'delete') then raise exception 'Bạn không có quyền Xóa ở CCDC & Tài sản'; end if;
  if a.created_voucher_id is not null or a.parent_id is not null
     or exists (select 1 from asset_voucher_lines where asset_id = a.id or split_asset_id = a.id)
     or exists (select 1 from assets where parent_id = a.id) then
    raise exception 'Thẻ % đã có phiếu, không xóa được – chuyển tình trạng sang Thanh lý', a.code;
  end if;
  delete from asset_value_history where asset_id = a.id;
  delete from assets where id = a.id;
end $$;

-- FUNCTION: asset_next_code(text)
CREATE OR REPLACE FUNCTION public.asset_next_code(k text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v int; c text;
begin
  loop
    insert into counters values ('ASSET-' || k, 1)
      on conflict (key) do update set n = counters.n + 1 returning n into v;
    c := case k when 'TS' then 'TS-' else 'CC-' end || lpad(v::text, 4, '0');
    exit when not exists (select 1 from assets where code = c);
  end loop;
  return c;
end $$;


SET default_tablespace = '';

SET default_table_access_method = heap;

-- TABLE: asset_vouchers
CREATE TABLE public.asset_vouchers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    type text NOT NULL,
    no text,
    date date DEFAULT CURRENT_DATE NOT NULL,
    source text,
    to_project_id uuid,
    holder text,
    carrier text,
    responsible text,
    description text,
    images text[] DEFAULT '{}'::text[] NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    reject_reason text,
    submitted_at timestamp with time zone,
    posted_at timestamp with time zone,
    posted_by uuid,
    approved_by uuid,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now(),
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now(),
    handed_at timestamp with time zone,
    CONSTRAINT asset_vouchers_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'pending'::text, 'posted'::text, 'cancelled'::text]))),
    CONSTRAINT asset_vouchers_type_check CHECK ((type = ANY (ARRAY['NHAN'::text, 'GIAO'::text, 'THU_HOI'::text, 'DIEU_CHUYEN'::text, 'HONG_MAT'::text])))
);

-- FUNCTION: asset_post_lines(public.asset_vouchers)
CREATE OR REPLACE FUNCTION public.asset_post_lines(v public.asset_vouchers) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare l asset_voucher_lines; a assets; it items; newid uuid; ncode text; cv numeric; cr numeric; n int;
begin
  for l in select * from asset_voucher_lines where voucher_id = v.id order by sort loop
    update asset_voucher_lines set split_asset_id = null where id = l.id and split_asset_id is not null;
    if l.asset_id is null then
      if v.type <> 'NHAN' then raise exception 'Dòng chưa chọn thẻ CCDC / tài sản'; end if;
      select * into it from items i where i.id = l.new_item_id;
      if it.kind is null or it.kind not in ('CCDC','TS') then raise exception 'Thẻ mới phải chọn danh mục CCDC hoặc tài sản'; end if;
      ncode := coalesce(nullif(trim(l.new_code), ''), asset_next_code(it.kind));
      insert into assets(item_id, kind, name, unit_id, spec, code, serial, qty, original_value, residual_value, residual_updated_at,
                         project_id, status, received_date, use_start_date, created_voucher_id, last_voucher_id)
      values (it.id, it.kind, it.name, it.unit_id, it.spec, ncode, l.new_serial, coalesce(l.new_qty, 1), coalesce(l.new_value, 0),
              coalesce(l.new_value, 0), now(), v.project_id, 'TRONG_KHO', v.date, v.date, v.id, v.id)
      returning id into newid;
      update asset_voucher_lines set asset_id = newid, prev = null where id = l.id;
      continue;
    end if;

    select * into a from assets where id = l.asset_id for update;
    update asset_voucher_lines set prev = to_jsonb(a) where id = l.id;

    if v.type = 'NHAN' then
      if not ((a.status = 'TREN_DUONG' and a.transit_to_project_id = v.project_id) or (a.project_id is null and a.status = 'DA_DIEU_CHUYEN')) then
        raise exception 'Thẻ % không ở trạng thái chờ nhận về dự án này', a.code;
      end if;
      update assets set project_id = v.project_id, transit_to_project_id = null, status = 'TRONG_KHO', holder = null,
             received_date = v.date, last_voucher_id = v.id where id = a.id;
    else
      if a.project_id is distinct from v.project_id or a.status = 'TREN_DUONG' then
        raise exception 'Thẻ % không đang ở dự án này', a.code;
      end if;
      if v.type = 'GIAO' then
        if a.status not in ('TRONG_KHO','DANG_DUNG') then
          raise exception 'Thẻ % đang ở tình trạng khác (sửa chữa / hỏng / mất / thanh lý), không giao được', a.code;
        end if;
        if l.qty is not null and l.qty > a.qty then
          raise exception 'Thẻ % chỉ còn %, không giao được %', a.code, a.qty, l.qty;
        end if;
        if l.qty is not null and l.qty < a.qty then
          -- giao một phần lô: tách thẻ con
          cv := round(a.original_value * l.qty / a.qty);
          cr := round(a.residual_value * l.qty / a.qty);
          select count(*) + 1 into n from assets where parent_id = a.id;
          loop
            ncode := a.code || '.' || n;
            exit when not exists (select 1 from assets where code = ncode);
            n := n + 1;
          end loop;
          insert into assets(code, item_id, kind, name, unit_id, group_name, brand_model, serial, origin, spec, qty, unit_price,
            original_value, residual_value, residual_updated_at, received_date, voucher_ref, supplier, use_start_date,
            useful_months, warranty_until, project_id, location, status, holder, images, note, parent_id,
            created_voucher_id, last_voucher_id)
          values (ncode, a.item_id, a.kind, a.name, a.unit_id, a.group_name, a.brand_model, null, a.origin, a.spec, l.qty, a.unit_price,
            cv, cr, a.residual_updated_at, a.received_date, a.voucher_ref, a.supplier, a.use_start_date,
            a.useful_months, a.warranty_until, a.project_id, a.location, 'DANG_DUNG', v.holder, a.images,
            'Tách từ thẻ ' || a.code, a.id, v.id, v.id)
          returning id into newid;
          update assets set qty = qty - l.qty, original_value = original_value - cv, residual_value = residual_value - cr,
                 last_voucher_id = v.id where id = a.id;
          update asset_voucher_lines set split_asset_id = newid where id = l.id;
        else
          update assets set status = 'DANG_DUNG', holder = v.holder, last_voucher_id = v.id where id = a.id;
        end if;
      elsif v.type = 'THU_HOI' then
        if a.status <> 'DANG_DUNG' then raise exception 'Thẻ % không đang được sử dụng', a.code; end if;
        update assets set status = case when l.condition = 'HONG' then 'HONG' else 'TRONG_KHO' end, holder = null,
               last_voucher_id = v.id where id = a.id;
      elsif v.type = 'DIEU_CHUYEN' then
        if a.status = 'MAT' then raise exception 'Thẻ % đã báo mất', a.code; end if;
        if v.to_project_id is not null then
          update assets set status = 'TREN_DUONG', transit_to_project_id = v.to_project_id, holder = null, last_voucher_id = v.id where id = a.id;
        else
          update assets set status = 'DA_DIEU_CHUYEN', project_id = null, holder = null, last_voucher_id = v.id where id = a.id;
        end if;
      elsif v.type = 'HONG_MAT' then
        if l.condition not in ('HONG','MAT') then raise exception 'Dòng thẻ % phải chọn Hỏng hoặc Mất', a.code; end if;
        update assets set status = l.condition, last_voucher_id = v.id where id = a.id;
      end if;
    end if;
  end loop;
end $$;

-- FUNCTION: asset_save(uuid, jsonb)
CREATE OR REPLACE FUNCTION public.asset_save(p_id uuid, p jsonb) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare a assets; rid uuid;
  newp uuid := nullif(p->>'project_id', '')::uuid;
  k text := p->>'kind';
  st text := coalesce(nullif(p->>'status', ''), 'TRONG_KHO');
  q numeric := coalesce(nullif(p->>'qty', '')::numeric, 0);
  ov numeric := round(coalesce(nullif(p->>'original_value', '')::numeric, 0));
  up numeric := nullif(p->>'unit_price', '')::numeric;
  m int := nullif(p->>'useful_months', '')::int;
  manual constant text[] := array['TRONG_KHO','SUA_CHUA','HONG','MAT','THANH_LY'];
begin
  perform set_config('app.rpc', 'on', true);
  if coalesce(trim(p->>'name'), '') = '' then raise exception 'Phải nhập Tên gọi'; end if;
  if k is null or k not in ('CCDC','TS') then raise exception 'Loại phải là Tài sản cố định hoặc CCDC'; end if;
  if nullif(p->>'unit_id', '') is null then raise exception 'Phải chọn Đơn vị tính'; end if;
  if q < 0 then raise exception 'Số lượng không được âm'; end if;
  if ov < 0 or coalesce(up, 0) < 0 then raise exception 'Giá trị không được âm'; end if;
  if m is not null and m <= 0 then raise exception 'Thời gian phân bổ phải lớn hơn 0 tháng'; end if;
  if not has_perm(newp, 'asset', 'edit') then raise exception 'Bạn không có quyền Sửa ở CCDC & Tài sản (nơi quản lý đã chọn)'; end if;

  if p_id is null then
    if st <> all(manual) then raise exception 'Tình trạng "Đang dùng" chỉ có khi Ghi phiếu bàn giao'; end if;
    insert into assets(kind, code, name, unit_id, group_name, brand_model, serial, origin, spec, qty, unit_price,
      original_value, residual_value, residual_updated_at, received_date, voucher_ref, supplier, use_start_date,
      useful_months, warranty_until, project_id, location, status, note, images)
    values (k, asset_next_code(k), trim(p->>'name'), (p->>'unit_id')::uuid, p->>'group_name', p->>'brand_model',
      p->>'serial', p->>'origin', p->>'spec', q, up, ov, ov, now(), nullif(p->>'received_date', '')::date,
      p->>'voucher_ref', p->>'supplier', nullif(p->>'use_start_date', '')::date, m,
      nullif(p->>'warranty_until', '')::date, newp, p->>'location', st, p->>'note',
      coalesce(array(select jsonb_array_elements_text(p->'images')), '{}'))
    returning id into rid;
    return rid;
  end if;

  select * into a from assets where id = p_id for update;
  if not found then raise exception 'Không tìm thấy thẻ'; end if;
  if not has_perm(a.project_id, 'asset', 'edit') then raise exception 'Bạn không có quyền Sửa ở CCDC & Tài sản'; end if;
  if a.status = 'TREN_DUONG' and (st is distinct from a.status or newp is distinct from a.project_id) then
    raise exception 'Thẻ % đang trên đường điều chuyển, nhận về xong mới đổi được', a.code;
  end if;
  if st is distinct from a.status and st <> all(manual) then
    raise exception 'Tình trạng "Đang dùng" chỉ có khi Ghi phiếu bàn giao';
  end if;

  update assets set kind = k, name = trim(p->>'name'), unit_id = (p->>'unit_id')::uuid, group_name = p->>'group_name',
    brand_model = p->>'brand_model', serial = p->>'serial', origin = p->>'origin', spec = p->>'spec', qty = q,
    unit_price = up, original_value = ov, received_date = nullif(p->>'received_date', '')::date,
    voucher_ref = p->>'voucher_ref', supplier = p->>'supplier', use_start_date = nullif(p->>'use_start_date', '')::date,
    useful_months = m, warranty_until = nullif(p->>'warranty_until', '')::date, location = p->>'location',
    note = p->>'note', images = coalesce(array(select jsonb_array_elements_text(p->'images')), '{}'),
    status = st, project_id = newp,
    holder = case when st = 'TRONG_KHO' then null else holder end,
    -- đổi tình trạng / nơi quản lý ở Sổ → phiếu trước đó không bỏ ghi được nữa (tránh đè lên thay đổi này)
    last_voucher_id = case when st is distinct from a.status or newp is distinct from a.project_id then null else last_voucher_id end
  where id = a.id;
  return a.id;
end $$;

-- FUNCTION: asset_unpost_lines(public.asset_vouchers)
CREATE OR REPLACE FUNCTION public.asset_unpost_lines(v public.asset_vouchers) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare l asset_voucher_lines; a assets; c assets;
begin
  for l in select * from asset_voucher_lines where voucher_id = v.id loop
    select * into a from assets where id = l.asset_id for update;
    if not found then continue; end if;
    if a.last_voucher_id is distinct from v.id then
      raise exception 'Thẻ % đã có phiếu hoặc thay đổi sau phiếu này; bỏ ghi phiếu sau trước', a.code;
    end if;
    if l.split_asset_id is not null then
      select * into c from assets where id = l.split_asset_id for update;
      if found then
        if c.last_voucher_id is distinct from v.id or exists (select 1 from assets where parent_id = c.id) then
          raise exception 'Thẻ % đã có phiếu hoặc thay đổi sau phiếu này; bỏ ghi phiếu sau trước', c.code;
        end if;
        update asset_voucher_lines set split_asset_id = null where id = l.id;
        delete from assets where id = c.id;
      end if;
      update assets set qty = (l.prev->>'qty')::numeric, original_value = (l.prev->>'original_value')::numeric,
        residual_value = (l.prev->>'residual_value')::numeric, last_voucher_id = (l.prev->>'last_voucher_id')::uuid
      where id = a.id;
      update asset_voucher_lines set prev = null where id = l.id;
    elsif l.prev is null and a.created_voucher_id = v.id then
      update asset_voucher_lines set asset_id = null where id = l.id;
      delete from assets where id = a.id;
    else
      update assets set status = l.prev->>'status',
        project_id = (l.prev->>'project_id')::uuid,
        transit_to_project_id = (l.prev->>'transit_to_project_id')::uuid,
        holder = l.prev->>'holder',
        received_date = (l.prev->>'received_date')::date,
        last_voucher_id = (l.prev->>'last_voucher_id')::uuid
      where id = a.id;
      update asset_voucher_lines set prev = null where id = l.id;
    end if;
  end loop;
end $$;

-- FUNCTION: can_opening(uuid)
CREATE OR REPLACE FUNCTION public.can_opening(p uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select is_admin() or has_perm(p, 'system', 'edit')
$$;

-- FUNCTION: can_unpost_m(uuid, uuid, timestamp with time zone, text)
CREATE OR REPLACE FUNCTION public.can_unpost_m(p uuid, creator uuid, posted timestamp with time zone, module text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select has_perm(p, module, 'approve')
      or (creator = auth.uid() and posted > now() - interval '24 hours' and has_perm(p, module, 'edit'))
$$;

-- FUNCTION: can_voucher(uuid, text, text)
CREATE OR REPLACE FUNCTION public.can_voucher(p uuid, m text, typ text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select case when typ = 'DK' then can_opening(p) else has_perm(p, m, 'edit') end
$$;

-- FUNCTION: cash_action(uuid, text, text)
CREATE OR REPLACE FUNCTION public.cash_action(p_id uuid, p_action text, p_reason text DEFAULT NULL::text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v cash_vouchers; uid uuid := auth.uid(); lim numeric;
begin
  perform set_config('app.rpc', 'on', true);
  select * into v from cash_vouchers where id = p_id for update;
  if not found then raise exception 'Không tìm thấy phiếu'; end if;
  if not in_project(v.project_id) then raise exception 'Bạn không có quyền ở dự án này'; end if;

  if p_action = 'submit' then
    if v.status <> 'draft' then raise exception 'Phiếu không ở trạng thái Nháp'; end if;
    if not can_voucher(v.project_id, 'cash', v.type) then raise exception 'Bạn không có quyền Sửa ở Quỹ tiền mặt (số dư đầu kỳ: quyền Sửa ở Hệ thống)'; end if;
    perform assert_open(v.project_id, v.date);
    if v.type = 'PT' and coalesce(trim(v.source), '') = '' then raise exception 'Phải chọn nguồn thu'; end if;
    if v.type = 'PC' then
      if v.expense_category_id is null then raise exception 'Phiếu chi phải chọn danh mục chi phí'; end if;
      -- 012: bỏ bước duyệt phiếu chi vượt hạn mức
    end if;
    update cash_vouchers set status = 'posted', posted_at = now(), posted_by = uid, reject_reason = null where id = v.id;

  elsif p_action = 'withdraw' then
    if v.status <> 'pending' then raise exception 'Phiếu không ở trạng thái Chờ duyệt'; end if;
    if v.created_by <> uid and not is_admin() then raise exception 'Chỉ người lập được rút lại'; end if;
    update cash_vouchers set status = 'draft' where id = v.id;
    return 'draft';

  elsif p_action = 'approve' then
    if v.status <> 'pending' then raise exception 'Phiếu không ở trạng thái Chờ duyệt'; end if;
    if not has_perm(v.project_id, 'cash', 'approve') then raise exception 'Bạn không có quyền Duyệt ở Quỹ tiền mặt'; end if;
    perform assert_open(v.project_id, v.date);
    update cash_vouchers set status = 'posted', posted_at = now(), posted_by = uid, approved_by = uid where id = v.id;

  elsif p_action = 'reject' then
    if v.status <> 'pending' then raise exception 'Phiếu không ở trạng thái Chờ duyệt'; end if;
    if not has_perm(v.project_id, 'cash', 'approve') then raise exception 'Bạn không có quyền Duyệt (trả lại phiếu) ở Quỹ tiền mặt'; end if;
    if coalesce(trim(p_reason), '') = '' then raise exception 'Phải ghi lý do trả lại'; end if;
    update cash_vouchers set status = 'draft', reject_reason = p_reason where id = v.id;
    return 'draft';

  elsif p_action in ('unpost','cancel') then
    if p_action = 'cancel' and v.status in ('draft','pending') then
      if v.created_by <> uid and not has_perm(v.project_id, 'cash', 'approve') then raise exception 'Không có quyền hủy phiếu này'; end if;
      update cash_vouchers set status = 'cancelled', reject_reason = p_reason where id = v.id;
      return 'cancelled';
    end if;
    if v.status <> 'posted' then raise exception 'Phiếu chưa ghi sổ'; end if;
    perform assert_open(v.project_id, v.date);
    if not can_unpost_m(v.project_id, v.created_by, v.posted_at, case when v.type = 'DK' then 'system' else 'cash' end) then
      raise exception 'Bạn cần quyền Sửa ở phân hệ này để bỏ ghi sổ / hủy phiếu';
    end if;
    update cash_vouchers set status = case when p_action = 'cancel' then 'cancelled' else 'draft' end,
      posted_at = null, posted_by = null, approved_by = null where id = v.id;
  else
    raise exception 'Thao tác không hợp lệ: %', p_action;
  end if;

  perform assert_cash_ok(v.project_id);
  return (select status from cash_vouchers where id = v.id);
end $$;

-- FUNCTION: fiscal_year_carry(integer)
CREATE OR REPLACE FUNCTION public.fiscal_year_carry(p_year integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare s date := make_date(p_year, 1, 1); e date := make_date(p_year, 12, 31); n int; locked int := 0; pr record; m date;
begin
  if not is_admin() then raise exception 'Chỉ Quản trị chuyển năm'; end if;
  if not exists (select 1 from fiscal_years where year = p_year) then raise exception 'Không có năm %', p_year; end if;
  select (select count(*) from stock_vouchers where date between s and e and status in ('draft','pending'))
       + (select count(*) from cash_vouchers where date between s and e and status in ('draft','pending'))
       + (select count(*) from asset_vouchers where date between s and e and status in ('draft','pending')) into n;
  if n > 0 then raise exception 'Năm % còn % phiếu Nháp: ghi sổ hoặc xóa trước khi chuyển năm', p_year, n; end if;
  insert into fiscal_years(year) values (p_year + 1) on conflict do nothing;
  for pr in select id from projects loop
    for m in select generate_series(s, make_date(p_year, 12, 1), interval '1 month')::date loop
      insert into period_locks(project_id, month, locked, note, updated_by, updated_at)
      values (pr.id, m, true, 'Chuyển năm ' || p_year || ' → ' || (p_year + 1), auth.uid(), now())
      on conflict (project_id, month) do update set locked = true, note = excluded.note, updated_by = excluded.updated_by, updated_at = excluded.updated_at
      where not period_locks.locked;
      locked := locked + 1;
    end loop;
  end loop;
  return jsonb_build_object('year', p_year + 1, 'months', locked);
end $$;

-- FUNCTION: fiscal_year_create(integer)
CREATE OR REPLACE FUNCTION public.fiscal_year_create(p_year integer) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare lo int; hi int;
begin
  if not is_admin() then raise exception 'Chỉ Quản trị tạo năm tài chính'; end if;
  select min(year), max(year) into lo, hi from fiscal_years;
  if exists (select 1 from fiscal_years where year = p_year) then raise exception 'Năm % đã có', p_year; end if;
  if lo is not null and p_year not in (lo - 1, hi + 1) then
    raise exception 'Chỉ tạo được năm % (năm cũ) hoặc % (năm tiếp theo)', lo - 1, hi + 1;
  end if;
  insert into fiscal_years(year) values (p_year);
end $$;

-- FUNCTION: fiscal_year_delete(integer)
CREATE OR REPLACE FUNCTION public.fiscal_year_delete(p_year integer) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare lo int; hi int; s date := make_date(p_year, 1, 1); e date := make_date(p_year, 12, 31); n int;
begin
  if not is_admin() then raise exception 'Chỉ Quản trị xóa năm tài chính'; end if;
  select min(year), max(year) into lo, hi from fiscal_years;
  if not exists (select 1 from fiscal_years where year = p_year) then raise exception 'Không có năm %', p_year; end if;
  if lo = hi then raise exception 'Phải còn ít nhất một năm tài chính'; end if;
  if p_year not in (lo, hi) then raise exception 'Chỉ xóa được năm đầu (%) hoặc năm cuối (%)', lo, hi; end if;
  select (select count(*) from stock_vouchers where date between s and e) + (select count(*) from cash_vouchers where date between s and e)
       + (select count(*) from asset_vouchers where date between s and e) + (select count(*) from pos where date between s and e)
       + (select count(*) from progress_updates where date between s and e) into n;
  if n > 0 then raise exception 'Năm % đã có % phiếu / PO / tiến độ, không xóa được', p_year, n; end if;
  delete from period_locks where month between s and e;
  delete from fiscal_years where year = p_year;
end $$;

-- FUNCTION: fmt_stock_no(text, date, integer)
CREATE OR REPLACE FUNCTION public.fmt_stock_no(p_type text, d date, n integer) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select case s.month_fmt when 'MM.YY' then to_char(d, 'MM.YY') when 'MMYY' then to_char(d, 'MMYY') else to_char(d, 'YYMM') end
         || s.sep || coalesce(nullif(s.codes->>p_type, ''), p_type) || s.sep || lpad(n::text, s.digits, '0')
  from numbering_settings s where s.id = 1
$$;

-- FUNCTION: guard_asset()
CREATE OR REPLACE FUNCTION public.guard_asset() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if public.via_rpc() then return new; end if;
  if tg_op = 'INSERT' then raise exception 'Thẻ CCDC/tài sản được tạo qua phiếu Nhận về dự án'; end if;
  if new.status is distinct from old.status or new.project_id is distinct from old.project_id
     or new.transit_to_project_id is distinct from old.transit_to_project_id or new.holder is distinct from old.holder
     or new.residual_value is distinct from old.residual_value or new.last_voucher_id is distinct from old.last_voucher_id
     or new.created_voucher_id is distinct from old.created_voucher_id or new.item_id is distinct from old.item_id then
    raise exception 'Vị trí, người giữ, tình trạng, giá trị còn lại chỉ đổi qua phiếu hoặc nút Cập nhật giá trị';
  end if;
  return new;
end $$;

-- FUNCTION: guard_lines()
CREATE OR REPLACE FUNCTION public.guard_lines() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare st text; vid uuid;
begin
  if public.via_rpc() then return coalesce(new, old); end if;
  if tg_op = 'DELETE' then vid := old.voucher_id; else vid := new.voucher_id; end if;
  execute format('select status from %I where id = $1', tg_argv[0]) into st using vid;
  if tg_op = 'DELETE' and st is null then return old; end if;  -- đang xóa cả phiếu
  if st is distinct from 'draft' then raise exception 'Phiếu không ở trạng thái Nháp, không sửa được dòng'; end if;
  if tg_op = 'UPDATE' and old.voucher_id <> new.voucher_id then raise exception 'Không chuyển dòng sang phiếu khác'; end if;
  if tg_argv[0] = 'asset_vouchers' and tg_op <> 'DELETE' then new.prev := null; end if;
  return coalesce(new, old);
end $_$;

-- FUNCTION: guard_po()
CREATE OR REPLACE FUNCTION public.guard_po() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if public.via_rpc() then return coalesce(new, old); end if;
  if tg_op = 'INSERT' then
    new.status := 'draft';
    if new.no is null then new.no := next_no('PO', new.project_id, new.date); end if;
    if new.source_wh_id is null then select id into new.source_wh_id from warehouses where kind = 'central' order by code limit 1; end if;
  elsif tg_op = 'UPDATE' then
    if new.status <> old.status then raise exception 'Trạng thái PO đổi qua nút Gửi / Đóng'; end if;
    if old.status = 'closed' then raise exception 'PO đã đóng, không sửa được'; end if;
    if new.project_id <> old.project_id or new.no <> old.no then raise exception 'Không đổi được dự án hoặc số PO'; end if;
  else
    if exists (select 1 from stock_vouchers where po_id = old.id)
       or exists (select 1 from stock_lines l join po_lines pl on pl.id = l.po_line_id where pl.po_id = old.id) then
      raise exception 'PO % đã có phiếu kho, không xóa được. Hãy Đóng PO', old.no;
    end if;
  end if;
  return coalesce(new, old);
end $$;

-- FUNCTION: guard_po_lines()
CREATE OR REPLACE FUNCTION public.guard_po_lines() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare st text;
begin
  if public.via_rpc() then return coalesce(new, old); end if;
  select status into st from pos where id = coalesce(new.po_id, old.po_id);
  if st = 'closed' and pg_trigger_depth() = 1 then raise exception 'PO đã đóng, không sửa được dòng'; end if;
  if tg_op <> 'DELETE' then
    if not exists (select 1 from items where id = new.item_id and kind = 'VT') then
      raise exception 'PO chỉ chọn được vật tư (không chọn CCDC / tài sản)';
    end if;
    if not exists (select 1 from work_items w where w.id = new.work_item_id and w.zone_id = new.zone_id) then
      raise exception 'Hạng mục không thuộc phân khu đã chọn';
    end if;
  end if;
  return coalesce(new, old);
end $$;

-- FUNCTION: guard_voucher()
CREATE OR REPLACE FUNCTION public.guard_voucher() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare prefix text;
begin
  if public.via_rpc() then return coalesce(new, old); end if;
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then raise exception 'Phiếu mới phải ở trạng thái Nháp'; end if;
    new.reject_reason := null; new.posted_at := null; new.posted_by := null; new.approved_by := null; new.submitted_at := null;
    perform assert_open(new.project_id, new.date);
    if tg_table_name = 'stock_vouchers' then
      if new.type = 'DK' and not can_opening(new.project_id) then raise exception 'Cần quyền Sửa ở Hệ thống để nhập số dư đầu kỳ'; end if;
      new.no := null; new.no_history := '{}';
    elsif new.no is null then
      prefix := case tg_table_name
        when 'asset_vouchers' then case new.type when 'NHAN' then 'NV' when 'GIAO' then 'GS' when 'THU_HOI' then 'TH'
                                                 when 'DIEU_CHUYEN' then 'DC' else 'HM' end
        else new.type end;
      new.no := next_no(prefix, new.project_id, new.date);
    end if;
  elsif tg_op = 'UPDATE' then
    if old.status <> 'draft' or new.status <> 'draft' then
      raise exception 'Chỉ sửa được phiếu Nháp. Phiếu đã ghi sổ phải Bỏ ghi sổ trước';
    end if;
    if new.type <> old.type or new.project_id <> old.project_id or new.no is distinct from old.no then
      raise exception 'Không đổi được loại phiếu, dự án hoặc số phiếu';
    end if;
    if tg_table_name = 'stock_vouchers' then new.no_history := old.no_history; end if;
    new.posted_at := old.posted_at; new.posted_by := old.posted_by; new.approved_by := old.approved_by;
    new.reject_reason := old.reject_reason; new.submitted_at := old.submitted_at;
    perform assert_open(old.project_id, old.date);
    perform assert_open(new.project_id, new.date);
  else
    perform assert_open(old.project_id, old.date);
    if old.status = 'pending' then raise exception 'Phiếu đang Chờ duyệt, phải Rút lại trước khi xóa'; end if;
    -- 017: mọi loại phiếu xóa được Nháp, Đã ghi sổ, Đã hủy (ai được xóa: policy p_del)
    if tg_table_name = 'asset_vouchers' and old.status = 'posted' then
      perform set_config('app.rpc', 'on', true);      -- cho phép sửa dòng phiếu đã ghi sổ (prev, split_asset_id)
      perform asset_unpost_lines(old);                -- trả thẻ về như trước phiếu; lỗi thì không xóa
      perform set_config('app.rpc', 'off', true);
    end if;
  end if;
  return coalesce(new, old);
end $$;

-- FUNCTION: lock_period(uuid, date, boolean, text)
CREATE OR REPLACE FUNCTION public.lock_period(p_project uuid, p_month date, p_lock boolean, p_note text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare m date := date_trunc('month', p_month)::date; e date := (date_trunc('month', p_month) + interval '1 month')::date; cnt int;
begin
  if not has_perm(p_project, 'lock', 'edit') then raise exception 'Bạn không có quyền Sửa ở Khóa sổ'; end if;
  if p_lock then
    select (select count(*) from stock_vouchers where project_id = p_project and date >= m and date < e and status in ('draft','pending'))
         + (select count(*) from asset_vouchers where project_id = p_project and date >= m and date < e and status in ('draft','pending'))
         + (select count(*) from cash_vouchers  where project_id = p_project and date >= m and date < e and status in ('draft','pending'))
      into cnt;
    if cnt > 0 then raise exception 'Còn % phiếu Nháp / Chờ duyệt trong tháng, cần xử lý trước khi khóa', cnt; end if;
  elsif coalesce(trim(p_note), '') = '' then
    raise exception 'Mở khóa sổ phải ghi lý do';
  end if;
  insert into period_locks(project_id, month, locked, note, updated_by, updated_at)
  values (p_project, m, p_lock, p_note, auth.uid(), now())
  on conflict (project_id, month) do update set locked = excluded.locked, note = excluded.note,
    updated_by = excluded.updated_by, updated_at = excluded.updated_at;
end $$;

-- FUNCTION: merge_items(uuid, uuid)
CREATE OR REPLACE FUNCTION public.merge_items(p_keep uuid, p_drop uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if not is_admin() then raise exception 'Chỉ Quản trị được gộp mã'; end if;
  if p_keep = p_drop then raise exception 'Hai mã phải khác nhau'; end if;
  if (select kind from items where id = p_keep) is distinct from (select kind from items where id = p_drop) then
    raise exception 'Chỉ gộp được hai mã cùng loại';
  end if;
  perform set_config('app.rpc', 'on', true);
  update po_lines set item_id = p_keep where item_id = p_drop;
  update stock_lines set item_id = p_keep where item_id = p_drop;
  update assets set item_id = p_keep where item_id = p_drop;
  update asset_voucher_lines set new_item_id = p_keep where new_item_id = p_drop;
  update items set active = false, note = coalesce(note || ' · ', '') || 'Đã gộp vào ' || (select code from items where id = p_keep)
  where id = p_drop;
end $$;

-- FUNCTION: next_no(text, uuid, date)
CREATE OR REPLACE FUNCTION public.next_no(prefix text, proj uuid, d date) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare pcode text; k text; v int;
begin
  select code into pcode from projects where id = proj;
  k := prefix || '-' || coalesce(pcode, 'X') || '-' || extract(year from coalesce(d, current_date))::int;
  insert into counters values (k, 1)
    on conflict (key) do update set n = counters.n + 1 returning n into v;
  return k || '-' || lpad(v::text, 4, '0');
end $$;

-- FUNCTION: numbering_check()
CREATE OR REPLACE FUNCTION public.numbering_check() RETURNS trigger
    LANGUAGE plpgsql
    AS $_$
declare k text; v text;
begin
  for k, v in select * from jsonb_each_text(new.codes) loop
    if v !~ '^[A-Za-z0-9]{1,6}$' then raise exception 'Ký hiệu "%" không hợp lệ: chỉ chữ và số, 1–6 ký tự', v; end if;
  end loop;
  new.codes := (select jsonb_object_agg(key, upper(value)) from jsonb_each_text(new.codes));
  new.updated_by := auth.uid(); new.updated_at := now();
  return new;
end $_$;

-- FUNCTION: perm_any(text, text)
CREATE OR REPLACE FUNCTION public.perm_any(m text, act text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select public.has_perm(null, m, act)
$$;

-- FUNCTION: po_action(uuid, text)
CREATE OR REPLACE FUNCTION public.po_action(p_id uuid, p_action text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare p pos;
begin
  perform set_config('app.rpc', 'on', true);
  select * into p from pos where id = p_id for update;
  if not found then raise exception 'Không tìm thấy PO'; end if;
  if not has_perm(p.project_id, 'po', 'edit') then raise exception 'Bạn không có quyền Sửa ở PO'; end if;
  if p_action = 'send' then
    if p.status <> 'draft' then raise exception 'PO không ở trạng thái Nháp'; end if;
    if not exists (select 1 from po_lines where po_id = p.id) then raise exception 'PO chưa có dòng'; end if;
    update pos set status = 'sent' where id = p.id;
    perform refresh_po_status(p.id);
  elsif p_action = 'close' then
    if p.status in ('draft','closed') then raise exception 'Chỉ đóng được PO đã gửi'; end if;
    update pos set status = 'closed' where id = p.id;
  elsif p_action = 'reopen' then
    if p.status <> 'closed' then raise exception 'PO chưa đóng'; end if;
    update pos set status = 'sent' where id = p.id;
    perform refresh_po_status(p.id);
  else
    raise exception 'Thao tác không hợp lệ';
  end if;
  return (select status from pos where id = p.id);
end $$;

-- FUNCTION: progress_check()
CREATE OR REPLACE FUNCTION public.progress_check() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare dq numeric; zp uuid;
begin
  select w.design_qty, z.project_id into dq, zp
  from work_items w join zones z on z.id = w.zone_id
  where w.id = new.work_item_id and w.zone_id = new.zone_id;
  if zp is null then raise exception 'Hạng mục không thuộc phân khu đã chọn'; end if;
  if zp <> new.project_id then raise exception 'Phân khu không thuộc dự án'; end if;
  if new.date > current_date + 1 then raise exception 'Ngày cập nhật không được ở tương lai'; end if;
  if coalesce(dq, 0) > 0 then
    if new.qty_done is null then raise exception 'Nhập khối lượng lũy kế đã làm xong'; end if;
    new.pct := round(new.qty_done / dq * 100, 2);
  elsif new.pct is null then
    raise exception 'Hạng mục chưa có khối lượng thiết kế, hãy nhập %% hoàn thành';
  end if;
  if new.pct > 100 and coalesce(dq, 0) = 0 then raise exception '%% hoàn thành tối đa 100'; end if;
  return new;
end $$;

-- FUNCTION: project_after_insert()
CREATE OR REPLACE FUNCTION public.project_after_insert() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare wid uuid;
begin
  insert into warehouses(code, name, kind, project_id)
  values ('K-' || new.code, 'Kho dự án ' || new.name, 'project', new.id)
  returning id into wid;
  update projects set warehouse_id = wid where id = new.id;
  return null;
end $$;

-- FUNCTION: project_delete(uuid)
CREATE OR REPLACE FUNCTION public.project_delete(p_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare p projects; used text[] := '{}';
begin
  select * into p from projects where id = p_id for update;
  if not found then raise exception 'Không tìm thấy dự án'; end if;
  if not has_perm(p_id, 'zone', 'delete') then raise exception 'Bạn không có quyền Xóa ở "Dự án, vị trí, hạng mục" của dự án này'; end if;
  if exists (select 1 from pos where project_id = p_id) then used := used || 'PO'::text; end if;
  if exists (select 1 from stock_vouchers where project_id = p_id) then used := used || 'phiếu kho'::text; end if;
  if exists (select 1 from asset_vouchers where p_id in (project_id, to_project_id)) then used := used || 'phiếu bàn giao TS, CCDC'::text; end if;
  if exists (select 1 from assets where p_id in (project_id, transit_to_project_id)) then used := used || 'thẻ tài sản, CCDC'::text; end if;
  if exists (select 1 from cash_vouchers where project_id = p_id) then used := used || 'phiếu thu chi'::text; end if;
  if exists (select 1 from progress_updates where project_id = p_id) then used := used || 'tiến độ'::text; end if;
  if array_length(used, 1) > 0 then
    raise exception 'Dự án % đã phát sinh % nên không xóa được', p.code, array_to_string(used, ', ');
  end if;
  delete from work_items where zone_id in (select id from zones where project_id = p_id);
  update zones set parent_id = null where project_id = p_id and parent_id is not null;
  delete from zones where project_id = p_id;
  delete from projects where id = p_id;
  delete from warehouses w where w.id = p.warehouse_id
    and not exists (select 1 from projects x where x.warehouse_id = w.id)
    and not exists (select 1 from stock_vouchers v where v.warehouse_id = w.id)
    and not exists (select 1 from pos o where o.source_wh_id = w.id);
end $$;

-- FUNCTION: refresh_po_status(uuid)
CREATE OR REPLACE FUNCTION public.refresh_po_status(p_po uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare st text; has_in boolean; all_done boolean;
begin
  if p_po is null then return; end if;
  select status into st from pos where id = p_po;
  if st not in ('sent','supplying','done') then return; end if;
  select bool_or(received > 0), bool_and(supplied >= qty) into has_in, all_done from po_line_progress where po_id = p_po;
  perform set_config('app.rpc', 'on', true);
  update pos set status = case when coalesce(all_done, false) and coalesce(has_in, false) then 'done'
                              when coalesce(has_in, false) then 'supplying' else 'sent' end
  where id = p_po;
end $$;

-- FUNCTION: renumber_stock(uuid, date, text, boolean)
CREATE OR REPLACE FUNCTION public.renumber_stock(p_project uuid, p_month date, p_type text, p_apply boolean DEFAULT false) RETURNS TABLE(id uuid, date date, status text, old_no text, new_no text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare m date := date_trunc('month', p_month)::date; e date := (date_trunc('month', p_month) + interval '1 month')::date; cnt int;
begin
  if not has_perm(p_project, 'system', 'edit') then raise exception 'Bạn không có quyền Sửa ở Hệ thống'; end if;
  if p_type not in ('NK','XK','TL','TT','XH','DK') then raise exception 'Loại phiếu không hợp lệ'; end if;
  create temp table if not exists _renum(id uuid, date date, status text, old_no text, new_no text) on commit drop;
  delete from _renum;
  insert into _renum
  select v.id, v.date, v.status, v.no, fmt_stock_no(p_type, m, (row_number() over (order by v.date, v.posted_at nulls last, v.submitted_at nulls last, v.created_at, v.id))::int)
  from stock_vouchers v
  where v.project_id = p_project and v.type = p_type and v.date >= m and v.date < e and v.no is not null;
  if p_apply then
    perform assert_open(p_project, m);
    perform set_config('app.rpc', 'on', true);
    update stock_vouchers v set no = 'tmp-' || v.id from _renum r where r.id = v.id and r.old_no <> r.new_no;
    update stock_vouchers v set no = r.new_no, no_history = v.no_history || r.old_no from _renum r where r.id = v.id and r.old_no <> r.new_no;
    select count(*) into cnt from _renum;
    insert into counters values ('S|' || p_project || '|' || p_type || '|' || to_char(m, 'YYYY-MM'), cnt)
      on conflict (key) do update set n = excluded.n;
    insert into audit_log(table_name, record_id, action, new_data)
    values ('stock_vouchers', p_project::text, 'renumber', jsonb_build_object('month', to_char(m, 'MM/YYYY'), 'type', p_type,
      'changes', (select coalesce(jsonb_agg(jsonb_build_object('old', x.old_no, 'new', x.new_no)), '[]') from _renum x where x.old_no <> x.new_no)));
  end if;
  return query select r.id, r.date, r.status, r.old_no, r.new_no from _renum r order by r.new_no;
end $$;

-- FUNCTION: set_level_names(uuid, text[])
CREATE OR REPLACE FUNCTION public.set_level_names(p_project uuid, p_names text[]) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if not has_perm(p_project, 'zone', 'edit') then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  update projects set level_names = coalesce(array_remove(p_names, ''), '{}') where id = p_project;
end $$;

-- FUNCTION: stamp()
CREATE OR REPLACE FUNCTION public.stamp() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.created_at := now();
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  new.updated_at := now();
  return new;
end $$;

-- FUNCTION: stock_action(uuid, text, text)
CREATE OR REPLACE FUNCTION public.stock_action(p_id uuid, p_action text, p_reason text DEFAULT NULL::text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v stock_vouchers; uid uuid := auth.uid(); needs boolean; r record; n int;
begin
  perform set_config('app.rpc', 'on', true);
  select * into v from stock_vouchers where id = p_id for update;
  if not found then raise exception 'Không tìm thấy phiếu'; end if;
  if not in_project(v.project_id) then raise exception 'Bạn không có quyền ở dự án này'; end if;
  needs := false;                      -- 012: bỏ bước duyệt

  if p_action = 'submit' then
    if v.status <> 'draft' then raise exception 'Phiếu không ở trạng thái Nháp'; end if;
    if v.type = 'DK' then
      if not can_opening(v.project_id) then raise exception 'Cần quyền Sửa ở Hệ thống để ghi số dư đầu kỳ'; end if;
    elsif not has_perm(v.project_id, 'stock', 'edit') then raise exception 'Bạn không có quyền Sửa ở Phiếu kho'; end if;
    perform assert_open(v.project_id, v.date);
    select count(*) into n from stock_lines where voucher_id = v.id;
    if n = 0 then raise exception 'Phiếu chưa có dòng vật tư'; end if;
    if exists (select 1 from stock_lines l join items i on i.id = l.item_id where l.voucher_id = v.id and i.kind <> 'VT') then
      raise exception 'Phiếu kho chỉ dùng cho vật tư';
    end if;
    if v.type = 'NK' then
      -- 009: PO không bắt buộc. Có chọn PO thì PO phải hợp lệ; dòng nào gắn dòng PO thì phải đúng PO đó.
      if v.po_id is not null and not exists (select 1 from pos where id = v.po_id and project_id = v.project_id and status in ('sent','supplying','done')) then
        raise exception 'PO chưa gửi Tổng kho, đã đóng hoặc không thuộc dự án';
      end if;
      if v.po_id is null then
        update stock_lines set po_line_id = null where voucher_id = v.id;
      end if;
      if exists (select 1 from stock_lines l where l.voucher_id = v.id and l.po_line_id is not null and
                 not exists (select 1 from po_lines pl where pl.id = l.po_line_id and pl.po_id = v.po_id and pl.item_id = l.item_id)) then
        raise exception 'Dòng gắn PO phải đúng dòng của PO đã chọn và đúng vật tư';
      end if;
      update stock_lines l set zone_id = pl.zone_id, work_item_id = pl.work_item_id
        from po_lines pl where pl.id = l.po_line_id and l.voucher_id = v.id;
    elsif v.type in ('XK','TL') then
      if v.crew_id is null then raise exception 'Phải chọn tổ đội'; end if;
      if exists (select 1 from stock_lines where voucher_id = v.id and (zone_id is null or work_item_id is null)) then
        raise exception 'Mỗi dòng phải có phân khu và hạng mục';
      end if;
    elsif v.type = 'TT' then
      if coalesce(trim(v.reason), '') = '' then raise exception 'Phải ghi lý do trả kho tổng'; end if;
      -- 009: dòng PO không bắt buộc (không gắn thì không trừ vào % cấp của PO)
      if exists (select 1 from stock_lines l where l.voucher_id = v.id and l.po_line_id is not null and
                 not exists (select 1 from po_lines pl join pos po on po.id = pl.po_id
                   where pl.id = l.po_line_id and po.project_id = v.project_id and pl.item_id = l.item_id)) then
        raise exception 'Dòng PO đã chọn không thuộc dự án hoặc khác vật tư';
      end if;
      update stock_lines l set zone_id = pl.zone_id, work_item_id = pl.work_item_id
        from po_lines pl where pl.id = l.po_line_id and l.voucher_id = v.id;
    elsif v.type = 'XH' then
      if v.cancel_reason_id is null then raise exception 'Phải chọn lý do hủy'; end if;
      -- Quy tắc 5 luồng: chỉ hủy từ kho dự án. Hàng lỗi ở khu thi công phải lập phiếu trả lại kho dự án trước.
      update stock_lines set zone_id = null, work_item_id = null, po_line_id = null where voucher_id = v.id;
    end if;
    if v.type in ('XK','TL','DK') then
      update stock_lines set po_line_id = null where voucher_id = v.id;
    end if;
    if exists (select 1 from stock_lines where voucher_id = v.id and work_item_id is not null and zone_id is not null
               and not exists (select 1 from work_items w where w.id = work_item_id and w.zone_id = stock_lines.zone_id)) then
      raise exception 'Có dòng chọn hạng mục không thuộc phân khu';
    end if;
    if v.no is null then
      update stock_vouchers set no = stock_no(v.project_id, v.type, v.date) where id = v.id;
    end if;
    if needs then
      update stock_vouchers set status = 'pending', submitted_at = now(), reject_reason = null where id = v.id;
      return 'pending';
    end if;
    update stock_vouchers set status = 'posted', posted_at = now(), posted_by = uid, reject_reason = null where id = v.id;

  elsif p_action = 'withdraw' then
    if v.status <> 'pending' then raise exception 'Phiếu không ở trạng thái Chờ duyệt'; end if;
    if v.created_by <> uid and not is_admin() then raise exception 'Chỉ người lập được rút lại'; end if;
    update stock_vouchers set status = 'draft' where id = v.id;
    return 'draft';

  elsif p_action = 'approve' then
    if v.status <> 'pending' then raise exception 'Phiếu không ở trạng thái Chờ duyệt'; end if;
    if not has_perm(v.project_id, 'stock', 'approve') then raise exception 'Bạn không có quyền Duyệt ở Phiếu kho'; end if;
    perform assert_open(v.project_id, v.date);
    update stock_vouchers set status = 'posted', posted_at = now(), posted_by = uid, approved_by = uid where id = v.id;

  elsif p_action = 'reject' then
    if v.status <> 'pending' then raise exception 'Phiếu không ở trạng thái Chờ duyệt'; end if;
    if not has_perm(v.project_id, 'stock', 'approve') then raise exception 'Bạn không có quyền Duyệt (trả lại phiếu) ở Phiếu kho'; end if;
    if coalesce(trim(p_reason), '') = '' then raise exception 'Phải ghi lý do trả lại'; end if;
    update stock_vouchers set status = 'draft', reject_reason = p_reason where id = v.id;
    return 'draft';

  elsif p_action in ('unpost','cancel') then
    if p_action = 'cancel' and v.status in ('draft','pending') then
      if v.created_by <> uid and not has_perm(v.project_id, 'stock', 'approve') then raise exception 'Không có quyền hủy phiếu này'; end if;
      update stock_vouchers set status = 'cancelled', reject_reason = p_reason where id = v.id;
      return 'cancelled';
    end if;
    if v.status <> 'posted' then raise exception 'Phiếu chưa ghi sổ'; end if;
    perform assert_open(v.project_id, v.date);
    if not can_unpost_m(v.project_id, v.created_by, v.posted_at, case when v.type = 'DK' then 'system' else 'stock' end) then
      raise exception 'Bạn cần quyền Sửa ở phân hệ này để bỏ ghi sổ / hủy phiếu';
    end if;
    update stock_vouchers set status = case when p_action = 'cancel' then 'cancelled' else 'draft' end,
      posted_at = null, posted_by = null, approved_by = null where id = v.id;
  else
    raise exception 'Thao tác không hợp lệ: %', p_action;
  end if;

  -- Sau khi ghi sổ / bỏ ghi: cập nhật PO. 009: cho phép tồn âm (web cảnh báo trước khi ghi).
  for r in select distinct pl.po_id from stock_lines l join po_lines pl on pl.id = l.po_line_id where l.voucher_id = v.id loop
    perform refresh_po_status(r.po_id);
  end loop;
  select status into v.status from stock_vouchers where id = v.id;
  return v.status;
end $$;

-- FUNCTION: stock_lines_po_refresh()
CREATE OR REPLACE FUNCTION public.stock_lines_po_refresh() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare po uuid; prev text := coalesce(current_setting('app.rpc', true), '');
begin
  if old.po_line_id is null then return null; end if;
  select po_id into po from po_lines where id = old.po_line_id;
  perform refresh_po_status(po);
  perform set_config('app.rpc', prev, true);
  return null;
end $$;

-- FUNCTION: stock_no(uuid, text, date)
CREATE OR REPLACE FUNCTION public.stock_no(p_project uuid, p_type text, d date) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare k text := 'S|' || p_project || '|' || p_type || '|' || to_char(d, 'YYYY-MM'); v int; candidate text;
begin
  loop
    insert into counters values (k, 1) on conflict (key) do update set n = counters.n + 1 returning n into v;
    candidate := fmt_stock_no(p_type, d, v);
    exit when not exists (select 1 from stock_vouchers where project_id = p_project and no = candidate);
  end loop;
  return candidate;
end $$;

-- FUNCTION: update_residual(uuid, numeric, text)
CREATE OR REPLACE FUNCTION public.update_residual(p_asset uuid, p_value numeric, p_note text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare a assets;
begin
  perform set_config('app.rpc', 'on', true);
  select * into a from assets where id = p_asset for update;
  if not found then raise exception 'Không tìm thấy thẻ'; end if;
  if not has_perm(coalesce(a.project_id, a.transit_to_project_id), 'asset', 'approve') then
    raise exception 'Bạn không có quyền Duyệt ở CCDC & Tài sản (cập nhật giá trị còn lại)';
  end if;
  if p_value < 0 then raise exception 'Giá trị không được âm'; end if;
  update assets set residual_value = p_value, residual_updated_at = now() where id = a.id;
  insert into asset_value_history(asset_id, value, note) values (a.id, p_value, p_note);
end $$;

-- FUNCTION: via_rpc()
CREATE OR REPLACE FUNCTION public.via_rpc() RETURNS boolean
    LANGUAGE sql STABLE
    AS $$
  select coalesce(current_setting('app.rpc', true), '') = 'on'
$$;

-- FUNCTION: voucher_save(text, uuid, jsonb, jsonb, boolean)
CREATE OR REPLACE FUNCTION public.voucher_save(p_kind text, p_id uuid, p_header jsonb, p_lines jsonb, p_post boolean) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $_$
declare
  vt text; lt text; fn text; cols text; lcols text;
  vid uuid := p_id; old_status text; old_date date; new_date date; st text; ls jsonb;
begin
  case p_kind
    when 'stock' then vt := 'stock_vouchers'; lt := 'stock_lines'; fn := 'stock_action';
    when 'cash'  then vt := 'cash_vouchers';  lt := null;          fn := 'cash_action';
    when 'asset' then vt := 'asset_vouchers'; lt := 'asset_voucher_lines'; fn := 'asset_action';
    else raise exception 'Loại phiếu không hợp lệ: %', p_kind;
  end case;

  -- Cột được phép ghi từ web: cột thật của bảng có trong header, trừ cột do hệ thống quản lý
  select string_agg(quote_ident(c.column_name), ',') into cols
  from information_schema.columns c
  where c.table_schema = 'public' and c.table_name = vt and p_header ? c.column_name
    and c.column_name not in ('id','no','no_history','status','posted_at','posted_by','approved_by','submitted_at',
                              'reject_reason','created_by','created_at','updated_by','updated_at');
  if cols is null then raise exception 'Phiếu chưa có thông tin'; end if;

  if vid is not null then
    execute format('select status, date from %I where id = $1', vt) into old_status, old_date using vid;
    if old_status is null then raise exception 'Không tìm thấy phiếu'; end if;
    if old_status = 'cancelled' then raise exception 'Phiếu đã hủy không sửa được'; end if;
    new_date := coalesce((p_header->>'date')::date, old_date);
    if extract(year from new_date) <> extract(year from old_date) then
      raise exception 'Không đổi được ngày phiếu sang năm khác (phiếu thuộc năm %)', extract(year from old_date);
    end if;
    if old_status = 'posted' then
      execute format('select %I($1, ''unpost'', null)', fn) using vid;
      perform set_config('app.rpc', 'off', true);   -- các bước sau lại qua đủ kiểm tra của trigger
    end if;
    execute format('update %I set (%s) = (select %s from jsonb_populate_record(null::%I, $1)) where id = $2', vt, cols, cols, vt)
      using p_header, vid;
  else
    execute format('insert into %I (%s) select %s from jsonb_populate_record(null::%I, $1) returning id', vt, cols, cols, vt)
      into vid using p_header;
  end if;

  if lt is not null then
    execute format('delete from %I where voucher_id = $1', lt) using vid;
    select coalesce(jsonb_agg(e || jsonb_build_object('voucher_id', vid)), '[]') into ls from jsonb_array_elements(coalesce(p_lines, '[]')) e;
    if jsonb_array_length(ls) > 0 then
      select string_agg(quote_ident(c.column_name), ',') into lcols
      from information_schema.columns c
      where c.table_schema = 'public' and c.table_name = lt and c.column_name not in ('id','prev','split_asset_id')
        and exists (select 1 from jsonb_array_elements(ls) e where e ? c.column_name);
      execute format('insert into %I (%s) select %s from jsonb_populate_recordset(null::%I, $1)', lt, lcols, lcols, lt) using ls;
    end if;
  end if;

  if p_post then
    execute format('select %I($1, ''submit'', null)', fn) using vid;
    perform set_config('app.rpc', 'off', true);
  end if;
  execute format('select status from %I where id = $1', vt) into st using vid;
  return jsonb_build_object('id', vid, 'status', st);
end $_$;

-- FUNCTION: zone_clone(uuid, jsonb, boolean, text)
CREATE OR REPLACE FUNCTION public.zone_clone(p_src uuid, p_targets jsonb, p_qty boolean DEFAULT true, p_find text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare s record; t jsonb; nid uuid; z0 int; w0 int; z1 int; w1 int;
begin
  select * into s from zones where id = p_src;
  if s.id is null then raise exception 'Không tìm thấy vị trí mẫu'; end if;
  if not has_perm(s.project_id, 'zone', 'edit') then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  if jsonb_array_length(coalesce(p_targets, '[]')) = 0 then raise exception 'Chưa có vị trí đích'; end if;
  if jsonb_array_length(p_targets) > 200 then raise exception 'Mỗi lần nhân bản tối đa 200 vị trí'; end if;
  select count(*) into z0 from zones where project_id = s.project_id;
  select count(*) into w0 from work_items w join zones z on z.id = w.zone_id where z.project_id = s.project_id;
  for t in select * from jsonb_array_elements(p_targets) loop
    if coalesce(t->>'code', '') = '' or coalesce(t->>'name', '') = '' then raise exception 'Vị trí đích thiếu mã hoặc tên'; end if;
    if t->>'code' = s.code then continue; end if;
    select id into nid from zones
    where project_id = s.project_id and parent_id is not distinct from s.parent_id and code = t->>'code';
    if nid is null then
      insert into zones(project_id, parent_id, code, name, sort)
      values (s.project_id, s.parent_id, t->>'code', t->>'name', s.sort) returning id into nid;
    end if;
    perform zone_copy_children(p_src, nid, p_qty, p_find, t->>'repl');
  end loop;
  select count(*) into z1 from zones where project_id = s.project_id;
  select count(*) into w1 from work_items w join zones z on z.id = w.zone_id where z.project_id = s.project_id;
  return jsonb_build_object('zones', z1 - z0, 'work_items', w1 - w0);
end $$;

-- FUNCTION: zone_copy_children(uuid, uuid, boolean, text, text)
CREATE OR REPLACE FUNCTION public.zone_copy_children(p_src uuid, p_dst uuid, p_qty boolean, p_find text, p_repl text) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare c record; nid uuid; pid uuid;
begin
  select project_id into pid from zones where id = p_dst;
  insert into work_items(zone_id, code, name, unit, design_qty, sort)
  select p_dst, w.code, w.name, w.unit, case when p_qty then w.design_qty else 0 end, w.sort
  from work_items w
  where w.zone_id = p_src and w.active
    and not exists (select 1 from work_items x where x.zone_id = p_dst and x.code = w.code);
  for c in select * from zones where parent_id = p_src and active order by sort, code loop
    select id into nid from zones where parent_id = p_dst and code = c.code;
    if nid is null then
      insert into zones(project_id, parent_id, code, name, sort)
      values (pid, p_dst, c.code,
              case when coalesce(p_find, '') = '' then c.name else replace(c.name, p_find, coalesce(p_repl, '')) end, c.sort)
      returning id into nid;
    end if;
    perform zone_copy_children(c.id, nid, p_qty, p_find, p_repl);
  end loop;
end $$;

-- FUNCTION: zone_tree_check()
CREATE OR REPLACE FUNCTION public.zone_tree_check() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare pp uuid; cur uuid; d int := 1;
begin
  if new.parent_id is null then return new; end if;
  if new.parent_id = new.id then raise exception 'Vị trí không thể là con của chính nó'; end if;
  select project_id into pp from zones where id = new.parent_id;
  if pp is distinct from new.project_id then raise exception 'Vị trí cha phải cùng dự án'; end if;
  cur := new.parent_id;
  while cur is not null loop
    d := d + 1;
    if cur = new.id then raise exception 'Không chuyển vị trí vào nhánh con của chính nó'; end if;
    if d > 8 then raise exception 'Cây vị trí tối đa 8 cấp'; end if;
    select parent_id into cur from zones where id = cur;
  end loop;
  return new;
end $$;

-- TABLE: asset_value_history
CREATE TABLE public.asset_value_history (
    id bigint NOT NULL,
    asset_id uuid NOT NULL,
    value numeric(18,2) NOT NULL,
    note text,
    updated_by uuid DEFAULT auth.uid(),
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- SEQUENCE: asset_value_history_id_seq
CREATE SEQUENCE public.asset_value_history_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

-- SEQUENCE OWNED BY: asset_value_history_id_seq
ALTER SEQUENCE public.asset_value_history_id_seq OWNED BY public.asset_value_history.id;

-- TABLE: asset_voucher_lines
CREATE TABLE public.asset_voucher_lines (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    voucher_id uuid NOT NULL,
    asset_id uuid,
    new_item_id uuid,
    new_code text,
    new_serial text,
    new_qty numeric(18,2),
    new_value numeric(18,2),
    condition text,
    note text,
    prev jsonb,
    sort integer DEFAULT 0 NOT NULL,
    qty numeric(18,2),
    split_asset_id uuid,
    CONSTRAINT asset_voucher_lines_condition_check CHECK ((condition = ANY (ARRAY['TOT'::text, 'HONG'::text, 'MAT'::text]))),
    CONSTRAINT asset_voucher_lines_qty_check CHECK ((qty > (0)::numeric))
);

-- TABLE: assets
CREATE TABLE public.assets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    item_id uuid,
    code text NOT NULL,
    serial text,
    qty numeric(18,2) DEFAULT 1 NOT NULL,
    original_value numeric(18,2) DEFAULT 0 NOT NULL,
    residual_value numeric(18,2) DEFAULT 0 NOT NULL,
    residual_updated_at timestamp with time zone,
    project_id uuid,
    transit_to_project_id uuid,
    holder text,
    status text DEFAULT 'TRONG_KHO'::text NOT NULL,
    received_date date,
    images text[] DEFAULT '{}'::text[] NOT NULL,
    note text,
    created_voucher_id uuid,
    last_voucher_id uuid,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now(),
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now(),
    kind text NOT NULL,
    name text NOT NULL,
    unit_id uuid NOT NULL,
    group_name text,
    brand_model text,
    origin text,
    spec text,
    unit_price numeric(18,2),
    voucher_ref text,
    supplier text,
    use_start_date date,
    useful_months integer,
    warranty_until date,
    location text,
    parent_id uuid,
    CONSTRAINT assets_kind_check CHECK ((kind = ANY (ARRAY['CCDC'::text, 'TS'::text]))),
    CONSTRAINT assets_qty_chk CHECK (((qty >= (0)::numeric) AND (original_value >= (0)::numeric) AND (residual_value >= (0)::numeric))),
    CONSTRAINT assets_status_check CHECK ((status = ANY (ARRAY['TRONG_KHO'::text, 'DANG_DUNG'::text, 'SUA_CHUA'::text, 'HONG'::text, 'MAT'::text, 'THANH_LY'::text, 'TREN_DUONG'::text, 'DA_DIEU_CHUYEN'::text]))),
    CONSTRAINT assets_unit_price_check CHECK ((unit_price >= (0)::numeric)),
    CONSTRAINT assets_useful_months_check CHECK ((useful_months > 0))
);

-- TABLE: cancel_reasons
CREATE TABLE public.cancel_reasons (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    code text NOT NULL,
    name text NOT NULL,
    active boolean DEFAULT true NOT NULL
);

-- TABLE: cash_vouchers
CREATE TABLE public.cash_vouchers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    type text NOT NULL,
    no text,
    date date DEFAULT CURRENT_DATE NOT NULL,
    person text NOT NULL,
    source text,
    expense_category_id uuid,
    reason text NOT NULL,
    amount numeric(18,2) NOT NULL,
    zone_id uuid,
    work_item_id uuid,
    images text[] DEFAULT '{}'::text[] NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    reject_reason text,
    submitted_at timestamp with time zone,
    posted_at timestamp with time zone,
    posted_by uuid,
    approved_by uuid,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now(),
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now(),
    CONSTRAINT cash_vouchers_amount_check CHECK (((amount > (0)::numeric) OR ((type = 'DK'::text) AND (amount <> (0)::numeric)))),
    CONSTRAINT cash_vouchers_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'pending'::text, 'posted'::text, 'cancelled'::text]))),
    CONSTRAINT cash_vouchers_type_check CHECK ((type = ANY (ARRAY['PT'::text, 'PC'::text, 'DK'::text])))
);

-- VIEW: cash_balance
CREATE VIEW public.cash_balance WITH (security_invoker='true') AS
 SELECT project_id,
    sum(
        CASE
            WHEN (type = ANY (ARRAY['PT'::text, 'DK'::text])) THEN amount
            ELSE (- amount)
        END) AS balance
   FROM public.cash_vouchers
  WHERE (status = 'posted'::text)
  GROUP BY project_id;

-- TABLE: counters
CREATE TABLE public.counters (
    key text NOT NULL,
    n integer NOT NULL
);

-- TABLE: crews
CREATE TABLE public.crews (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    code text NOT NULL,
    name text NOT NULL,
    leader text,
    phone text,
    active boolean DEFAULT true NOT NULL
);

-- TABLE: expense_categories
CREATE TABLE public.expense_categories (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    parent_id uuid,
    code text NOT NULL,
    name text NOT NULL,
    active boolean DEFAULT true NOT NULL
);

-- TABLE: fiscal_years
CREATE TABLE public.fiscal_years (
    year integer NOT NULL,
    created_by uuid DEFAULT auth.uid(),
    created_at timestamp with time zone DEFAULT now(),
    CONSTRAINT fiscal_years_year_check CHECK (((year >= 2000) AND (year <= 2100)))
);

-- TABLE: items
CREATE TABLE public.items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    kind text NOT NULL,
    code text NOT NULL,
    name text NOT NULL,
    unit_id uuid NOT NULL,
    category text,
    spec text,
    images text[] DEFAULT '{}'::text[] NOT NULL,
    note text,
    active boolean DEFAULT true NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now(),
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now(),
    CONSTRAINT items_category_check CHECK ((category = ANY (ARRAY['CHINH'::text, 'PHU'::text]))),
    CONSTRAINT items_category_chk CHECK (((kind <> 'VT'::text) OR (category IS NOT NULL))),
    CONSTRAINT items_kind_check CHECK ((kind = ANY (ARRAY['VT'::text, 'CCDC'::text, 'TS'::text])))
);

-- TABLE: numbering_settings
CREATE TABLE public.numbering_settings (
    id integer DEFAULT 1 NOT NULL,
    month_fmt text DEFAULT 'MM.YY'::text NOT NULL,
    sep text DEFAULT '-'::text NOT NULL,
    digits integer DEFAULT 3 NOT NULL,
    codes jsonb DEFAULT '{"DK": "DK", "NK": "NK", "TL": "TL", "TT": "TT", "XH": "XH", "XK": "XK"}'::jsonb NOT NULL,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now(),
    CONSTRAINT numbering_settings_digits_check CHECK ((digits = ANY (ARRAY[3, 4]))),
    CONSTRAINT numbering_settings_id_check CHECK ((id = 1)),
    CONSTRAINT numbering_settings_month_fmt_check CHECK ((month_fmt = ANY (ARRAY['MM.YY'::text, 'MMYY'::text, 'YYMM'::text]))),
    CONSTRAINT numbering_settings_sep_check CHECK ((sep = ANY (ARRAY['-'::text, '/'::text, '.'::text])))
);

-- TABLE: period_locks
CREATE TABLE public.period_locks (
    project_id uuid NOT NULL,
    month date NOT NULL,
    locked boolean DEFAULT true NOT NULL,
    note text,
    updated_by uuid DEFAULT auth.uid(),
    updated_at timestamp with time zone DEFAULT now()
);

-- VIEW: po_line_progress
CREATE VIEW public.po_line_progress AS
SELECT
    NULL::uuid AS id,
    NULL::uuid AS po_id,
    NULL::uuid AS zone_id,
    NULL::uuid AS work_item_id,
    NULL::uuid AS item_id,
    NULL::numeric(18,2) AS qty,
    NULL::date AS need_date,
    NULL::text AS note,
    NULL::integer AS sort,
    NULL::uuid AS project_id,
    NULL::text AS po_no,
    NULL::text AS po_type,
    NULL::text AS po_status,
    NULL::date AS po_date,
    NULL::numeric AS received,
    NULL::numeric AS returned,
    NULL::numeric AS supplied;

-- TABLE: po_lines
CREATE TABLE public.po_lines (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    po_id uuid NOT NULL,
    zone_id uuid NOT NULL,
    work_item_id uuid NOT NULL,
    item_id uuid NOT NULL,
    qty numeric(18,2) NOT NULL,
    need_date date,
    note text,
    sort integer DEFAULT 0 NOT NULL,
    CONSTRAINT po_lines_qty_check CHECK ((qty >= (0)::numeric))
);

-- TABLE: pos
CREATE TABLE public.pos (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    no text,
    date date DEFAULT CURRENT_DATE NOT NULL,
    source_wh_id uuid,
    basis text NOT NULL,
    attachments text[] DEFAULT '{}'::text[] NOT NULL,
    po_type text DEFAULT 'GOC'::text NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    note text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now(),
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now(),
    CONSTRAINT pos_po_type_check CHECK ((po_type = ANY (ARRAY['GOC'::text, 'BO_SUNG'::text, 'PHAT_SINH'::text]))),
    CONSTRAINT pos_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'sent'::text, 'supplying'::text, 'done'::text, 'closed'::text])))
);

-- TABLE: progress_updates
CREATE TABLE public.progress_updates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    zone_id uuid NOT NULL,
    work_item_id uuid NOT NULL,
    date date DEFAULT CURRENT_DATE NOT NULL,
    qty_done numeric(18,2),
    pct numeric(7,2) NOT NULL,
    note text,
    images text[] DEFAULT '{}'::text[] NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now(),
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now(),
    CONSTRAINT progress_updates_pct_check CHECK ((pct >= (0)::numeric)),
    CONSTRAINT progress_updates_qty_done_check CHECK (((qty_done IS NULL) OR (qty_done >= (0)::numeric)))
);

-- TABLE: stock_lines
CREATE TABLE public.stock_lines (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    voucher_id uuid NOT NULL,
    item_id uuid NOT NULL,
    qty numeric(18,2) NOT NULL,
    po_line_id uuid,
    zone_id uuid,
    work_item_id uuid,
    note text,
    sort integer DEFAULT 0 NOT NULL,
    CONSTRAINT stock_lines_qty_check CHECK ((qty > (0)::numeric))
);

-- TABLE: stock_vouchers
CREATE TABLE public.stock_vouchers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    type text NOT NULL,
    no text,
    date date DEFAULT CURRENT_DATE NOT NULL,
    warehouse_id uuid NOT NULL,
    po_id uuid,
    central_no text,
    crew_id uuid,
    cancel_reason_id uuid,
    reason text,
    deliverer text,
    receiver text,
    description text,
    images text[] DEFAULT '{}'::text[] NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    reject_reason text,
    submitted_at timestamp with time zone,
    posted_at timestamp with time zone,
    posted_by uuid,
    approved_by uuid,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now(),
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now(),
    no_history text[] DEFAULT '{}'::text[] NOT NULL,
    CONSTRAINT stock_vouchers_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'pending'::text, 'posted'::text, 'cancelled'::text]))),
    CONSTRAINT stock_vouchers_type_check CHECK ((type = ANY (ARRAY['NK'::text, 'XK'::text, 'TL'::text, 'TT'::text, 'XH'::text, 'DK'::text])))
);

-- VIEW: stock_moves
CREATE VIEW public.stock_moves WITH (security_invoker='true') AS
 SELECT l.id AS line_id,
    v.id AS voucher_id,
    v.project_id,
    v.type,
    v.no,
    v.date,
    v.warehouse_id,
    v.crew_id,
    v.cancel_reason_id,
    v.po_id,
    l.item_id,
    l.po_line_id,
    l.zone_id,
    l.work_item_id,
    l.qty,
    l.note,
        CASE
            WHEN (v.type = ANY (ARRAY['NK'::text, 'TL'::text, 'DK'::text])) THEN l.qty
            ELSE (- l.qty)
        END AS signed_qty
   FROM (public.stock_lines l
     JOIN public.stock_vouchers v ON ((v.id = l.voucher_id)))
  WHERE (v.status = 'posted'::text);

-- VIEW: stock_balance
CREATE VIEW public.stock_balance WITH (security_invoker='true') AS
 SELECT warehouse_id,
    item_id,
    sum(signed_qty) AS qty
   FROM public.stock_moves
  GROUP BY warehouse_id, item_id;

-- TABLE: warehouses
CREATE TABLE public.warehouses (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    code text NOT NULL,
    name text NOT NULL,
    kind text DEFAULT 'project'::text NOT NULL,
    project_id uuid,
    active boolean DEFAULT true NOT NULL,
    CONSTRAINT warehouses_kind_check CHECK ((kind = ANY (ARRAY['central'::text, 'project'::text])))
);

-- VIEW: work_item_progress
CREATE VIEW public.work_item_progress WITH (security_invoker='true') AS
 SELECT DISTINCT ON (work_item_id) work_item_id,
    zone_id,
    project_id,
    id AS update_id,
    date,
    qty_done,
    pct,
    created_by,
    created_at
   FROM public.progress_updates pu
  ORDER BY work_item_id, date DESC, created_at DESC;

-- TABLE: work_items
CREATE TABLE public.work_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    zone_id uuid NOT NULL,
    code text NOT NULL,
    name text NOT NULL,
    unit text DEFAULT 'm²'::text NOT NULL,
    design_qty numeric(18,2) DEFAULT 0 NOT NULL,
    sort integer DEFAULT 0 NOT NULL,
    active boolean DEFAULT true NOT NULL
);

-- TABLE: zones
CREATE TABLE public.zones (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    code text NOT NULL,
    name text NOT NULL,
    sort integer DEFAULT 0 NOT NULL,
    active boolean DEFAULT true NOT NULL,
    parent_id uuid
);

-- DEFAULT: asset_value_history id
ALTER TABLE ONLY public.asset_value_history ALTER COLUMN id SET DEFAULT nextval('public.asset_value_history_id_seq'::regclass);

-- CONSTRAINT: asset_value_history asset_value_history_pkey
ALTER TABLE ONLY public.asset_value_history
    ADD CONSTRAINT asset_value_history_pkey PRIMARY KEY (id);

-- CONSTRAINT: asset_voucher_lines asset_voucher_lines_pkey
ALTER TABLE ONLY public.asset_voucher_lines
    ADD CONSTRAINT asset_voucher_lines_pkey PRIMARY KEY (id);

-- CONSTRAINT: asset_vouchers asset_vouchers_no_key
ALTER TABLE ONLY public.asset_vouchers
    ADD CONSTRAINT asset_vouchers_no_key UNIQUE (no);

-- CONSTRAINT: asset_vouchers asset_vouchers_pkey
ALTER TABLE ONLY public.asset_vouchers
    ADD CONSTRAINT asset_vouchers_pkey PRIMARY KEY (id);

-- CONSTRAINT: assets assets_code_key
ALTER TABLE ONLY public.assets
    ADD CONSTRAINT assets_code_key UNIQUE (code);

-- CONSTRAINT: assets assets_pkey
ALTER TABLE ONLY public.assets
    ADD CONSTRAINT assets_pkey PRIMARY KEY (id);

-- CONSTRAINT: cancel_reasons cancel_reasons_code_key
ALTER TABLE ONLY public.cancel_reasons
    ADD CONSTRAINT cancel_reasons_code_key UNIQUE (code);

-- CONSTRAINT: cancel_reasons cancel_reasons_pkey
ALTER TABLE ONLY public.cancel_reasons
    ADD CONSTRAINT cancel_reasons_pkey PRIMARY KEY (id);

-- CONSTRAINT: cash_vouchers cash_vouchers_no_key
ALTER TABLE ONLY public.cash_vouchers
    ADD CONSTRAINT cash_vouchers_no_key UNIQUE (no);

-- CONSTRAINT: cash_vouchers cash_vouchers_pkey
ALTER TABLE ONLY public.cash_vouchers
    ADD CONSTRAINT cash_vouchers_pkey PRIMARY KEY (id);

-- CONSTRAINT: counters counters_pkey
ALTER TABLE ONLY public.counters
    ADD CONSTRAINT counters_pkey PRIMARY KEY (key);

-- CONSTRAINT: crews crews_code_key
ALTER TABLE ONLY public.crews
    ADD CONSTRAINT crews_code_key UNIQUE (code);

-- CONSTRAINT: crews crews_pkey
ALTER TABLE ONLY public.crews
    ADD CONSTRAINT crews_pkey PRIMARY KEY (id);

-- CONSTRAINT: expense_categories expense_categories_code_key
ALTER TABLE ONLY public.expense_categories
    ADD CONSTRAINT expense_categories_code_key UNIQUE (code);

-- CONSTRAINT: expense_categories expense_categories_pkey
ALTER TABLE ONLY public.expense_categories
    ADD CONSTRAINT expense_categories_pkey PRIMARY KEY (id);

-- CONSTRAINT: fiscal_years fiscal_years_pkey
ALTER TABLE ONLY public.fiscal_years
    ADD CONSTRAINT fiscal_years_pkey PRIMARY KEY (year);

-- CONSTRAINT: items items_code_key
ALTER TABLE ONLY public.items
    ADD CONSTRAINT items_code_key UNIQUE (code);

-- CONSTRAINT: items items_pkey
ALTER TABLE ONLY public.items
    ADD CONSTRAINT items_pkey PRIMARY KEY (id);

-- CONSTRAINT: numbering_settings numbering_settings_pkey
ALTER TABLE ONLY public.numbering_settings
    ADD CONSTRAINT numbering_settings_pkey PRIMARY KEY (id);

-- CONSTRAINT: period_locks period_locks_pkey
ALTER TABLE ONLY public.period_locks
    ADD CONSTRAINT period_locks_pkey PRIMARY KEY (project_id, month);

-- CONSTRAINT: po_lines po_lines_pkey
ALTER TABLE ONLY public.po_lines
    ADD CONSTRAINT po_lines_pkey PRIMARY KEY (id);

-- CONSTRAINT: pos pos_no_key
ALTER TABLE ONLY public.pos
    ADD CONSTRAINT pos_no_key UNIQUE (no);

-- CONSTRAINT: pos pos_pkey
ALTER TABLE ONLY public.pos
    ADD CONSTRAINT pos_pkey PRIMARY KEY (id);

-- CONSTRAINT: progress_updates progress_updates_pkey
ALTER TABLE ONLY public.progress_updates
    ADD CONSTRAINT progress_updates_pkey PRIMARY KEY (id);

-- CONSTRAINT: stock_lines stock_lines_pkey
ALTER TABLE ONLY public.stock_lines
    ADD CONSTRAINT stock_lines_pkey PRIMARY KEY (id);

-- CONSTRAINT: stock_vouchers stock_vouchers_pkey
ALTER TABLE ONLY public.stock_vouchers
    ADD CONSTRAINT stock_vouchers_pkey PRIMARY KEY (id);

-- CONSTRAINT: stock_vouchers stock_vouchers_project_no_key
ALTER TABLE ONLY public.stock_vouchers
    ADD CONSTRAINT stock_vouchers_project_no_key UNIQUE (project_id, no);

-- CONSTRAINT: warehouses warehouses_code_key
ALTER TABLE ONLY public.warehouses
    ADD CONSTRAINT warehouses_code_key UNIQUE (code);

-- CONSTRAINT: warehouses warehouses_pkey
ALTER TABLE ONLY public.warehouses
    ADD CONSTRAINT warehouses_pkey PRIMARY KEY (id);

-- CONSTRAINT: work_items work_items_pkey
ALTER TABLE ONLY public.work_items
    ADD CONSTRAINT work_items_pkey PRIMARY KEY (id);

-- CONSTRAINT: work_items work_items_zone_id_code_key
ALTER TABLE ONLY public.work_items
    ADD CONSTRAINT work_items_zone_id_code_key UNIQUE (zone_id, code);

-- CONSTRAINT: zones zones_pkey
ALTER TABLE ONLY public.zones
    ADD CONSTRAINT zones_pkey PRIMARY KEY (id);

-- INDEX: progress_updates_project
CREATE INDEX progress_updates_project ON public.progress_updates USING btree (project_id, date DESC);

-- INDEX: progress_updates_wi
CREATE INDEX progress_updates_wi ON public.progress_updates USING btree (work_item_id, date DESC, created_at DESC);

-- INDEX: zones_code_uniq
CREATE UNIQUE INDEX zones_code_uniq ON public.zones USING btree (project_id, COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), code);

-- INDEX: zones_parent
CREATE INDEX zones_parent ON public.zones USING btree (parent_id);

-- RULE: po_line_progress _RETURN
CREATE OR REPLACE VIEW public.po_line_progress WITH (security_invoker='true') AS
 SELECT pl.id,
    pl.po_id,
    pl.zone_id,
    pl.work_item_id,
    pl.item_id,
    pl.qty,
    pl.need_date,
    pl.note,
    pl.sort,
    po.project_id,
    po.no AS po_no,
    po.po_type,
    po.status AS po_status,
    po.date AS po_date,
    COALESCE(sum(m.qty) FILTER (WHERE (m.type = 'NK'::text)), (0)::numeric) AS received,
    COALESCE(sum(m.qty) FILTER (WHERE (m.type = 'TT'::text)), (0)::numeric) AS returned,
    (COALESCE(sum(m.qty) FILTER (WHERE (m.type = 'NK'::text)), (0)::numeric) - COALESCE(sum(m.qty) FILTER (WHERE (m.type = 'TT'::text)), (0)::numeric)) AS supplied
   FROM ((public.po_lines pl
     JOIN public.pos po ON ((po.id = pl.po_id)))
     LEFT JOIN public.stock_moves m ON ((m.po_line_id = pl.id)))
  GROUP BY pl.id, po.id;

-- TRIGGER: numbering_settings t_check
CREATE TRIGGER t_check BEFORE UPDATE ON public.numbering_settings FOR EACH ROW EXECUTE FUNCTION public.numbering_check();

-- TRIGGER: progress_updates t_check
CREATE TRIGGER t_check BEFORE INSERT OR UPDATE ON public.progress_updates FOR EACH ROW EXECUTE FUNCTION public.progress_check();

-- TRIGGER: asset_voucher_lines t_guard
CREATE TRIGGER t_guard BEFORE INSERT OR DELETE OR UPDATE ON public.asset_voucher_lines FOR EACH ROW EXECUTE FUNCTION public.guard_lines('asset_vouchers');

-- TRIGGER: asset_vouchers t_guard
CREATE TRIGGER t_guard BEFORE INSERT OR DELETE OR UPDATE ON public.asset_vouchers FOR EACH ROW EXECUTE FUNCTION public.guard_voucher();

-- TRIGGER: assets t_guard
CREATE TRIGGER t_guard BEFORE INSERT OR UPDATE ON public.assets FOR EACH ROW EXECUTE FUNCTION public.guard_asset();

-- TRIGGER: cash_vouchers t_guard
CREATE TRIGGER t_guard BEFORE INSERT OR DELETE OR UPDATE ON public.cash_vouchers FOR EACH ROW EXECUTE FUNCTION public.guard_voucher();

-- TRIGGER: po_lines t_guard
CREATE TRIGGER t_guard BEFORE INSERT OR DELETE OR UPDATE ON public.po_lines FOR EACH ROW EXECUTE FUNCTION public.guard_po_lines();

-- TRIGGER: pos t_guard
CREATE TRIGGER t_guard BEFORE INSERT OR DELETE OR UPDATE ON public.pos FOR EACH ROW EXECUTE FUNCTION public.guard_po();

-- TRIGGER: stock_lines t_guard
CREATE TRIGGER t_guard BEFORE INSERT OR DELETE OR UPDATE ON public.stock_lines FOR EACH ROW EXECUTE FUNCTION public.guard_lines('stock_vouchers');

-- TRIGGER: stock_vouchers t_guard
CREATE TRIGGER t_guard BEFORE INSERT OR DELETE OR UPDATE ON public.stock_vouchers FOR EACH ROW EXECUTE FUNCTION public.guard_voucher();

-- TRIGGER: asset_voucher_lines t_log
CREATE TRIGGER t_log AFTER INSERT OR DELETE OR UPDATE ON public.asset_voucher_lines FOR EACH ROW EXECUTE FUNCTION public.log_change();

-- TRIGGER: asset_vouchers t_log
CREATE TRIGGER t_log AFTER INSERT OR DELETE OR UPDATE ON public.asset_vouchers FOR EACH ROW EXECUTE FUNCTION public.log_change();

-- TRIGGER: assets t_log
CREATE TRIGGER t_log AFTER INSERT OR DELETE OR UPDATE ON public.assets FOR EACH ROW EXECUTE FUNCTION public.log_change();

-- TRIGGER: cancel_reasons t_log
CREATE TRIGGER t_log AFTER INSERT OR DELETE OR UPDATE ON public.cancel_reasons FOR EACH ROW EXECUTE FUNCTION public.log_change();

-- TRIGGER: cash_vouchers t_log
CREATE TRIGGER t_log AFTER INSERT OR DELETE OR UPDATE ON public.cash_vouchers FOR EACH ROW EXECUTE FUNCTION public.log_change();

-- TRIGGER: crews t_log
CREATE TRIGGER t_log AFTER INSERT OR DELETE OR UPDATE ON public.crews FOR EACH ROW EXECUTE FUNCTION public.log_change();

-- TRIGGER: expense_categories t_log
CREATE TRIGGER t_log AFTER INSERT OR DELETE OR UPDATE ON public.expense_categories FOR EACH ROW EXECUTE FUNCTION public.log_change();

-- TRIGGER: fiscal_years t_log
CREATE TRIGGER t_log AFTER INSERT OR DELETE OR UPDATE ON public.fiscal_years FOR EACH ROW EXECUTE FUNCTION public.log_change();

-- TRIGGER: items t_log
CREATE TRIGGER t_log AFTER INSERT OR DELETE OR UPDATE ON public.items FOR EACH ROW EXECUTE FUNCTION public.log_change();

-- TRIGGER: numbering_settings t_log
CREATE TRIGGER t_log AFTER INSERT OR DELETE OR UPDATE ON public.numbering_settings FOR EACH ROW EXECUTE FUNCTION public.log_change();

-- TRIGGER: period_locks t_log
CREATE TRIGGER t_log AFTER INSERT OR DELETE OR UPDATE ON public.period_locks FOR EACH ROW EXECUTE FUNCTION public.log_change();

-- TRIGGER: po_lines t_log
CREATE TRIGGER t_log AFTER INSERT OR DELETE OR UPDATE ON public.po_lines FOR EACH ROW EXECUTE FUNCTION public.log_change();

-- TRIGGER: pos t_log
CREATE TRIGGER t_log AFTER INSERT OR DELETE OR UPDATE ON public.pos FOR EACH ROW EXECUTE FUNCTION public.log_change();

-- TRIGGER: progress_updates t_log
CREATE TRIGGER t_log AFTER INSERT OR DELETE OR UPDATE ON public.progress_updates FOR EACH ROW EXECUTE FUNCTION public.log_change();

-- TRIGGER: stock_lines t_log
CREATE TRIGGER t_log AFTER INSERT OR DELETE OR UPDATE ON public.stock_lines FOR EACH ROW EXECUTE FUNCTION public.log_change();

-- TRIGGER: stock_vouchers t_log
CREATE TRIGGER t_log AFTER INSERT OR DELETE OR UPDATE ON public.stock_vouchers FOR EACH ROW EXECUTE FUNCTION public.log_change();

-- TRIGGER: warehouses t_log
CREATE TRIGGER t_log AFTER INSERT OR DELETE OR UPDATE ON public.warehouses FOR EACH ROW EXECUTE FUNCTION public.log_change();

-- TRIGGER: work_items t_log
CREATE TRIGGER t_log AFTER INSERT OR DELETE OR UPDATE ON public.work_items FOR EACH ROW EXECUTE FUNCTION public.log_change();

-- TRIGGER: zones t_log
CREATE TRIGGER t_log AFTER INSERT OR DELETE OR UPDATE ON public.zones FOR EACH ROW EXECUTE FUNCTION public.log_change();

-- TRIGGER: stock_lines t_po_refresh
CREATE TRIGGER t_po_refresh AFTER DELETE ON public.stock_lines FOR EACH ROW EXECUTE FUNCTION public.stock_lines_po_refresh();

-- TRIGGER: projects t_project_wh
CREATE TRIGGER t_project_wh AFTER INSERT ON public.projects FOR EACH ROW EXECUTE FUNCTION public.project_after_insert();

-- TRIGGER: asset_vouchers t_stamp
CREATE TRIGGER t_stamp BEFORE INSERT OR UPDATE ON public.asset_vouchers FOR EACH ROW EXECUTE FUNCTION public.stamp();

-- TRIGGER: assets t_stamp
CREATE TRIGGER t_stamp BEFORE INSERT OR UPDATE ON public.assets FOR EACH ROW EXECUTE FUNCTION public.stamp();

-- TRIGGER: cash_vouchers t_stamp
CREATE TRIGGER t_stamp BEFORE INSERT OR UPDATE ON public.cash_vouchers FOR EACH ROW EXECUTE FUNCTION public.stamp();

-- TRIGGER: items t_stamp
CREATE TRIGGER t_stamp BEFORE INSERT OR UPDATE ON public.items FOR EACH ROW EXECUTE FUNCTION public.stamp();

-- TRIGGER: pos t_stamp
CREATE TRIGGER t_stamp BEFORE INSERT OR UPDATE ON public.pos FOR EACH ROW EXECUTE FUNCTION public.stamp();

-- TRIGGER: progress_updates t_stamp
CREATE TRIGGER t_stamp BEFORE INSERT OR UPDATE ON public.progress_updates FOR EACH ROW EXECUTE FUNCTION public.stamp();

-- TRIGGER: stock_vouchers t_stamp
CREATE TRIGGER t_stamp BEFORE INSERT OR UPDATE ON public.stock_vouchers FOR EACH ROW EXECUTE FUNCTION public.stamp();

-- TRIGGER: zones t_tree
CREATE TRIGGER t_tree BEFORE INSERT OR UPDATE OF parent_id, project_id ON public.zones FOR EACH ROW EXECUTE FUNCTION public.zone_tree_check();

-- FK CONSTRAINT: asset_value_history asset_value_history_asset_id_fkey
ALTER TABLE ONLY public.asset_value_history
    ADD CONSTRAINT asset_value_history_asset_id_fkey FOREIGN KEY (asset_id) REFERENCES public.assets(id) ON DELETE CASCADE;

-- FK CONSTRAINT: asset_voucher_lines asset_voucher_lines_asset_id_fkey
ALTER TABLE ONLY public.asset_voucher_lines
    ADD CONSTRAINT asset_voucher_lines_asset_id_fkey FOREIGN KEY (asset_id) REFERENCES public.assets(id);

-- FK CONSTRAINT: asset_voucher_lines asset_voucher_lines_new_item_id_fkey
ALTER TABLE ONLY public.asset_voucher_lines
    ADD CONSTRAINT asset_voucher_lines_new_item_id_fkey FOREIGN KEY (new_item_id) REFERENCES public.items(id);

-- FK CONSTRAINT: asset_voucher_lines asset_voucher_lines_split_asset_id_fkey
ALTER TABLE ONLY public.asset_voucher_lines
    ADD CONSTRAINT asset_voucher_lines_split_asset_id_fkey FOREIGN KEY (split_asset_id) REFERENCES public.assets(id);

-- FK CONSTRAINT: asset_voucher_lines asset_voucher_lines_voucher_id_fkey
ALTER TABLE ONLY public.asset_voucher_lines
    ADD CONSTRAINT asset_voucher_lines_voucher_id_fkey FOREIGN KEY (voucher_id) REFERENCES public.asset_vouchers(id) ON DELETE CASCADE;

-- FK CONSTRAINT: asset_vouchers asset_vouchers_project_id_fkey
ALTER TABLE ONLY public.asset_vouchers
    ADD CONSTRAINT asset_vouchers_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id);

-- FK CONSTRAINT: asset_vouchers asset_vouchers_to_project_id_fkey
ALTER TABLE ONLY public.asset_vouchers
    ADD CONSTRAINT asset_vouchers_to_project_id_fkey FOREIGN KEY (to_project_id) REFERENCES public.projects(id);

-- FK CONSTRAINT: assets assets_item_id_fkey
ALTER TABLE ONLY public.assets
    ADD CONSTRAINT assets_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.items(id);

-- FK CONSTRAINT: assets assets_parent_id_fkey
ALTER TABLE ONLY public.assets
    ADD CONSTRAINT assets_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.assets(id);

-- FK CONSTRAINT: assets assets_project_id_fkey
ALTER TABLE ONLY public.assets
    ADD CONSTRAINT assets_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id);

-- FK CONSTRAINT: assets assets_transit_to_project_id_fkey
ALTER TABLE ONLY public.assets
    ADD CONSTRAINT assets_transit_to_project_id_fkey FOREIGN KEY (transit_to_project_id) REFERENCES public.projects(id);

-- FK CONSTRAINT: assets assets_unit_id_fkey
ALTER TABLE ONLY public.assets
    ADD CONSTRAINT assets_unit_id_fkey FOREIGN KEY (unit_id) REFERENCES public.units(id);

-- FK CONSTRAINT: cash_vouchers cash_vouchers_expense_category_id_fkey
ALTER TABLE ONLY public.cash_vouchers
    ADD CONSTRAINT cash_vouchers_expense_category_id_fkey FOREIGN KEY (expense_category_id) REFERENCES public.expense_categories(id);

-- FK CONSTRAINT: cash_vouchers cash_vouchers_project_id_fkey
ALTER TABLE ONLY public.cash_vouchers
    ADD CONSTRAINT cash_vouchers_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id);

-- FK CONSTRAINT: cash_vouchers cash_vouchers_work_item_id_fkey
ALTER TABLE ONLY public.cash_vouchers
    ADD CONSTRAINT cash_vouchers_work_item_id_fkey FOREIGN KEY (work_item_id) REFERENCES public.work_items(id);

-- FK CONSTRAINT: cash_vouchers cash_vouchers_zone_id_fkey
ALTER TABLE ONLY public.cash_vouchers
    ADD CONSTRAINT cash_vouchers_zone_id_fkey FOREIGN KEY (zone_id) REFERENCES public.zones(id);

-- FK CONSTRAINT: expense_categories expense_categories_parent_id_fkey
ALTER TABLE ONLY public.expense_categories
    ADD CONSTRAINT expense_categories_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.expense_categories(id);

-- FK CONSTRAINT: items items_unit_id_fkey
ALTER TABLE ONLY public.items
    ADD CONSTRAINT items_unit_id_fkey FOREIGN KEY (unit_id) REFERENCES public.units(id);

-- FK CONSTRAINT: period_locks period_locks_project_id_fkey
ALTER TABLE ONLY public.period_locks
    ADD CONSTRAINT period_locks_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;

-- FK CONSTRAINT: po_lines po_lines_item_id_fkey
ALTER TABLE ONLY public.po_lines
    ADD CONSTRAINT po_lines_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.items(id);

-- FK CONSTRAINT: po_lines po_lines_po_id_fkey
ALTER TABLE ONLY public.po_lines
    ADD CONSTRAINT po_lines_po_id_fkey FOREIGN KEY (po_id) REFERENCES public.pos(id) ON DELETE CASCADE;

-- FK CONSTRAINT: po_lines po_lines_work_item_id_fkey
ALTER TABLE ONLY public.po_lines
    ADD CONSTRAINT po_lines_work_item_id_fkey FOREIGN KEY (work_item_id) REFERENCES public.work_items(id);

-- FK CONSTRAINT: po_lines po_lines_zone_id_fkey
ALTER TABLE ONLY public.po_lines
    ADD CONSTRAINT po_lines_zone_id_fkey FOREIGN KEY (zone_id) REFERENCES public.zones(id);

-- FK CONSTRAINT: pos pos_project_id_fkey
ALTER TABLE ONLY public.pos
    ADD CONSTRAINT pos_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id);

-- FK CONSTRAINT: pos pos_source_wh_id_fkey
ALTER TABLE ONLY public.pos
    ADD CONSTRAINT pos_source_wh_id_fkey FOREIGN KEY (source_wh_id) REFERENCES public.warehouses(id);

-- FK CONSTRAINT: progress_updates progress_updates_project_id_fkey
ALTER TABLE ONLY public.progress_updates
    ADD CONSTRAINT progress_updates_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id);

-- FK CONSTRAINT: progress_updates progress_updates_work_item_id_fkey
ALTER TABLE ONLY public.progress_updates
    ADD CONSTRAINT progress_updates_work_item_id_fkey FOREIGN KEY (work_item_id) REFERENCES public.work_items(id);

-- FK CONSTRAINT: progress_updates progress_updates_zone_id_fkey
ALTER TABLE ONLY public.progress_updates
    ADD CONSTRAINT progress_updates_zone_id_fkey FOREIGN KEY (zone_id) REFERENCES public.zones(id);

-- FK CONSTRAINT: stock_lines stock_lines_item_id_fkey
ALTER TABLE ONLY public.stock_lines
    ADD CONSTRAINT stock_lines_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.items(id);

-- FK CONSTRAINT: stock_lines stock_lines_po_line_id_fkey
ALTER TABLE ONLY public.stock_lines
    ADD CONSTRAINT stock_lines_po_line_id_fkey FOREIGN KEY (po_line_id) REFERENCES public.po_lines(id) ON DELETE RESTRICT;

-- FK CONSTRAINT: stock_lines stock_lines_voucher_id_fkey
ALTER TABLE ONLY public.stock_lines
    ADD CONSTRAINT stock_lines_voucher_id_fkey FOREIGN KEY (voucher_id) REFERENCES public.stock_vouchers(id) ON DELETE CASCADE;

-- FK CONSTRAINT: stock_lines stock_lines_work_item_id_fkey
ALTER TABLE ONLY public.stock_lines
    ADD CONSTRAINT stock_lines_work_item_id_fkey FOREIGN KEY (work_item_id) REFERENCES public.work_items(id);

-- FK CONSTRAINT: stock_lines stock_lines_zone_id_fkey
ALTER TABLE ONLY public.stock_lines
    ADD CONSTRAINT stock_lines_zone_id_fkey FOREIGN KEY (zone_id) REFERENCES public.zones(id);

-- FK CONSTRAINT: stock_vouchers stock_vouchers_cancel_reason_id_fkey
ALTER TABLE ONLY public.stock_vouchers
    ADD CONSTRAINT stock_vouchers_cancel_reason_id_fkey FOREIGN KEY (cancel_reason_id) REFERENCES public.cancel_reasons(id);

-- FK CONSTRAINT: stock_vouchers stock_vouchers_crew_id_fkey
ALTER TABLE ONLY public.stock_vouchers
    ADD CONSTRAINT stock_vouchers_crew_id_fkey FOREIGN KEY (crew_id) REFERENCES public.crews(id);

-- FK CONSTRAINT: stock_vouchers stock_vouchers_po_id_fkey
ALTER TABLE ONLY public.stock_vouchers
    ADD CONSTRAINT stock_vouchers_po_id_fkey FOREIGN KEY (po_id) REFERENCES public.pos(id);

-- FK CONSTRAINT: stock_vouchers stock_vouchers_project_id_fkey
ALTER TABLE ONLY public.stock_vouchers
    ADD CONSTRAINT stock_vouchers_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id);

-- FK CONSTRAINT: stock_vouchers stock_vouchers_warehouse_id_fkey
ALTER TABLE ONLY public.stock_vouchers
    ADD CONSTRAINT stock_vouchers_warehouse_id_fkey FOREIGN KEY (warehouse_id) REFERENCES public.warehouses(id);

-- FK CONSTRAINT: warehouses warehouses_project_id_fkey
ALTER TABLE ONLY public.warehouses
    ADD CONSTRAINT warehouses_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;

-- FK CONSTRAINT: work_items work_items_zone_id_fkey
ALTER TABLE ONLY public.work_items
    ADD CONSTRAINT work_items_zone_id_fkey FOREIGN KEY (zone_id) REFERENCES public.zones(id) ON DELETE RESTRICT;

-- FK CONSTRAINT: zones zones_parent_id_fkey
ALTER TABLE ONLY public.zones
    ADD CONSTRAINT zones_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.zones(id) ON DELETE RESTRICT;

-- FK CONSTRAINT: zones zones_project_id_fkey
ALTER TABLE ONLY public.zones
    ADD CONSTRAINT zones_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;

-- ROW SECURITY: asset_value_history
ALTER TABLE public.asset_value_history ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: asset_voucher_lines
ALTER TABLE public.asset_voucher_lines ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: asset_vouchers
ALTER TABLE public.asset_vouchers ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: assets
ALTER TABLE public.assets ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: cancel_reasons
ALTER TABLE public.cancel_reasons ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: cash_vouchers
ALTER TABLE public.cash_vouchers ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: counters
ALTER TABLE public.counters ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: crews
ALTER TABLE public.crews ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: expense_categories
ALTER TABLE public.expense_categories ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: fiscal_years
ALTER TABLE public.fiscal_years ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: items
ALTER TABLE public.items ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: numbering_settings
ALTER TABLE public.numbering_settings ENABLE ROW LEVEL SECURITY;

-- POLICY: asset_voucher_lines p_all
CREATE POLICY p_all ON public.asset_voucher_lines TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.asset_vouchers v
  WHERE ((v.id = asset_voucher_lines.voucher_id) AND public.has_perm(v.project_id, 'asset'::text, 'edit'::text))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.asset_vouchers v
  WHERE ((v.id = asset_voucher_lines.voucher_id) AND public.has_perm(v.project_id, 'asset'::text, 'edit'::text)))));

-- POLICY: po_lines p_all
CREATE POLICY p_all ON public.po_lines TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.pos p
  WHERE ((p.id = po_lines.po_id) AND public.has_perm(p.project_id, 'po'::text, 'edit'::text))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.pos p
  WHERE ((p.id = po_lines.po_id) AND public.has_perm(p.project_id, 'po'::text, 'edit'::text)))));

-- POLICY: stock_lines p_all
CREATE POLICY p_all ON public.stock_lines TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.stock_vouchers v
  WHERE ((v.id = stock_lines.voucher_id) AND public.can_voucher(v.project_id, 'stock'::text, v.type))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.stock_vouchers v
  WHERE ((v.id = stock_lines.voucher_id) AND public.can_voucher(v.project_id, 'stock'::text, v.type)))));

-- POLICY: warehouses p_all
CREATE POLICY p_all ON public.warehouses TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- POLICY: asset_vouchers p_del
CREATE POLICY p_del ON public.asset_vouchers FOR DELETE TO authenticated USING ((public.has_perm(project_id, 'asset'::text, 'delete'::text) OR ((created_by = auth.uid()) AND (status = 'draft'::text))));

-- POLICY: cancel_reasons p_del
CREATE POLICY p_del ON public.cancel_reasons FOR DELETE TO authenticated USING (public.perm_any('catalog'::text, 'delete'::text));

-- POLICY: cash_vouchers p_del
CREATE POLICY p_del ON public.cash_vouchers FOR DELETE TO authenticated USING ((public.has_perm(project_id, 'cash'::text, 'delete'::text) OR ((created_by = auth.uid()) AND (status = 'draft'::text)) OR ((type = 'DK'::text) AND public.can_opening(project_id))));

-- POLICY: crews p_del
CREATE POLICY p_del ON public.crews FOR DELETE TO authenticated USING (public.perm_any('catalog'::text, 'delete'::text));

-- POLICY: expense_categories p_del
CREATE POLICY p_del ON public.expense_categories FOR DELETE TO authenticated USING (public.perm_any('catalog'::text, 'delete'::text));

-- POLICY: items p_del
CREATE POLICY p_del ON public.items FOR DELETE TO authenticated USING ((public.perm_any('catalog'::text, 'delete'::text) OR (created_by = auth.uid())));

-- POLICY: pos p_del
CREATE POLICY p_del ON public.pos FOR DELETE TO authenticated USING (public.has_perm(project_id, 'po'::text, 'delete'::text));

-- POLICY: progress_updates p_del
CREATE POLICY p_del ON public.progress_updates FOR DELETE TO authenticated USING (public.has_perm(project_id, 'progress'::text, 'delete'::text));

-- POLICY: stock_vouchers p_del
CREATE POLICY p_del ON public.stock_vouchers FOR DELETE TO authenticated USING ((public.has_perm(project_id, 'stock'::text, 'delete'::text) OR ((created_by = auth.uid()) AND (status = 'draft'::text)) OR ((type = 'DK'::text) AND public.can_opening(project_id))));

-- POLICY: work_items p_del
CREATE POLICY p_del ON public.work_items FOR DELETE TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.zones z
  WHERE ((z.id = work_items.zone_id) AND public.has_perm(z.project_id, 'zone'::text, 'delete'::text)))));

-- POLICY: zones p_del
CREATE POLICY p_del ON public.zones FOR DELETE TO authenticated USING (public.has_perm(project_id, 'zone'::text, 'delete'::text));

-- POLICY: asset_vouchers p_ins
CREATE POLICY p_ins ON public.asset_vouchers FOR INSERT TO authenticated WITH CHECK (public.has_perm(project_id, 'asset'::text, 'edit'::text));

-- POLICY: cancel_reasons p_ins
CREATE POLICY p_ins ON public.cancel_reasons FOR INSERT TO authenticated WITH CHECK (public.perm_any('catalog'::text, 'edit'::text));

-- POLICY: cash_vouchers p_ins
CREATE POLICY p_ins ON public.cash_vouchers FOR INSERT TO authenticated WITH CHECK (public.can_voucher(project_id, 'cash'::text, type));

-- POLICY: crews p_ins
CREATE POLICY p_ins ON public.crews FOR INSERT TO authenticated WITH CHECK (public.perm_any('catalog'::text, 'edit'::text));

-- POLICY: expense_categories p_ins
CREATE POLICY p_ins ON public.expense_categories FOR INSERT TO authenticated WITH CHECK (public.perm_any('catalog'::text, 'edit'::text));

-- POLICY: items p_ins
CREATE POLICY p_ins ON public.items FOR INSERT TO authenticated WITH CHECK (public.perm_any('catalog'::text, 'edit'::text));

-- POLICY: pos p_ins
CREATE POLICY p_ins ON public.pos FOR INSERT TO authenticated WITH CHECK (public.has_perm(project_id, 'po'::text, 'edit'::text));

-- POLICY: progress_updates p_ins
CREATE POLICY p_ins ON public.progress_updates FOR INSERT TO authenticated WITH CHECK (public.has_perm(project_id, 'progress'::text, 'edit'::text));

-- POLICY: stock_vouchers p_ins
CREATE POLICY p_ins ON public.stock_vouchers FOR INSERT TO authenticated WITH CHECK (public.can_voucher(project_id, 'stock'::text, type));

-- POLICY: work_items p_ins
CREATE POLICY p_ins ON public.work_items FOR INSERT TO authenticated WITH CHECK ((EXISTS ( SELECT 1
   FROM public.zones z
  WHERE ((z.id = work_items.zone_id) AND public.has_perm(z.project_id, 'zone'::text, 'edit'::text)))));

-- POLICY: zones p_ins
CREATE POLICY p_ins ON public.zones FOR INSERT TO authenticated WITH CHECK (public.has_perm(project_id, 'zone'::text, 'edit'::text));

-- POLICY: asset_value_history p_sel
CREATE POLICY p_sel ON public.asset_value_history FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.assets a
  WHERE (a.id = asset_value_history.asset_id))));

-- POLICY: asset_voucher_lines p_sel
CREATE POLICY p_sel ON public.asset_voucher_lines FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.asset_vouchers v
  WHERE ((v.id = asset_voucher_lines.voucher_id) AND (public.in_project(v.project_id) OR public.in_project(v.to_project_id))))));

-- POLICY: asset_vouchers p_sel
CREATE POLICY p_sel ON public.asset_vouchers FOR SELECT TO authenticated USING ((public.in_project(project_id) OR public.in_project(to_project_id)));

-- POLICY: assets p_sel
CREATE POLICY p_sel ON public.assets FOR SELECT TO authenticated USING ((public.in_project(project_id) OR public.in_project(transit_to_project_id) OR ((project_id IS NULL) AND (transit_to_project_id IS NULL) AND public.perm_any('asset'::text, 'view'::text))));

-- POLICY: cancel_reasons p_sel
CREATE POLICY p_sel ON public.cancel_reasons FOR SELECT TO authenticated USING (true);

-- POLICY: cash_vouchers p_sel
CREATE POLICY p_sel ON public.cash_vouchers FOR SELECT TO authenticated USING ((public.has_perm(project_id, 'cash'::text, 'view'::text) OR ((type = 'DK'::text) AND public.can_opening(project_id))));

-- POLICY: crews p_sel
CREATE POLICY p_sel ON public.crews FOR SELECT TO authenticated USING (true);

-- POLICY: expense_categories p_sel
CREATE POLICY p_sel ON public.expense_categories FOR SELECT TO authenticated USING (true);

-- POLICY: fiscal_years p_sel
CREATE POLICY p_sel ON public.fiscal_years FOR SELECT TO authenticated USING (true);

-- POLICY: items p_sel
CREATE POLICY p_sel ON public.items FOR SELECT TO authenticated USING (true);

-- POLICY: numbering_settings p_sel
CREATE POLICY p_sel ON public.numbering_settings FOR SELECT TO authenticated USING (true);

-- POLICY: period_locks p_sel
CREATE POLICY p_sel ON public.period_locks FOR SELECT TO authenticated USING (public.in_project(project_id));

-- POLICY: po_lines p_sel
CREATE POLICY p_sel ON public.po_lines FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.pos p
  WHERE ((p.id = po_lines.po_id) AND public.in_project(p.project_id)))));

-- POLICY: pos p_sel
CREATE POLICY p_sel ON public.pos FOR SELECT TO authenticated USING (public.in_project(project_id));

-- POLICY: progress_updates p_sel
CREATE POLICY p_sel ON public.progress_updates FOR SELECT TO authenticated USING (public.in_project(project_id));

-- POLICY: stock_lines p_sel
CREATE POLICY p_sel ON public.stock_lines FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.stock_vouchers v
  WHERE ((v.id = stock_lines.voucher_id) AND public.in_project(v.project_id)))));

-- POLICY: stock_vouchers p_sel
CREATE POLICY p_sel ON public.stock_vouchers FOR SELECT TO authenticated USING (public.in_project(project_id));

-- POLICY: warehouses p_sel
CREATE POLICY p_sel ON public.warehouses FOR SELECT TO authenticated USING (true);

-- POLICY: work_items p_sel
CREATE POLICY p_sel ON public.work_items FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.zones z
  WHERE ((z.id = work_items.zone_id) AND public.in_project(z.project_id)))));

-- POLICY: zones p_sel
CREATE POLICY p_sel ON public.zones FOR SELECT TO authenticated USING (public.in_project(project_id));

-- POLICY: asset_vouchers p_upd
CREATE POLICY p_upd ON public.asset_vouchers FOR UPDATE TO authenticated USING (public.has_perm(project_id, 'asset'::text, 'edit'::text)) WITH CHECK (public.has_perm(project_id, 'asset'::text, 'edit'::text));

-- POLICY: assets p_upd
CREATE POLICY p_upd ON public.assets FOR UPDATE TO authenticated USING (public.has_perm(project_id, 'asset'::text, 'edit'::text)) WITH CHECK (public.has_perm(project_id, 'asset'::text, 'edit'::text));

-- POLICY: cancel_reasons p_upd
CREATE POLICY p_upd ON public.cancel_reasons FOR UPDATE TO authenticated USING (public.perm_any('catalog'::text, 'edit'::text)) WITH CHECK (public.perm_any('catalog'::text, 'edit'::text));

-- POLICY: cash_vouchers p_upd
CREATE POLICY p_upd ON public.cash_vouchers FOR UPDATE TO authenticated USING (public.can_voucher(project_id, 'cash'::text, type)) WITH CHECK (public.can_voucher(project_id, 'cash'::text, type));

-- POLICY: crews p_upd
CREATE POLICY p_upd ON public.crews FOR UPDATE TO authenticated USING (public.perm_any('catalog'::text, 'edit'::text)) WITH CHECK (public.perm_any('catalog'::text, 'edit'::text));

-- POLICY: expense_categories p_upd
CREATE POLICY p_upd ON public.expense_categories FOR UPDATE TO authenticated USING (public.perm_any('catalog'::text, 'edit'::text)) WITH CHECK (public.perm_any('catalog'::text, 'edit'::text));

-- POLICY: items p_upd
CREATE POLICY p_upd ON public.items FOR UPDATE TO authenticated USING ((public.perm_any('catalog'::text, 'edit'::text) OR (created_by = auth.uid()))) WITH CHECK ((public.perm_any('catalog'::text, 'edit'::text) OR (created_by = auth.uid())));

-- POLICY: numbering_settings p_upd
CREATE POLICY p_upd ON public.numbering_settings FOR UPDATE TO authenticated USING (public.perm_any('system'::text, 'edit'::text)) WITH CHECK (public.perm_any('system'::text, 'edit'::text));

-- POLICY: pos p_upd
CREATE POLICY p_upd ON public.pos FOR UPDATE TO authenticated USING (public.has_perm(project_id, 'po'::text, 'edit'::text)) WITH CHECK (public.has_perm(project_id, 'po'::text, 'edit'::text));

-- POLICY: progress_updates p_upd
CREATE POLICY p_upd ON public.progress_updates FOR UPDATE TO authenticated USING (public.has_perm(project_id, 'progress'::text, 'delete'::text)) WITH CHECK (public.has_perm(project_id, 'progress'::text, 'delete'::text));

-- POLICY: stock_vouchers p_upd
CREATE POLICY p_upd ON public.stock_vouchers FOR UPDATE TO authenticated USING (public.can_voucher(project_id, 'stock'::text, type)) WITH CHECK (public.can_voucher(project_id, 'stock'::text, type));

-- POLICY: work_items p_upd
CREATE POLICY p_upd ON public.work_items FOR UPDATE TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.zones z
  WHERE ((z.id = work_items.zone_id) AND public.has_perm(z.project_id, 'zone'::text, 'edit'::text))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.zones z
  WHERE ((z.id = work_items.zone_id) AND public.has_perm(z.project_id, 'zone'::text, 'edit'::text)))));

-- POLICY: zones p_upd
CREATE POLICY p_upd ON public.zones FOR UPDATE TO authenticated USING (public.has_perm(project_id, 'zone'::text, 'edit'::text)) WITH CHECK (public.has_perm(project_id, 'zone'::text, 'edit'::text));

-- ROW SECURITY: period_locks
ALTER TABLE public.period_locks ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: po_lines
ALTER TABLE public.po_lines ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: pos
ALTER TABLE public.pos ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: progress_updates
ALTER TABLE public.progress_updates ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: stock_lines
ALTER TABLE public.stock_lines ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: stock_vouchers
ALTER TABLE public.stock_vouchers ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: warehouses
ALTER TABLE public.warehouses ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: work_items
ALTER TABLE public.work_items ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: zones
ALTER TABLE public.zones ENABLE ROW LEVEL SECURITY;

--
-- PostgreSQL database dump complete
--

-- =====================================================================
-- Nối phần BTC với khung ERP
-- =====================================================================
alter table public.projects add constraint projects_wh_fk foreign key (warehouse_id) references public.warehouses(id);

-- Nhật ký: bản BTC (ghi chuyển trạng thái phiếu) + ghi được bảng không có cột id (user_perms, user_projects)
create or replace function public.log_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare act text := lower(tg_op); o jsonb; n jsonb;
begin
  if tg_op <> 'INSERT' then o := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then n := to_jsonb(new); end if;
  if tg_op = 'UPDATE' and o ? 'status' and (o->>'status') is distinct from (n->>'status') then
    act := 'status:' || coalesce(o->>'status','') || '>' || coalesce(n->>'status','');
  end if;
  if tg_op = 'UPDATE' and o = n then return null; end if;
  insert into audit_log(table_name, record_id, action, old_data, new_data)
  values (tg_table_name, coalesce(n->>'id', o->>'id', n->>'project_id', n->>'user_id', o->>'user_id'), act, o, n);
  return null;
end $$;

-- Ảnh / file đính kèm (BTC 002): ai thuộc dự án thì dùng thư mục dự án; thư mục "catalog" ai đăng nhập cũng dùng.
-- Chính sách trên kho file nằm ở 003_storage.sql (chỉ chạy trên Supabase).
create or replace function public.can_use_folder(folder text) returns boolean
language sql stable security definer set search_path = public as $$
  select folder = 'catalog' or exists (select 1 from projects p where p.id::text = folder and public.in_project(p.id))
$$;

-- =====================================================================
-- Dữ liệu khởi tạo (giống BTC): đơn vị tính, lý do hủy, danh mục chi phí, mẫu đánh số phiếu, Tổng kho
-- =====================================================================
INSERT INTO public.units (id, code, name, active) VALUES ('dc1c3ec0-1bcc-45d4-a972-9fe9451eb3e4', 'm2', 'm²', true);
INSERT INTO public.units (id, code, name, active) VALUES ('ce45cdb6-6bd4-4c75-933c-81882046ea97', 'md', 'md', true);
INSERT INTO public.units (id, code, name, active) VALUES ('527f2738-a681-4568-aecc-7485c69c0d6f', 'tam', 'tấm', true);
INSERT INTO public.units (id, code, name, active) VALUES ('70152a99-0cf2-491e-ad5f-cd31ee9e066a', 'kg', 'kg', true);
INSERT INTO public.units (id, code, name, active) VALUES ('a28f7906-e4fb-43fc-b682-fbc6f64512b4', 'bao', 'bao', true);
INSERT INTO public.units (id, code, name, active) VALUES ('9fa210ac-516a-48c4-b644-c750b01159a4', 'cai', 'cái', true);
INSERT INTO public.units (id, code, name, active) VALUES ('7e0ab56e-a173-4cde-91fb-f2faa504f827', 'bo', 'bộ', true);
INSERT INTO public.units (id, code, name, active) VALUES ('13f68683-1ddc-4b26-b5b8-c1d629fe64a0', 'm3', 'm³', true);
INSERT INTO public.units (id, code, name, active) VALUES ('220b3b61-3724-45ca-a46b-2c5e6d3d75dc', 'lit', 'lít', true);
INSERT INTO public.units (id, code, name, active) VALUES ('ad900491-02d5-45d0-8455-070f30e7cdc1', 'hop', 'hộp', true);
INSERT INTO public.cancel_reasons (id, code, name, active) VALUES ('22fa836a-be17-41e6-a2ab-304a682e22eb', 'VO-VC', 'Vỡ khi vận chuyển', true);
INSERT INTO public.cancel_reasons (id, code, name, active) VALUES ('9e35ed29-272b-4952-9f81-42e410d8cd50', 'VO-CAT', 'Vỡ / hỏng khi cắt', true);
INSERT INTO public.cancel_reasons (id, code, name, active) VALUES ('383390b1-21df-44ec-badc-7a6e9c49cfb6', 'SAI-MAU', 'Sai màu vân, không dùng được', true);
INSERT INTO public.cancel_reasons (id, code, name, active) VALUES ('58360955-cbd4-474f-b0b6-d7424f12193e', 'THIEU-KK', 'Thiếu khi kiểm kê', true);
INSERT INTO public.cancel_reasons (id, code, name, active) VALUES ('de73d89a-649a-4091-b690-60665c7945fb', 'KHAC', 'Lý do khác', true);
INSERT INTO public.expense_categories (id, parent_id, code, name, active) VALUES ('e32c0498-1e03-4099-9218-e57a8ff4dbb2', NULL, 'CPC', 'Chi phí chung', true);
INSERT INTO public.expense_categories (id, parent_id, code, name, active) VALUES ('8be1990a-f0ea-4940-800f-d26a4ae2afbe', NULL, 'VC', 'Vận chuyển', true);
INSERT INTO public.expense_categories (id, parent_id, code, name, active) VALUES ('9955a213-5bed-445a-897b-821bc2b10e52', NULL, 'VTL', 'Vật tư mua lẻ', true);
INSERT INTO public.expense_categories (id, parent_id, code, name, active) VALUES ('a9991979-85e1-43d3-887d-e03d01a436a4', NULL, 'MM', 'Máy móc, sửa chữa', true);
INSERT INTO public.expense_categories (id, parent_id, code, name, active) VALUES ('0d69dfce-8de5-4f43-8213-0606a77ada8f', 'e32c0498-1e03-4099-9218-e57a8ff4dbb2', 'CPC-VPP', 'Văn phòng phẩm', true);
INSERT INTO public.expense_categories (id, parent_id, code, name, active) VALUES ('2fbabe56-a236-4052-bc11-b944d2b5b71c', 'e32c0498-1e03-4099-9218-e57a8ff4dbb2', 'CPC-DN', 'Điện, nước, internet', true);
INSERT INTO public.expense_categories (id, parent_id, code, name, active) VALUES ('e5a4da24-5a27-42d0-af8f-b530ed59211d', 'e32c0498-1e03-4099-9218-e57a8ff4dbb2', 'CPC-TK', 'Tiếp khách', true);
INSERT INTO public.expense_categories (id, parent_id, code, name, active) VALUES ('161f0f11-b6f4-40c8-9de6-ade5352f19f5', '8be1990a-f0ea-4940-800f-d26a4ae2afbe', 'VC-XE', 'Thuê xe, bốc xếp', true);
INSERT INTO public.expense_categories (id, parent_id, code, name, active) VALUES ('7b04386c-ef1a-413a-92a0-a17f1a245acd', '9955a213-5bed-445a-897b-821bc2b10e52', 'VTL-PHU', 'Vật tư phụ mua tại chỗ', true);
INSERT INTO public.expense_categories (id, parent_id, code, name, active) VALUES ('d9ba2cde-8682-4a57-99a8-d5f39345ce7f', 'a9991979-85e1-43d3-887d-e03d01a436a4', 'MM-SC', 'Sửa chữa máy, thay lưỡi cắt', true);
INSERT INTO public.numbering_settings (id, month_fmt, sep, digits, codes, updated_by, updated_at) VALUES (1, 'MM.YY', '-', 3, '{"DK": "DK", "NK": "NK", "TL": "TL", "TT": "TT", "XH": "XH", "XK": "XK"}', NULL, now());
INSERT INTO public.warehouses (id, code, name, kind, project_id, active) VALUES ('e30036c3-c08c-45fb-987a-b0d2acf13576', 'TK-NM', 'Tổng kho nhà máy', 'central', NULL, true);
insert into public.fiscal_years(year) values (extract(year from now())::int) on conflict do nothing;
