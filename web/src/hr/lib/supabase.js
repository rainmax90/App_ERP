// Cầu nối: các màn hình chuyển từ HRM dùng chung kết nối Supabase của ERP (cùng phiên đăng nhập email).
import { sb } from '../../lib/supabase';

export const supabase = sb;

// Đọc toàn bộ dòng của một bảng (Supabase trả tối đa 1.000 dòng mỗi lần)
export async function fetchAll(table, select = '*', build = (q) => q) {
  const size = 1000;
  let from = 0;
  const out = [];
  for (;;) {
    const { data, error } = await build(supabase.from(table).select(select)).range(from, from + size - 1);
    if (error) throw error;
    out.push(...data);
    if (data.length < size) break;
    from += size;
  }
  return out;
}

// Ghi nhiều dòng theo từng lô
export async function upsertChunks(table, rows, onConflict, chunk = 500) {
  for (let i = 0; i < rows.length; i += chunk) {
    const { error } = await supabase.from(table).upsert(rows.slice(i, i + chunk), { onConflict });
    if (error) throw error;
  }
}

// File đính kèm nhân sự: kho "files" của ERP, thư mục hr-cccd (CCCD) / hr-hd (hợp đồng)
export async function uploadHrFile(folder, empId, file) {
  const path = `${folder}/${empId}/${Date.now()}_${file.name.replace(/[^\w.-]/g, '_')}`;
  const { error } = await supabase.storage.from('files').upload(path, file);
  if (error) throw error;
  return path;
}
export async function openHrFile(path) {
  const { data, error } = await supabase.storage.from('files').createSignedUrl(path, 300);
  if (error) throw error;
  window.open(data.signedUrl, '_blank', 'noopener');
}
