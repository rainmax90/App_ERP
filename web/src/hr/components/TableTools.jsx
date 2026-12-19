// V2.0: công cụ bảng dùng chung – kéo vạch đổi độ rộng cột, menu ▾ ở tiêu đề: sắp xếp + lọc theo giá trị (kiểu Excel).
// Cách dùng:
//   const tb = useTable('nghi-phep', list, { ten: { get: (r) => E[r.employee_id]?.full_name, type: 'name' }, so: { get: (r) => r.days, type: 'num' } });
//   <table className="t" ref={tb.ref}> … <Th tb={tb} k="ten">Nhân viên</Th> … {tb.rows.map(…)}
//   tb.filtered = true khi đang lọc (dòng Tổng ghi "Tổng (đang lọc)").
// Độ rộng cột lưu theo từng bảng trên máy đang dùng (localStorage). Bấm đúp vạch = vừa nội dung.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { applyTable, distinctValues } from '../lib/table';
import { dmy, num } from '../lib/format';

const store = {
  get: (id) => { try { return JSON.parse(localStorage.getItem(`tw:${id}`)) || null; } catch { return null; } },
  set: (id, w) => { try { if (w) localStorage.setItem(`tw:${id}`, JSON.stringify(w)); else localStorage.removeItem(`tw:${id}`); } catch { /* bỏ qua */ } },
};
const headRow = (table) => table?.tHead?.rows[table.tHead.rows.length - 1];

export function useTable(id, rows, cols) {
  const [sort, setSort] = useState(null);
  const [flt, setFlt] = useState({});
  const [widths, setWidthsState] = useState(() => store.get(id));
  const ref = useRef(null);
  const view = useMemo(() => applyTable(rows, cols, sort, flt), [rows, cols, sort, flt]);
  const setWidths = (w) => { store.set(id, w); setWidthsState(w); };
  // Áp độ rộng đã lưu vào bảng (mỗi lần vẽ lại, vì bảng có thể được tạo lại)
  useLayoutEffect(() => {
    const t = ref.current; const hr = headRow(t);
    if (!t || !hr) return;
    if (!widths || widths.length !== hr.cells.length) { t.classList.remove('fixed'); t.style.width = ''; [...hr.cells].forEach((c) => { c.style.width = ''; }); return; }
    t.classList.add('fixed');
    t.style.width = `${widths.reduce((a, b) => a + b, 0)}px`;
    [...hr.cells].forEach((c, i) => { c.style.width = `${widths[i]}px`; });
  });
  return {
    id, ref, cols, rows: view, all: rows || [], sort, setSort, flt, widths, setWidths,
    filtered: Object.keys(flt).length > 0,
    setFilter: (k, set) => setFlt((f) => { const n = { ...f }; if (set) n[k] = set; else delete n[k]; return n; }),
    clearAll: () => { setFlt({}); setSort(null); },
    // Xuất Excel: đủ mọi dòng (không lọc) nhưng theo thứ tự đang sắp xếp
    order: (list) => applyTable(list, cols, sort, {}),
  };
}

const sortLabel = (type, d) => {
  if (type === 'num') return d > 0 ? 'nhỏ → lớn' : 'lớn → nhỏ';
  if (type === 'date') return d > 0 ? 'cũ → mới' : 'mới → cũ';
  return d > 0 ? 'A → Z' : 'Z → A';
};
const showVal = (v, col) => {
  if (v == null || v === '') return '(Trống)';
  if (col.fmt) return col.fmt(v);
  if (col.type === 'num') return num(v);
  if (col.type === 'date') return dmy(v);
  return String(v);
};

export function Th({ tb, k, className = '', children, ...p }) {
  const col = tb?.cols?.[k];
  const [menu, setMenu] = useState(null); // vị trí menu
  const btn = useRef(null);
  if (!col) return <th className={className} {...p}>{children}</th>;
  const sorted = tb.sort?.k === k ? tb.sort.d : 0;
  const active = !!tb.flt[k] || !!sorted;

  // ----- kéo vạch -----
  const measure = (table) => tb.widths && tb.widths.length === headRow(table).cells.length ? [...tb.widths] : [...headRow(table).cells].map((c) => c.getBoundingClientRect().width);
  const startDrag = (e) => {
    e.preventDefault(); e.stopPropagation();
    const th = e.currentTarget.parentElement; const table = th.closest('table'); const i = th.cellIndex;
    const w = measure(table); const x0 = e.clientX; const w0 = w[i];
    const hr = headRow(table);
    table.classList.add('fixed');
    hr.cells[i].classList.add('rz-on');
    const apply = () => { table.style.width = `${w.reduce((a, b) => a + b, 0)}px`; [...hr.cells].forEach((c, j) => { c.style.width = `${w[j]}px`; }); };
    apply();
    const mv = (ev) => { w[i] = Math.max(40, Math.round(w0 + ev.clientX - x0)); apply(); };
    const up = () => { document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); hr.cells[i].classList.remove('rz-on'); tb.setWidths(w); };
    document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up);
  };
  const autoFit = (e) => {
    e.preventDefault(); e.stopPropagation();
    const th = e.currentTarget.parentElement; const table = th.closest('table'); const i = th.cellIndex;
    const hr = headRow(table); const n = hr.cells.length;
    const w = measure(table);
    let max = 60;
    for (const r of [hr, ...(table.tBodies[0]?.rows || [])]) {
      if (r.cells.length !== n) continue; // bỏ dòng nhóm / dòng gộp ô
      const c = r.cells[i]; const old = c.style.width;
      max = Math.max(max, c.scrollWidth + 2);
      c.style.width = old;
    }
    w[i] = Math.min(700, max + 24);
    tb.setWidths(w);
  };

  const openMenu = (e) => {
    e.stopPropagation();
    if (menu) { setMenu(null); return; }
    const r = btn.current.getBoundingClientRect();
    setMenu({ left: Math.min(r.left, window.innerWidth - 270), top: r.bottom + 4 });
  };

  return (
    <th className={`tt-th ${className}`} aria-sort={sorted ? (sorted > 0 ? 'ascending' : 'descending') : undefined} {...p}>
      <span className="tt-label">{children}{sorted ? (sorted > 0 ? ' ↑' : ' ↓') : ''}</span>
      <button ref={btn} type="button" className={`tt-btn ${active ? 'on' : ''}`} onClick={openMenu} aria-label={`Sắp xếp / lọc cột ${typeof children === 'string' ? children : k}`} aria-expanded={!!menu}>▾</button>
      <span className="tt-rz" onMouseDown={startDrag} onDoubleClick={autoFit} onClick={(e) => e.stopPropagation()} title="Kéo để đổi độ rộng · bấm đúp: vừa nội dung" />
      {menu && createPortal(<FilterMenu tb={tb} k={k} col={col} pos={menu} label={children} onClose={() => setMenu(null)} />, document.body)}
    </th>
  );
}

function FilterMenu({ tb, k, col, pos, label, onClose }) {
  const box = useRef(null);
  const [q, setQ] = useState('');
  const vals = useMemo(() => distinctValues(tb.all, col), [tb.all, col]);
  const cur = tb.flt[k]; // Set giá trị đang hiện, null = tất cả
  const isOn = (key) => !cur || cur.has(key);
  const shown = vals.filter(([, v]) => !q || showVal(v, col).toLowerCase().includes(q.toLowerCase()));
  useEffect(() => {
    const close = (e) => { if (!box.current?.contains(e.target)) onClose(); };
    const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    document.addEventListener('mousedown', close); window.addEventListener('keydown', esc, true);
    return () => { document.removeEventListener('mousedown', close); window.removeEventListener('keydown', esc, true); };
  }, [onClose]);
  const commit = (set) => tb.setFilter(k, set.size === vals.length ? null : set);
  const toggle = (key) => { const s = new Set(cur || vals.map(([x]) => x)); if (s.has(key)) s.delete(key); else s.add(key); commit(s); };
  const allShownOn = shown.every(([x]) => isOn(x));
  const toggleShown = () => { const s = new Set(cur || vals.map(([x]) => x)); shown.forEach(([x]) => (allShownOn ? s.delete(x) : s.add(x))); commit(s); };
  const doSort = (d) => { tb.setSort(d ? { k, d } : null); onClose(); };
  return (
    <div ref={box} className="tt-menu" style={{ left: pos.left, top: pos.top }} role="dialog" aria-label={`Sắp xếp / lọc ${typeof label === 'string' ? label : ''}`}>
      <div className="tt-menu-h">{label}</div>
      <button type="button" onClick={() => doSort(1)}>Sắp xếp {sortLabel(col.type, 1)}{col.type === 'name' ? ' (theo Tên)' : ''}</button>
      <button type="button" onClick={() => doSort(-1)}>Sắp xếp {sortLabel(col.type, -1)}</button>
      {tb.sort?.k === k && <button type="button" onClick={() => doSort(0)}>Bỏ sắp xếp</button>}
      <div className="tt-menu-sep">Lọc theo giá trị</div>
      {vals.length > 8 && <input autoFocus placeholder="Tìm giá trị…" value={q} onChange={(e) => setQ(e.target.value)} />}
      <div className="tt-menu-list">
        <label className="tt-all"><input type="checkbox" checked={allShownOn} onChange={toggleShown} />(Chọn tất cả{q ? ' kết quả tìm' : ''})</label>
        {shown.map(([key, v]) => <label key={key}><input type="checkbox" checked={isOn(key)} onChange={() => toggle(key)} />{showVal(v, col)}</label>)}
        {!shown.length && <div className="sub" style={{ padding: '4px 8px' }}>Không có giá trị khớp</div>}
      </div>
      <div className="tt-menu-f">
        <button type="button" className="btn sm" onClick={() => { tb.setFilter(k, null); }} disabled={!cur}>Bỏ lọc cột này</button>
        <button type="button" className="btn sm" onClick={onClose}>Đóng</button>
      </div>
      <div className="tt-menu-f" style={{ borderTop: '1px solid var(--line2)', paddingTop: 6 }}>
        {tb.filtered && <button type="button" className="tt-link" onClick={() => { tb.clearAll(); onClose(); }}>Bỏ mọi lọc & sắp xếp</button>}
        {tb.widths && <button type="button" className="tt-link" onClick={() => { tb.setWidths(null); onClose(); }}>Đặt lại độ rộng cột</button>}
      </div>
    </div>
  );
}

// Dòng ghi chú trên bảng khi đang lọc: "Đang lọc: Phòng ban, Loại · 12 / 34 dòng · Bỏ lọc"
export function FilterNote({ tb, unit = 'dòng' }) {
  if (!tb?.filtered) return null;
  const names = Object.keys(tb.flt).map((k) => tb.cols[k]?.label || k);
  return (
    <div className="tt-note">Đang lọc{names.length ? `: ${names.join(', ')}` : ''} · {tb.rows.length} / {tb.all.length} {unit}
      <button type="button" className="tt-link" onClick={tb.clearAll}>Bỏ lọc</button></div>
  );
}
