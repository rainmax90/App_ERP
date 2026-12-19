// Nhập / xuất Excel (thư viện SheetJS)
import * as XLSX from 'xlsx';

// Tải file mẫu: headers = tên cột, sample = vài dòng ví dụ (mảng)
export function downloadTemplate(filename, headers, sample = []) {
  exportSheets(filename, [{ name: 'Mau', headers, rows: sample }]);
}

// Xuất nhiều sheet: [{ name, headers, rows: [[...]] }]
export function exportSheets(filename, sheets) {
  const wb = XLSX.utils.book_new();
  for (const s of sheets) {
    const ws = XLSX.utils.aoa_to_sheet([s.headers, ...s.rows]);
    ws['!cols'] = s.headers.map((h) => ({ wch: Math.max(12, String(h).length + 2) }));
    XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31));
  }
  XLSX.writeFile(wb, filename);
}

// Đọc sheet đầu tiên -> mảng object theo tiêu đề cột (dòng 1)
export async function readFirstSheet(file) {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { cellDates: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(ws, { defval: '', raw: true });
  // Bỏ dòng trống hoàn toàn; giữ số dòng Excel để báo lỗi
  return rows.map((r, i) => ({ ...r, __row: i + 2 }))
    .filter((r) => Object.entries(r).some(([k, v]) => k !== '__row' && String(v).trim() !== ''));
}

// Lấy mã khoản trong tiêu đề dạng "Cước điện thoại [CUOC_DT]"
export const codeFromHeader = (h) => (String(h).match(/\[([A-Z0-9_]+)\]\s*$/) || [])[1] || null;

// Lấy giá trị cột theo nhiều tên có thể có (không phân biệt hoa thường)
export function pick(row, ...names) {
  const keys = Object.keys(row);
  for (const n of names) {
    const k = keys.find((x) => x.trim().toLowerCase() === n.toLowerCase());
    if (k !== undefined) return row[k];
  }
  return '';
}
