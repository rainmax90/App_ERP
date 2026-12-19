// Định dạng số, ngày và các nhãn dùng chung
export const money = (n) => (n == null || n === '' ? '' : Math.round(Number(n)).toLocaleString('vi-VN'));
export const num = (n, d = 2) => (n == null || n === '' ? '' : Number(n).toLocaleString('vi-VN', { maximumFractionDigits: d }));
export const pct = (n) => `${num(Number(n) * 100, 2)}%`;

export function dmy(iso) {
  if (!iso) return '';
  const [y, m, d] = String(iso).slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

export const maskCccd = (c) => (c ? `${String(c).slice(0, 4)}••••••${String(c).slice(-2)}` : '');
export const periodLabel = (p) => (p ? `${String(p.month).padStart(2, '0')}/${p.year}` : '');
export const today = () => new Date().toISOString().slice(0, 10);
export const addDays = (iso, n) => { const d = new Date(iso); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

export const ROLE_LABEL = { admin: 'Quản trị', hr: 'Nhân sự', ketoan: 'Kế toán', giamdoc: 'Giám đốc', nhanvien: 'Nhân viên' };
export const EMP_STATUS = { thu_viec: 'Thử việc', dang_lam: 'Đang làm việc', nghi_viec: 'Đã nghỉ việc' };
export const KIND_LABEL = { thu_nhap: 'Thu nhập (II)', khau_tru: 'Khấu trừ (III)', cong_them: 'Cộng thêm (IV/V)', tong: 'Tổng', thong_tin: 'Thông tin' };
export const PERIOD_STATUS = {
  nhap: ['Nhập liệu', 'warn'],
  cho_ke_toan: ['Chờ kế toán kiểm tra', 'info'],
  cho_giam_doc: ['Chờ Giám đốc duyệt', 'info'],
  da_duyet: ['Đã duyệt', 'ok'],
  khoa: ['Đã khóa', 'ok'],
};
export const REQ_STATUS = { cho_duyet: ['Chờ duyệt', 'warn'], da_duyet: ['Đã duyệt', 'ok'], tu_choi: ['Từ chối', 'err'] };
export const LEAVE_TYPE = { phep_nam: 'Phép năm', khong_luong: 'Nghỉ không lương', cong_tac: 'Công tác', om_dau: 'Ốm đau', khac: 'Khác' };
export const BONUS_TYPE = { thuong: 'Thưởng', luong_13: 'Lương tháng 13', khac: 'Khác' };

// Chuyển chuỗi gõ tay "1.500.000" hoặc "1,5" thành số
// Đọc số người dùng gõ / ô Excel. Nhận: 1500000 · 1.500.000 · 1,500,000 · 1 500 000 · -150.000 · (150.000) · 1,5 · 0.08 · 300.000đ
// Không đọc được thì trả null (parseNumStrict) hoặc 0 (parseNum).
export function parseNumStrict(v) {
  if (v == null || v === '') return 0;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = String(v).trim().replace(/[\s\u00a0]/g, '').replace(/(vnđ|vnd|đ)$/i, '');
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (s.startsWith('-')) { neg = !neg; s = s.slice(1); } else if (s.startsWith('+')) s = s.slice(1);
  let n = NaN;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) n = Number(s.replace(/\./g, '').replace(',', '.'));   // 1.500.000,5
  else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) n = Number(s.replace(/,/g, ''));               // 1,500,000.5
  else if (/^\d+(,\d+)?$/.test(s)) n = Number(s.replace(',', '.'));                                // 1,5
  else if (/^\d*\.\d+$|^\d+$/.test(s)) n = Number(s);                                              // 0.08
  if (!Number.isFinite(n)) return null;
  return neg ? -n : n;
}

export function parseNum(v) {
  return parseNumStrict(v) ?? 0;
}

// Ngày từ Excel (Date, số seri, dd/mm/yyyy, yyyy-mm-dd) -> yyyy-mm-dd
export function toISODate(v) {
  if (v == null || v === '') return null;
  if (v instanceof Date) return new Date(v.getTime() - v.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  if (typeof v === 'number') return new Date(Math.round((v - 25569) * 86400000)).toISOString().slice(0, 10);
  const s = String(v).trim();
  let m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}
