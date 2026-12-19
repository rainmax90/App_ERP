// Đọc bảng chấm công (BCC) từ Excel – V1.4
// 2 loại file:
//  - 'cbnv': file máy chấm công văn phòng. Mỗi dòng = 1 ca (sáng / chiều / tăng ca), có mã NV, giờ vào – ra.
//  - 'cn'  : sheet "BCC chi tiết NM" của nhà máy. Ngày 1–31 nằm ngang, mỗi người các dòng N / NL / TC / XK / HCĐ.
//            V1.8: dòng XK = CÔNG KHOÁN (số công), cộng vào tổng công.
// Kết quả chung: { month, year, persons: [{ row, code, name, days: { [ngày]: {cong, ky_hieu, nl, tc_gio, hcd_gio, ck, shifts} } }], warnings }
import * as XLSX from 'xlsx';

export const KHU_VUC = { van_phong: 'Văn phòng', trong_hn: 'Dự án trong HN', ngoai_hn: 'Dự án ngoài HN' };

// Chuẩn hóa chữ để so sánh: bỏ dấu cách thừa, chữ thường
export const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
const round2 = (n) => Math.round(n * 100) / 100;

// Số kiểu Việt Nam: "0,5" "1.5" "5.6"
function toNum(v) {
  if (typeof v === 'number') return v;
  const s = String(v ?? '').trim().replace(',', '.');
  return s !== '' && !Number.isNaN(Number(s)) ? Number(s) : null;
}

// Một ô của bảng chấm công nhà máy: số, 'x' (nghỉ không lương), 'P' (phạt), trống, hoặc lỗi
export function parseCell(v) {
  if (v == null || String(v).trim() === '') return null;
  const n = toNum(v);
  if (n != null) return n;
  const s = String(v).trim();
  if (/^x$/i.test(s)) return 'x';
  if (/^p$/i.test(s)) return 'P';
  return { bad: s };
}

// Ngày trong file văn phòng: Date, số seri Excel, "05-11-2026" hoặc "05/11/2026"
export function parseDate(v) {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return { y: v.getFullYear(), m: v.getMonth() + 1, d: v.getDate() };
  if (typeof v === 'number') { const p = XLSX.SSF.parse_date_code(v); return p ? { y: p.y, m: p.m, d: p.d } : null; }
  const m = String(v ?? '').trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  return m ? { y: Number(m[3]), m: Number(m[2]), d: Number(m[1]) } : null;
}

// Giờ: "07:09", Date (chỉ phần giờ) hoặc phân số ngày của Excel -> số phút trong ngày
export function parseTime(v) {
  if (v instanceof Date) return v.getHours() * 60 + v.getMinutes();
  if (typeof v === 'number') return Math.round((v % 1) * 1440);
  const m = String(v ?? '').trim().match(/^(\d{1,2})[:hH](\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
const hhmm = (min) => (min == null ? '' : `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`);

// Địa điểm = phần trước dấu " - " đầu tiên của tên ca. "Mas.CT04 Hưng Yên - QS1 - ca sáng" -> "Mas.CT04 Hưng Yên"
export const siteOf = (ca) => String(ca ?? '').split(' - ')[0].replace(/\s+/g, ' ').trim();
export const isOvertimeShift = (ca) => /tăng\s*ca/i.test(String(ca ?? ''));

const toRows = (ws) => XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });

// ------------------------------------------------------------------
// File CBNV (máy chấm công văn phòng)
// ------------------------------------------------------------------
export function parseCbnvRows(rows) {
  const warnings = [];
  const hi = rows.findIndex((r) => r && r.some((c) => norm(c).startsWith('mã n')) && r.some((c) => norm(c) === 'ngày') && r.some((c) => norm(c).startsWith('ca')));
  if (hi < 0) throw new Error('Không thấy dòng tiêu đề (cần các cột "Mã nhân viên", "Ngày", "Ca làm"). Hãy dùng file mẫu CBNV.');
  const H = rows[hi].map(norm);
  const col = (test) => H.findIndex(test);
  const C = {
    code: col((h) => h.startsWith('mã n')), name: col((h) => ['tên', 'họ tên', 'họ và tên'].includes(h)), date: col((h) => h === 'ngày'),
    ca: col((h) => h.startsWith('ca')), vao: col((h) => h === 'giờ vào'), ra: col((h) => h === 'giờ ra'),
    muon: col((h) => h.includes('muộn')), som: col((h) => h.includes('về sớm')), tong: col((h) => h === 'tổng'),
  };
  for (const [k, label] of [['vao', 'Giờ vào'], ['ra', 'Giờ ra'], ['tong', 'Tổng']]) if (C[k] < 0) throw new Error(`Thiếu cột "${label}"`);

  // Lượt 1: đọc từng dòng ca
  const recs = []; const months = {};
  for (let i = hi + 1; i < rows.length; i += 1) {
    const r = rows[i] || []; const rowNo = i + 1;
    const code = String(r[C.code] ?? '').trim();
    if (!code) continue; // dòng "Tổng công", dòng trống
    const dt = parseDate(r[C.date]);
    if (!dt) { warnings.push(`Dòng ${rowNo}: ngày "${r[C.date] ?? ''}" không đọc được – bỏ qua dòng`); continue; }
    months[`${dt.m}/${dt.y}`] = (months[`${dt.m}/${dt.y}`] || 0) + 1;
    const ca = String(r[C.ca] ?? '').trim();
    const vao = parseTime(r[C.vao]); const ra = parseTime(r[C.ra]);
    const shift = { ca, site: siteOf(ca), vao: hhmm(vao), ra: hhmm(ra), muon: toNum(r[C.muon]) || 0, som: C.som >= 0 ? toNum(r[C.som]) || 0 : 0, cong: 0, tc_gio: 0 };
    if (isOvertimeShift(ca)) {
      if (vao == null || ra == null) warnings.push(`Dòng ${rowNo}: ca tăng ca thiếu giờ vào / giờ ra – tính 0 giờ`);
      else shift.tc_gio = round2(((ra - vao + 1440) % 1440) / 60);
    } else {
      const t = toNum(r[C.tong]);
      if (t == null) warnings.push(`Dòng ${rowNo}: cột Tổng trống – tính 0 công`);
      shift.cong = t || 0;
    }
    recs.push({ rowNo, code, name: String(r[C.name] ?? '').trim(), dt, shift });
  }
  const top = Object.entries(months).sort((x, y) => y[1] - x[1]);
  if (!top.length) throw new Error('File không có dòng chấm công nào');
  const [month, year] = top[0][0].split('/').map(Number);
  if (top.length > 1) warnings.push(`File có ngày của nhiều tháng (${top.map((t) => t[0]).join(', ')}) – chỉ lấy tháng ${month}/${year}`);

  // Lượt 2: gom theo người -> ngày (chỉ tháng chính)
  const byCode = new Map();
  for (const x of recs) {
    if (x.dt.m !== month || x.dt.y !== year) continue;
    const key = x.code.toUpperCase();
    let p = byCode.get(key);
    if (!p) { p = { row: x.rowNo, code: x.code, name: x.name, days: {} }; byCode.set(key, p); }
    else if (x.name && p.name && norm(x.name) !== norm(p.name)) warnings.push(`Dòng ${x.rowNo}: mã ${x.code} mang 2 tên khác nhau ("${p.name}" và "${x.name}")`);
    const day = (p.days[x.dt.d] = p.days[x.dt.d] || { cong: 0, ky_hieu: null, nl: 0, tc_gio: 0, hcd_gio: 0, ck: 0, shifts: [] });
    day.shifts.push(x.shift);
    day.cong = round2(day.cong + x.shift.cong);
    day.tc_gio = round2(day.tc_gio + x.shift.tc_gio);
  }
  return { kind: 'cbnv', month, year, persons: [...byCode.values()], warnings };
}

// ------------------------------------------------------------------
// File công nhân (sheet "BCC chi tiết NM")
// ------------------------------------------------------------------
const LINE = { N: 'n', NL: 'nl', TC: 'tc', XK: 'xk', HCĐ: 'hcd', HCD: 'hcd' };

export function parseCnRows(rows) {
  const warnings = [];
  const hi = rows.findIndex((r) => r && r.some((c) => norm(c) === 'ca') && r.some((c) => ['họ và tên', 'họ tên'].includes(norm(c))));
  if (hi < 0) throw new Error('Không thấy dòng tiêu đề (cần các cột "Họ và tên", "Ca"). Hãy dùng sheet "BCC chi tiết NM" hoặc file mẫu Công nhân.');
  const H = rows[hi].map(norm);
  const cCa = H.indexOf('ca');
  const cName = H.findIndex((h) => ['họ và tên', 'họ tên'].includes(h));
  const cCode = H.findIndex((h) => h.startsWith('mã'));
  if (cCode < 0) throw new Error('File chưa có cột "Mã NV". Thêm cột "Mã NV" (ngay sau cột Họ và tên) rồi nhập lại.');
  // Cột ngày: ngay sau cột "Ca" đến trước cột "Tổng" (tối đa 31). Ngày lấy theo VỊ TRÍ cột, không theo ô tiêu đề.
  let cEnd = H.findIndex((h, i) => i > cCa && h.startsWith('tổng'));
  if (cEnd < 0) cEnd = cCa + 32;
  const nDays = Math.min(31, cEnd - cCa - 1);

  // Tháng / năm: tìm phía trên dòng tiêu đề ("Tháng 10/2026" hoặc ô "Tháng" ... số, ô "Năm" ... số)
  let month = null; let year = null;
  for (let i = 0; i < hi && !(month && year); i += 1) {
    const r = rows[i] || [];
    r.forEach((c, j) => {
      const s = norm(c);
      const m = s.match(/tháng\s*(\d{1,2})\s*[/-]\s*(\d{4})/);
      if (m) { month = Number(m[1]); year = Number(m[2]); }
      const nextNum = () => { for (let k = j + 1; k < r.length; k += 1) { const n = toNum(r[k]); if (n != null) return n; } return null; };
      if (s === 'tháng' && !month) month = nextNum();
      if (s === 'năm' && !year) year = nextNum();
    });
  }
  if (!month || !year) throw new Error('Không đọc được tháng / năm ở phần đầu sheet (cần ô "Tháng" và "Năm" có số bên cạnh).');

  const persons = []; let cur = null; const badList = [];
  for (let i = hi + 1; i < rows.length; i += 1) {
    const r = rows[i] || []; const rowNo = i + 1;
    const ca = String(r[cCa] ?? '').trim().toUpperCase();
    const line = LINE[ca];
    if (!line) { if (String(r[0] ?? '').trim()) cur = null; continue; } // dòng nhóm / chân trang
    if (line === 'n') {
      cur = { row: rowNo, code: String(r[cCode] ?? '').trim(), name: String(r[cName] ?? '').trim(), days: {} };
      persons.push(cur);
    }
    if (!cur) { warnings.push(`Dòng ${rowNo}: dòng "${ca}" không nằm dưới dòng N của người nào – bỏ qua`); continue; }
    for (let d = 1; d <= nDays; d += 1) {
      const v = parseCell(r[cCa + d]);
      if (v == null) continue;
      if (typeof v === 'object') { badList.push(`Dòng ${rowNo}, ngày ${d}: "${v.bad}" không hiểu – bỏ qua ô này`); continue; }
      const day = (cur.days[d] = cur.days[d] || { cong: 0, ky_hieu: null, nl: 0, tc_gio: 0, hcd_gio: 0, ck: 0, shifts: null });
      if (line === 'n') { if (typeof v === 'number') day.cong = v; else day.ky_hieu = v; }
      else if (typeof v !== 'number') badList.push(`Dòng ${rowNo} (${ca}), ngày ${d}: ký hiệu "${v}" chỉ dùng ở dòng N – bỏ qua`);
      else if (line === 'nl') day.nl = v;
      else if (line === 'tc') day.tc_gio = v;
      else if (line === 'hcd') day.hcd_gio = v;
      else if (line === 'xk') day.ck = v; // V1.8: công khoán
    }
  }
  if (!persons.length) throw new Error('Không thấy người nào (dòng có cột Ca = "N")');
  const p = persons.reduce((s, x) => s + Object.values(x.days).filter((d) => d.ky_hieu === 'P').length, 0);
  if (p) warnings.push(`Ký hiệu P (phạt) ở ${p} ô: tính là không có công – tiền phạt nhập ở khoản Phạt`);
  warnings.push(...badList.slice(0, 10));
  if (badList.length > 10) warnings.push(`… và ${badList.length - 10} ô có nội dung lạ khác – đã bỏ qua`);
  return { kind: 'cn', month, year, persons, warnings };
}

// Chọn sheet phù hợp trong file và đọc
export async function readBcc(file, kind) {
  const wb = XLSX.read(await file.arrayBuffer(), { cellDates: true });
  return parseBccWorkbook(wb, kind);
}

export function parseBccWorkbook(wb, kind) {
  const names = wb.SheetNames;
  if (kind === 'cn') {
    const pref = names.find((n) => norm(n).includes('bcc chi tiết')) || names.find((n) => norm(n).includes('chi tiết'));
    const order = pref ? [pref, ...names.filter((n) => n !== pref)] : names;
    let firstErr;
    for (const n of order) {
      try { return { sheet: n, ...parseCnRows(toRows(wb.Sheets[n])) }; } catch (e) { firstErr = firstErr || e; }
    }
    throw firstErr;
  }
  let firstErr;
  for (const n of names) {
    try { return { sheet: n, ...parseCbnvRows(toRows(wb.Sheets[n])) }; } catch (e) { firstErr = firstErr || e; }
  }
  throw firstErr;
}

// ------------------------------------------------------------------
// Cộng các ngày ra số tổng của tháng
// siteKind(tênĐịaĐiểm) -> 'van_phong' | 'trong_hn' | 'ngoai_hn' | undefined
// ------------------------------------------------------------------
export function summarize(days, siteKind = () => undefined) {
  const s = { cong_tt: 0, le: 0, khong_luong: 0, phat: 0, tc: 0, hcd: 0, cong_khoan: 0, cong_da_trong_hn: 0, cong_da_ngoai_hn: 0, tc_ngay: 0 };
  for (const d of Object.values(days)) {
    s.cong_tt += Number(d.cong) || 0;
    s.le += Number(d.nl) || 0;
    if (d.ky_hieu === 'x') s.khong_luong += 1;
    if (d.ky_hieu === 'P') s.phat += 1;
    s.tc += Number(d.tc_gio) || 0;
    s.hcd += Number(d.hcd_gio) || 0;
    s.cong_khoan += Number(d.ck) || 0;
    if (Number(d.tc_gio)) s.tc_ngay += 1;
    for (const sh of d.shifts || []) {
      const k = siteKind(sh.site);
      if (k === 'trong_hn') s.cong_da_trong_hn += Number(sh.cong) || 0;
      if (k === 'ngoai_hn') s.cong_da_ngoai_hn += Number(sh.cong) || 0;
    }
  }
  for (const k of Object.keys(s)) s[k] = round2(s[k]);
  return s;
}

// V1.8: các ngày có số liệu nằm ngoài tháng của kỳ (vd. cột 31 của tháng 11) → lỗi, không nhận cả file
export function daysOutsideMonth(days, maxDay) {
  return Object.entries(days || {})
    .filter(([d, x]) => Number(d) > maxDay && (x.ky_hieu || ['cong', 'nl', 'tc_gio', 'hcd_gio', 'ck'].some((k) => Number(x[k]))))
    .map(([d]) => Number(d));
}

// Các địa điểm xuất hiện trong file (chỉ file CBNV có)
export const sitesInFile = (persons) => [...new Set(persons.flatMap((p) => Object.values(p.days).flatMap((d) => (d.shifts || []).map((s) => s.site))).filter(Boolean))];

// Số ngày phép / công tác trong tháng từ các đơn đã duyệt (đơn kéo dài sang tháng khác chỉ tính phần trong tháng)
export function leaveDaysInMonth(req, year, month) {
  const first = `${year}-${String(month).padStart(2, '0')}-01`;
  const last = `${year}-${String(month).padStart(2, '0')}-${String(new Date(year, month, 0).getDate()).padStart(2, '0')}`;
  if (req.to_date < first || req.from_date > last) return 0;
  if (req.from_date >= first && req.to_date <= last) return Number(req.days) || 0;
  const span = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000) + 1;
  const inMonth = span(req.from_date < first ? first : req.from_date, req.to_date > last ? last : req.to_date);
  return Math.min(Number(req.days) || 0, inMonth);
}

// V2.0: tô màu ngày có đơn đã duyệt trên lưới ngày. 'co_cong' = vẫn tính công/lương, 'tru_cong' = bị trừ ngày công.
// Loại không có ở đây (vd. "Khác") thì không tô.
export const LEAVE_COLOR = { phep_nam: 'co_cong', cong_tac: 'co_cong', om_dau: 'tru_cong', khong_luong: 'tru_cong' };

// Trả { ngày: đơn } cho các ngày (trong tháng) nằm trong khoảng from_date–to_date của đơn. Trùng nhiều đơn: lấy đơn đầu.
export function leaveDayMap(reqs, year, month) {
  const n = new Date(year, month, 0).getDate();
  const iso = (d) => `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const out = {};
  for (const r of reqs || []) {
    if (!LEAVE_COLOR[r.type]) continue;
    for (let d = 1; d <= n; d++) if (!out[d] && r.from_date <= iso(d) && r.to_date >= iso(d)) out[d] = r;
  }
  return out;
}
