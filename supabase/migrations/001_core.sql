-- =====================================================================
-- 001 · Nền móng Thiên Sơn ERP
-- Tài khoản đăng nhập bằng email (không có email = không có tài khoản).
-- Phân quyền dạng tích như app BTC: Dự án được làm việc + Xem / Sửa / Xóa / Duyệt theo phân hệ.
-- Phân hệ nằm trong bảng modules (thêm phân hệ mới = thêm dòng, không sửa ràng buộc).
-- Danh mục nhập một nơi, nơi khác tham chiếu: phòng ban, đơn vị tính, đối tác (khách hàng / nhà cung cấp), dự án.
-- Xóa danh mục: chưa phát sinh thì xóa được, đã phát sinh thì không (khóa ngoại chặn).
-- Mọi thay đổi ghi vào audit_log, không ai sửa / xóa được nhật ký.
--
-- Đây là file đầu tiên, chưa có dữ liệu cũ cần chuyển.
-- Quay lại: drop schema public cascade; create schema public; (chỉ khi chưa có dữ liệu thật)
-- =====================================================================

-- ---------- Nhật ký ----------
create table public.audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  user_id uuid default auth.uid(),
  table_name text not null,
  record_id text,
  action text not null,
  old_data jsonb,
  new_data jsonb
);

create or replace function public.log_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare act text := lower(tg_op); o jsonb; n jsonb;
begin
  if tg_op <> 'INSERT' then o := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then n := to_jsonb(new); end if;
  if tg_op = 'UPDATE' and o = n then return null; end if;
  insert into audit_log(table_name, record_id, action, old_data, new_data)
  values (tg_table_name, coalesce(n->>'id', o->>'id', n->>'user_id', o->>'user_id'), act, o, n);
  return null;
end $$;

-- Ghi người tạo / người sửa, thời điểm
create or replace function public.stamp() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(new.created_by, auth.uid());
    new.created_at := now();
  end if;
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end $$;

-- ---------- Phòng ban ----------
create table public.departments (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  sort int not null default 0,
  created_by uuid, created_at timestamptz default now(),
  updated_by uuid, updated_at timestamptz default now()
);

-- ---------- Người dùng ----------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text,
  department_id uuid references public.departments(id),
  is_admin boolean not null default false,
  active boolean not null default true,
  must_change_password boolean not null default false,
  created_at timestamptz not null default now()
);

-- Người đầu tiên đăng ký là Quản trị
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.email is null or new.email = '' then
    raise exception 'Tài khoản phải có email';
  end if;
  insert into profiles(id, email, full_name, is_admin)
  values (new.id, lower(new.email), coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
          not exists (select 1 from profiles));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from profiles where id = auth.uid() and active), false)
$$;

create or replace function public.password_changed() returns void
language sql security definer set search_path = public as $$
  update profiles set must_change_password = false where id = auth.uid() and must_change_password;
$$;

-- ---------- Phân hệ và quyền ----------
create table public.modules (
  code text primary key,
  name text not null,
  grp text not null,
  sort int not null,
  project_scoped boolean not null default false   -- true: chỉ thấy dữ liệu của dự án được làm việc
);
insert into public.modules(code, name, grp, sort, project_scoped) values
  ('sales',        'Kinh doanh & Đấu thầu', 'Ban KTKT & Đấu thầu',   10, false),
  ('design',       'Thiết kế – BOQ',        'Ban KTKT & Đấu thầu',   20, true),
  ('construction', 'Thi công',              'Ban Thi công',          30, true),
  ('settlement',   'Thanh quyết toán',      'Ban Thi công',          40, true),
  ('purchase',     'Mua hàng – XNK',        'Vật tư & Sản xuất',     50, false),
  ('warehouse',    'Tổng kho',              'Vật tư & Sản xuất',     60, false),
  ('factory',      'Nhà máy',               'Vật tư & Sản xuất',     70, false),
  ('finance',      'Công nợ – Kế toán',     'Tài chính – Kế toán',   80, false),
  ('hr',           'Nhân sự',               'Hành chính – Nhân sự',  90, false),
  ('catalog',      'Danh mục chung',        'Quản trị hệ thống',    100, false),
  ('ai',           'Trợ lý AI',             'Quản trị hệ thống',    110, false),
  ('system',       'Nhật ký hệ thống',      'Quản trị hệ thống',    120, false);

create table public.user_perms (
  user_id uuid not null references public.profiles(id) on delete cascade,
  module text not null references public.modules(code),
  can_view boolean not null default false,
  can_edit boolean not null default false,
  can_delete boolean not null default false,
  can_approve boolean not null default false,
  primary key (user_id, module),
  -- Tích Sửa / Xóa / Duyệt thì phải có Xem
  constraint user_perms_view_chk check (can_view or not (can_edit or can_delete or can_approve))
);

-- ---------- Danh mục chung ----------
create table public.units (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  created_by uuid, created_at timestamptz default now(),
  updated_by uuid, updated_at timestamptz default now()
);

-- Đối tác: khách hàng, nhà cung cấp hoặc cả hai
create table public.partners (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  is_customer boolean not null default false,
  is_supplier boolean not null default false,
  customer_type text check (customer_type in ('CĐT','Tổng thầu','Kiến trúc sư','Đại lý','Khách lẻ')),
  tax_code text,
  phone text,
  email text,
  address text,
  note text,
  created_by uuid, created_at timestamptz default now(),
  updated_by uuid, updated_at timestamptz default now(),
  constraint partners_kind_chk check (is_customer or is_supplier)
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  customer_id uuid references public.partners(id),
  active boolean not null default true,
  created_by uuid, created_at timestamptz default now(),
  updated_by uuid, updated_at timestamptz default now()
);

create table public.user_projects (
  user_id uuid not null references public.profiles(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  primary key (user_id, project_id)
);

-- ---------- Hàm quyền ----------
-- Có quyền act ở phân hệ m. Phân hệ theo dự án: p là dự án (null = ở bất kỳ dự án nào).
create or replace function public.has_perm(p uuid, m text, act text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or (
    exists (select 1 from profiles where id = auth.uid() and active)
    and (p is null
         or not coalesce((select project_scoped from modules where code = m), false)
         or exists (select 1 from user_projects where user_id = auth.uid() and project_id = p))
    and exists (select 1 from user_perms u where u.user_id = auth.uid() and u.module = m and
      case act when 'view' then u.can_view when 'edit' then u.can_edit when 'delete' then u.can_delete
               when 'approve' then u.can_approve else false end))
$$;

create or replace function public.in_project(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (
    select 1 from user_projects u join profiles pr on pr.id = u.user_id and pr.active
    where u.user_id = auth.uid() and u.project_id = p)
$$;

-- Người dùng đang hoạt động (dùng cho danh mục tra cứu: phòng ban, đơn vị tính)
create or replace function public.is_active_user() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and active)
$$;

-- ---------- Trigger ----------
create trigger t_stamp before insert or update on public.departments for each row execute function public.stamp();
create trigger t_stamp before insert or update on public.units for each row execute function public.stamp();
create trigger t_stamp before insert or update on public.partners for each row execute function public.stamp();
create trigger t_stamp before insert or update on public.projects for each row execute function public.stamp();

do $$
declare t text;
begin
  foreach t in array array['departments','profiles','user_perms','units','partners','projects','user_projects'] loop
    execute format('create trigger t_log after insert or update or delete on public.%I for each row execute function public.log_change()', t);
  end loop;
end $$;

-- ---------- Phân quyền theo dòng (RLS) ----------
alter table public.audit_log enable row level security;
alter table public.departments enable row level security;
alter table public.profiles enable row level security;
alter table public.modules enable row level security;
alter table public.user_perms enable row level security;
alter table public.units enable row level security;
alter table public.partners enable row level security;
alter table public.projects enable row level security;
alter table public.user_projects enable row level security;

-- Nhật ký: chỉ xem (quyền Xem ở "Nhật ký hệ thống"); ghi qua trigger
create policy p_sel on public.audit_log for select to authenticated using (has_perm(null, 'system', 'view'));

-- Người dùng: ai đang hoạt động cũng thấy tên người khác (hiện người lập phiếu); chỉ Quản trị sửa
create policy p_sel on public.profiles for select to authenticated using (is_active_user() or id = auth.uid());
create policy p_upd on public.profiles for update to authenticated using (is_admin()) with check (is_admin());

create policy p_sel on public.modules for select to authenticated using (true);

create policy p_sel on public.user_perms for select to authenticated using (user_id = auth.uid() or is_admin());
create policy p_all on public.user_perms for all to authenticated using (is_admin()) with check (is_admin());
create policy p_sel on public.user_projects for select to authenticated using (user_id = auth.uid() or is_admin());
create policy p_all on public.user_projects for all to authenticated using (is_admin()) with check (is_admin());

-- Danh mục tra cứu: ai đang hoạt động cũng xem; sửa / xóa theo tích ở "Danh mục chung"
create policy p_sel on public.departments for select to authenticated using (is_active_user());
create policy p_ins on public.departments for insert to authenticated with check (has_perm(null, 'catalog', 'edit'));
create policy p_upd on public.departments for update to authenticated using (has_perm(null, 'catalog', 'edit')) with check (has_perm(null, 'catalog', 'edit'));
create policy p_del on public.departments for delete to authenticated using (has_perm(null, 'catalog', 'delete'));

create policy p_sel on public.units for select to authenticated using (is_active_user());
create policy p_ins on public.units for insert to authenticated with check (has_perm(null, 'catalog', 'edit'));
create policy p_upd on public.units for update to authenticated using (has_perm(null, 'catalog', 'edit')) with check (has_perm(null, 'catalog', 'edit'));
create policy p_del on public.units for delete to authenticated using (has_perm(null, 'catalog', 'delete'));

-- Đối tác: thông tin thương mại, chỉ người có Xem ở Danh mục chung, Kinh doanh, Mua hàng hoặc Công nợ
create policy p_sel on public.partners for select to authenticated using (
  has_perm(null, 'catalog', 'view') or has_perm(null, 'sales', 'view')
  or has_perm(null, 'purchase', 'view') or has_perm(null, 'finance', 'view'));
create policy p_ins on public.partners for insert to authenticated with check (has_perm(null, 'catalog', 'edit'));
create policy p_upd on public.partners for update to authenticated using (has_perm(null, 'catalog', 'edit')) with check (has_perm(null, 'catalog', 'edit'));
create policy p_del on public.partners for delete to authenticated using (has_perm(null, 'catalog', 'delete'));

-- Dự án: thấy dự án được làm việc; người có Xem ở Danh mục chung hoặc Kinh doanh thấy tất cả
create policy p_sel on public.projects for select to authenticated using (
  in_project(id) or has_perm(null, 'catalog', 'view') or has_perm(null, 'sales', 'view'));
create policy p_ins on public.projects for insert to authenticated with check (has_perm(null, 'catalog', 'edit'));
create policy p_upd on public.projects for update to authenticated using (has_perm(null, 'catalog', 'edit')) with check (has_perm(null, 'catalog', 'edit'));
create policy p_del on public.projects for delete to authenticated using (has_perm(null, 'catalog', 'delete'));

revoke execute on function public.password_changed() from public, anon;
grant execute on function public.password_changed() to authenticated;
