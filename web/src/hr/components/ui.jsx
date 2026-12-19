// Các thành phần giao diện dùng chung
import { useEffect, useRef, useState } from 'react';
import { PERIOD_STATUS, REQ_STATUS } from '../lib/format';
import { Kbd, ScopeCtx, useHotkey, useModalScope } from './hotkeys';

// ----- Thông báo nhỏ góc màn hình -----
const listeners = new Set();
export function notify(msg, type = 'ok') { listeners.forEach((fn) => fn({ msg, type, id: Math.random() })); }
export const notifyError = (e) => notify(e?.message || String(e), 'err');

export function Toasts() {
  const [items, setItems] = useState([]);
  useEffect(() => {
    const fn = (t) => {
      setItems((x) => [...x, t]);
      setTimeout(() => setItems((x) => x.filter((i) => i.id !== t.id)), t.type === 'err' ? 8000 : 3500);
    };
    listeners.add(fn);
    return () => listeners.delete(fn);
  }, []);
  return <div className="toast" role="status">{items.map((t) => <div key={t.id} className={t.type}>{t.msg}</div>)}</div>;
}

export function PageHead({ sub, title, children }) {
  return (
    <div className="page-head">
      <div>{sub && <div className="sub">{sub}</div>}<h1>{title}</h1></div>
      <div className="row">{children}</div>
    </div>
  );
}

export function Badge({ kind, children }) { return <span className={`badge ${kind || ''}`}>{children}</span>; }
export function PeriodBadge({ status }) { const [t, k] = PERIOD_STATUS[status] || [status, '']; return <Badge kind={k}>{t}</Badge>; }
export function ReqBadge({ status }) { const [t, k] = REQ_STATUS[status] || [status, '']; return <Badge kind={k}>{t}</Badge>; }

export function Field({ label, children }) { return <label className="field">{label}{children}</label>; }

// V2.0: mỗi hộp là 1 phạm vi phím tắt riêng (chỉ phím của hộp trên cùng có tác dụng), Esc = Đóng
export function Modal({ title, onClose, children, footer }) {
  const scope = useModalScope(onClose);
  return (
    <ScopeCtx.Provider value={scope}>
      <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <div className="modal" role="dialog" aria-label={title}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h2 style={{ margin: 0 }}>{title}</h2>
            <button className="btn sm" onClick={onClose} aria-label="Đóng">Đóng<Kbd k="Esc" /></button>
          </div>
          {children}
          {footer && <div className="row" style={{ justifyContent: 'flex-end' }}>{footer}</div>}
        </div>
      </div>
    </ScopeCtx.Provider>
  );
}

export function Empty({ children = 'Chưa có dữ liệu' }) {
  return <div className="sub" style={{ padding: 20, textAlign: 'center' }}>{children}</div>;
}

export function Loading() { return <div className="sub" style={{ padding: 20 }}>Đang tải…</div>; }

// Nút bấm có trạng thái "đang xử lý" và bắt lỗi chung. V2.0: hotkey="F2"… gắn phím tắt + hiện nhãn phím
export function AsyncButton({ onClick, children, className = 'btn', disabled, confirm: ask, hotkey, prio, title }) {
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);
  useHotkey(hotkey, ref, prio);
  const run = async () => {
    // eslint-disable-next-line no-alert
    if (ask && !window.confirm(ask)) return;
    setBusy(true);
    try { await onClick(); } catch (e) { notifyError(e); } finally { setBusy(false); }
  };
  return <button ref={ref} className={className} onClick={run} disabled={busy || disabled} title={title}>{busy ? 'Đang xử lý…' : <>{children}<Kbd k={hotkey} /></>}</button>;
}

// Chọn file (dùng cho nhập Excel / tải ảnh)
export function FileButton({ accept, onFile, children, className = 'btn' }) {
  return (
    <label className={className} style={{ cursor: 'pointer' }}>
      {children}
      <input type="file" accept={accept} style={{ display: 'none' }}
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f); }} />
    </label>
  );
}

// Hook tải dữ liệu đơn giản: const [data, reload, loading] = useLoad(fn, deps)
export function useLoad(fn, deps = []) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setLoading(true);
    fn().then((d) => live && setData(d)).catch(notifyError).finally(() => live && setLoading(false));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return [data, () => setTick((t) => t + 1), loading];
}
