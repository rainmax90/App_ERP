-- =====================================================================
-- 003 · Kho lưu ảnh / file đính kèm (chuyển từ BTC 002). Chỉ chạy trên Supabase (cần schema storage).
-- Đường dẫn file: <project_id>/<tên file>. Ai thuộc dự án thì xem / tải lên được. Thư mục "catalog": ai đăng nhập cũng dùng.
-- Quay lại: drop policy files_read on storage.objects; drop policy files_insert on storage.objects;
-- =====================================================================
insert into storage.buckets (id, name, public) values ('files', 'files', false)
on conflict (id) do nothing;

create policy files_read on storage.objects for select to authenticated
  using (bucket_id = 'files' and public.can_use_folder((storage.foldername(name))[1]));
create policy files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'files' and public.can_use_folder((storage.foldername(name))[1]));
