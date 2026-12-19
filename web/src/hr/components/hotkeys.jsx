// V2.0: Phím tắt dùng chung toàn app.
// - Bảng phím ở 1 chỗ duy nhất (HK) – muốn đổi phím chỉ sửa ở đây, nhãn trên nút tự đổi theo.
// - Nút có hotkey tự đăng ký; khi đang mở hộp (Modal) chỉ phím của hộp trên cùng có tác dụng.
// - useRowCursor: dòng đang chọn trong bảng, đổi bằng chuột hoặc ↑ / ↓.
import { createContext, forwardRef, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';

export const HK = { view: 'F1', edit: 'F2', save: 'F3', create: 'F4', filter: 'F5', reject: 'F7', del: 'F8', send: 'F9', approve: 'F10' };
const KEYS = new Set([...Object.values(HK), 'Escape']);

const entries = []; // { key, ref | fn, scope, prio, seq }
const scopes = ['page']; // ngăn xếp hộp đang mở
let seq = 0;
export const ScopeCtx = createContext('page');
export const modalOpen = () => scopes.length > 1;

const usable = (el) => el && el.isConnected && !el.disabled && el.getClientRects().length > 0;

function onKey(e) {
  if (!KEYS.has(e.key) || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
  if (!document.querySelector('.hrm')) return; // ERP: chỉ chạy trên màn hình Nhân sự, màn hình khác dùng phím tắt của ERP
  const top = scopes[scopes.length - 1];
  const list = entries.filter((x) => x.key === e.key && x.scope === top && (x.fn || usable(x.ref.current)));
  if (e.key === 'Escape' && !list.length) return; // Esc không có việc gì thì để trình duyệt xử lý
  e.preventDefault(); // chặn F1 trợ giúp, F3 tìm, F5 tải lại, F10 menu… của trình duyệt
  e.stopPropagation();
  if (e.repeat) return;
  if (!list.length) {
    // F5 = Lọc: không nút nào đăng ký thì đưa con trỏ vào ô tìm/lọc của trang (input có data-filter)
    if (e.key === HK.filter && top === 'page') { const f = document.querySelector('input[data-filter]'); f?.focus(); f?.select?.(); }
    return;
  }
  list.sort((a, b) => b.prio - a.prio || b.seq - a.seq);
  const x = list[0];
  if (x.fn) x.fn(e); else x.ref.current.click();
}
if (typeof window !== 'undefined' && !window.__hkBound) { window.__hkBound = true; window.addEventListener('keydown', onKey, true); }

function addEntry(ent) { entries.push(ent); return () => { const i = entries.indexOf(ent); if (i >= 0) entries.splice(i, 1); }; }

// target: ref của nút (bấm nút) hoặc hàm. prio cao hơn thắng (vd. thanh "đã chọn N" thắng nút Xóa của dòng)
export function useHotkey(key, target, prio = 0) {
  const scope = useContext(ScopeCtx);
  const fn = useRef(target); fn.current = target;
  useEffect(() => {
    if (!key || !target) return undefined;
    const isRef = typeof target === 'object' && 'current' in target;
    return addEntry(isRef ? { key, ref: target, scope, prio, seq: ++seq } : { key, fn: (e) => fn.current(e), scope, prio, seq: ++seq });
  }, [key, scope, prio, !!target]); // eslint-disable-line react-hooks/exhaustive-deps
}

// Dùng trong Modal: mở 1 phạm vi phím mới, Esc = đóng
export function useModalScope(onClose) {
  const [id] = useState(() => `m${++seq}`);
  const close = useRef(onClose); close.current = onClose;
  useLayoutEffect(() => {
    scopes.push(id);
    const off = addEntry({ key: 'Escape', fn: () => close.current?.(), scope: id, prio: -1, seq: ++seq });
    return () => { off(); const i = scopes.lastIndexOf(id); if (i >= 0) scopes.splice(i, 1); };
  }, [id]);
  return id;
}

export function Kbd({ k }) { return k ? <kbd className="hk">{k}</kbd> : null; }

// Nút thường có phím tắt (nút xử lý lâu dùng AsyncButton hotkey=...)
export const KButton = forwardRef(function KButton({ hotkey, prio, children, className = 'btn', ...p }, outer) {
  const own = useRef(null);
  const ref = outer || own;
  useHotkey(hotkey, ref, prio);
  return <button ref={ref} className={className} {...p}>{children}<Kbd k={hotkey} /></button>;
});

// Dòng đang chọn: const cur = useRowCursor(rows, { onView }); <tr className={cur.cls(i)} onMouseDown={() => cur.set(i)}>
// ↑ / ↓ đổi dòng (khi không gõ trong ô nhập và không mở hộp). onView: hàm chạy khi bấm F1 (Xem).
export function useRowCursor(rows, { onView } = {}) {
  const [cur, setCur] = useState(0);
  const n = rows?.length || 0;
  const c = n ? Math.min(cur, n - 1) : -1;
  useEffect(() => {
    const h = (e) => {
      if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || modalOpen() || !n) return;
      if (e.target.closest?.('input, textarea, select, [contenteditable="true"], .tt-menu')) return;
      e.preventDefault();
      setCur((x) => { const v = Math.min(x, n - 1); return e.key === 'ArrowDown' ? Math.min(n - 1, v + 1) : Math.max(0, v - 1); });
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [n]);
  useEffect(() => { if (c >= 0) document.querySelector('tr.cur')?.scrollIntoView({ block: 'nearest' }); }, [c]);
  useHotkey(HK.view, onView && c >= 0 ? () => onView(rows[c], c) : null);
  return { cur: c, row: c >= 0 ? rows[c] : null, is: (i) => i === c, set: setCur, cls: (i) => (i === c ? 'cur' : '') };
}
