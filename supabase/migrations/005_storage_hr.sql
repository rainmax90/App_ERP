-- =====================================================================
-- 005 · Kho file: tải lên theo quyền Sửa (thư mục nhân sự). Chỉ chạy trên Supabase (cần schema storage).
-- Trước: ai xem được thư mục thì tải lên được. Nay: hr-cccd cần tích Sửa ở "CCCD & ngân hàng", hr-hd cần Sửa ở "Hồ sơ nhân viên";
-- thư mục dự án và catalog giữ như cũ (hàm can_write_folder ở 004).
-- Quay lại: drop policy files_insert on storage.objects; rồi tạo lại như 003 (with check … can_use_folder(…)).
-- =====================================================================
drop policy if exists files_insert on storage.objects;
create policy files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'files' and public.can_write_folder((storage.foldername(name))[1]));
