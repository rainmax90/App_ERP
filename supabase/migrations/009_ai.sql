-- =====================================================================
-- 009 · Trợ lý AI (v0.4)
--   · Quản trị chọn nhà cung cấp (Gemini / ChatGPT / Claude) + tên model; khóa API do Quản trị nhập qua Edge Function
--     "ai-assistant" và chỉ nằm ở máy chủ (bảng ai_secrets không có chính sách đọc nào – web không đọc được).
--   · Chưa có khóa: trợ lý tắt, ô "Hỏi, tìm hoặc ra lệnh" vẫn tìm phân hệ / dự án / khách hàng như cũ.
--   · Quyền dùng trợ lý: tích Xem ở "Trợ lý AI". Trợ lý không đọc dữ liệu ERP (giai đoạn này chỉ hướng dẫn sử dụng, nghiệp vụ).
-- Chuyển dữ liệu cũ: không có. Quay lại: drop table ai_settings, ai_secrets; drop function ai_status.
-- =====================================================================

create table public.ai_settings (
  id int primary key default 1 check (id = 1),
  provider text not null default 'none' check (provider in ('none','gemini','openai','anthropic')),
  model text,
  enabled boolean not null default false,
  updated_by uuid, updated_at timestamptz default now()
);
insert into public.ai_settings(id) values (1);

create table public.ai_secrets (
  provider text primary key check (provider in ('gemini','openai','anthropic')),
  api_key text not null,
  updated_at timestamptz not null default now()
);

alter table public.ai_settings enable row level security;
alter table public.ai_secrets enable row level security;     -- không có chính sách: chỉ máy chủ (khóa bí mật) đọc / ghi
revoke all on public.ai_secrets from anon, authenticated;

create policy p_sel on public.ai_settings for select to authenticated using (is_active_user());
create policy p_upd on public.ai_settings for update to authenticated using (is_admin()) with check (is_admin());

create or replace function public.ai_status() returns table(provider text, model text, enabled boolean, has_key boolean)
language sql stable security definer set search_path = public as $$
  select s.provider, s.model, s.enabled, exists (select 1 from ai_secrets k where k.provider = s.provider)
  from ai_settings s where is_active_user()
$$;
revoke execute on function public.ai_status() from public, anon;
grant execute on function public.ai_status() to authenticated;

create trigger t_log after update on public.ai_settings for each row execute function public.log_change();
