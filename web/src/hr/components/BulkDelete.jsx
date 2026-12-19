// Chọn nhiều dòng & xóa dữ liệu (V1.6) – dùng chung cho Chấm công, Thưởng, Tạm ứng, Khoản nhập tay, Bảng lương
import { useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { AsyncButton, Modal } from './ui';
import { HK } from './hotkeys';

// Bộ chọn dòng: const sel = useSelection(); sel.has(id), sel.toggle(id), sel.setAll(ids, on), sel.clear()
export function useSelection() {
  const [ids, setIds] = useState(() => new Set());
  return {
    ids, size: ids.size, list: [...ids],
    has: (id) => ids.has(id),
    toggle: (id) => setIds((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; }),
    setAll: (list, on) => setIds((s) => { const n = new Set(s); list.forEach((id) => (on ? n.add(id) : n.delete(id))); return n; }),
    clear: () => setIds(new Set()),
  };
}

// Ô tick "chọn tất cả" ở đầu bảng (theo danh sách đang hiện)
export function SelectAll({ sel, ids }) {
  const ref = useRef(null);
  const on = ids.filter((id) => sel.has(id)).length;
  useEffect(() => { if (ref.current) ref.current.indeterminate = on > 0 && on < ids.length; }, [on, ids.length]);
  return <input ref={ref} type="checkbox" aria-label="Chọn tất cả" checked={!!ids.length && on === ids.length} disabled={!ids.length} onChange={(e) => sel.setAll(ids, e.target.checked)} />;
}

// Ô tick của 1 dòng (không làm mở/đóng dòng khi bấm)
export function SelectBox({ sel, id, label, disabled, title }) {
  return (
    <input type="checkbox" aria-label={label} title={title} disabled={disabled} checked={sel.has(id)}
      onClick={(e) => e.stopPropagation()} onChange={() => sel.toggle(id)} />
  );
}

// Thanh "Đã chọn N" + các nút xóa. actions: [{ label, onClick, confirm }]
export function SelectBar({ sel, unit = 'người', actions }) {
  if (!sel.size) return null;
  return (
    <div className="selbar" role="region" aria-label="Thao tác với dòng đã chọn">
      <b>Đã chọn {sel.size} {unit}</b>
      {/* V2.0: F8 = nút xóa đầu tiên của thanh (ưu tiên hơn nút Xóa của dòng đang chọn) */}
      {actions.map((a, i) => <AsyncButton key={a.label} className="btn sm danger" onClick={a.onClick} confirm={a.confirm} hotkey={i === 0 ? HK.del : undefined} prio={1}>{a.label}</AsyncButton>)}
      <button className="btn sm" onClick={sel.clear}>Bỏ chọn</button>
    </div>
  );
}

// Nút "Xóa dữ liệu kỳ ▾" mở danh sách lựa chọn. items: [{ label, sub, onClick }]
export function DeleteMenu({ label = 'Xóa dữ liệu kỳ', items }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  return (
    <div className="delmenu" ref={ref}>
      <button className="btn sm danger" onClick={() => setOpen(!open)} aria-expanded={open}>{label} ▾</button>
      {open && (
        <div className="delmenu-list" role="menu">
          {items.map((it) => (
            <button key={it.label} role="menuitem" onClick={() => { setOpen(false); it.onClick(); }}>
              {it.label}{it.sub && <span className="sub">{it.sub}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// Hộp xác nhận xóa: phải gõ đúng `typeText` (vd. "12/2026") mới bấm được
export function ConfirmDelete({ title, children, typeText, button = 'Xóa', onConfirm, onClose, warn = 'Không hoàn tác được.' }) {
  const [txt, setTxt] = useState('');
  const ok = !typeText || txt.trim() === typeText;
  const run = async () => { if (!ok) throw new Error(`Gõ đúng "${typeText}" để xác nhận`); await onConfirm(); onClose(); };
  return (
    <Modal title={title} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Hủy</button><AsyncButton className="btn danger-fill" onClick={run} disabled={!ok}>{button}</AsyncButton></>}>
      <div className="note warn" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {children}
        {warn && <div>{warn}</div>}
      </div>
      {typeText && (
        <label className="field">Gõ <b style={{ color: 'var(--text)' }}>{typeText}</b> để xác nhận
          <input value={txt} onChange={(e) => setTxt(e.target.value)} placeholder={typeText} autoFocus />
        </label>
      )}
    </Modal>
  );
}

// ----- Xóa / sửa theo lô trên database (mỗi lần 100 mã để URL không quá dài) -----
const run = async (q) => { const { error } = await q; if (error) throw error; };

// Xóa các dòng của bảng trong kỳ; ids = null nghĩa là cả kỳ
export async function deleteRows(table, { periodId, col = 'employee_id', ids = null, extra = (q) => q }) {
  const base = () => { let q = supabase.from(table).delete(); if (periodId != null) q = q.eq('period_id', periodId); return extra(q); };
  if (!ids) return run(base());
  for (let i = 0; i < ids.length; i += 100) await run(base().in(col, ids.slice(i, i + 100)));
  return undefined;
}

// Sửa các dòng của bảng trong kỳ; ids = null nghĩa là cả kỳ
export async function updateRows(table, values, { periodId, col = 'employee_id', ids = null }) {
  const base = () => supabase.from(table).update(values).eq('period_id', periodId);
  if (!ids) return run(base());
  for (let i = 0; i < ids.length; i += 100) await run(base().in(col, ids.slice(i, i + 100)));
  return undefined;
}


