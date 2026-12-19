// V2.0: sắp xếp & lọc bảng (thuần, không phụ thuộc giao diện – kiểm thử ở tests/table.test.mjs)
// type: 'text' | 'num' | 'date' (chuỗi yyyy-mm-dd) | 'name' (họ tên: sắp theo Tên = chữ cuối, rồi cả họ tên)
const coll = new Intl.Collator('vi', { sensitivity: 'base', numeric: true });
const lastWord = (s) => String(s ?? '').trim().split(/\s+/).pop();
export const isEmpty = (v) => v == null || v === '';

export function compareValues(a, b, type = 'text') {
  if (type === 'num') return Number(a) - Number(b);
  if (type === 'date') return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
  if (type === 'name') return coll.compare(lastWord(a), lastWord(b)) || coll.compare(String(a), String(b));
  return coll.compare(String(a), String(b));
}

// Giá trị dùng để lọc: luôn là chuỗi; ô trống = ''
export const filterKey = (v) => (isEmpty(v) ? '' : String(v));

// cols: { key: { get(row), type } }; sort: { k, d: 1 | -1 } | null; flt: { key: Set(filterKey) }
// Ô trống luôn nằm cuối dù sắp xuôi hay ngược. Giữ thứ tự gốc khi bằng nhau.
export function applyTable(rows, cols, sort, flt) {
  let out = (rows || []).filter((r) => Object.entries(flt || {}).every(([k, set]) => !cols[k] || set.has(filterKey(cols[k].get(r)))));
  if (sort && cols[sort.k]) {
    const { get, type } = cols[sort.k];
    out = out.map((r, i) => [r, i]).sort(([a, ia], [b, ib]) => {
      const va = get(a); const vb = get(b);
      const ea = isEmpty(va); const eb = isEmpty(vb);
      if (ea || eb) return ea === eb ? ia - ib : ea ? 1 : -1;
      return sort.d * compareValues(va, vb, type) || ia - ib;
    }).map(([r]) => r);
  }
  return out;
}

// Danh sách giá trị khác nhau của 1 cột (để hiện trong menu lọc), đã sắp xếp
export function distinctValues(rows, col) {
  const m = new Map();
  for (const r of rows || []) { const v = col.get(r); const k = filterKey(v); if (!m.has(k)) m.set(k, v); }
  return [...m.entries()].sort(([ka, a], [kb, b]) => (ka === '' ? 1 : kb === '' ? -1 : compareValues(a, b, col.type)));
}
