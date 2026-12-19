// Chọn kỳ công + khóa / mở kỳ (chuyển từ HRM; đợt lương sau sẽ thêm bước Kế toán kiểm tra, Giám đốc duyệt)
import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import { defaultStdDays } from '../lib/engine';
import { periodLabel } from '../lib/format';
import { useAuth } from '../lib/auth';
import { AsyncButton, Field, Modal, PeriodBadge, notify, notifyError } from './ui';
import { ConfirmDelete } from './BulkDelete';
import { HK } from './hotkeys';

const Ctx = createContext(null);

export function PeriodProvider({ children }) {
  const [periods, setPeriods] = useState([]);
  const [periodId, setPeriodIdState] = useState(() => Number(localStorage.getItem('hrPeriodId')) || null);
  const reload = useCallback(async () => {
    const { data, error } = await supabase.from('hr_periods').select('*').order('year', { ascending: false }).order('month', { ascending: false });
    if (error) return notifyError(error);
    setPeriods(data);
    setPeriodIdState((cur) => (data.some((p) => p.id === cur) ? cur : data[0]?.id ?? null));
  }, []);
  useEffect(() => { reload(); }, [reload]);
  const setPeriodId = (id) => { localStorage.setItem('hrPeriodId', id); setPeriodIdState(id); };
  const period = periods.find((p) => p.id === periodId) || null;
  return <Ctx.Provider value={{ periods, period, setPeriodId, reload }}>{children}</Ctx.Provider>;
}

export const usePeriod = () => useContext(Ctx);

const FLOW = ['nhap', 'khoa'];
const STEP_NAME = ['Nhập chấm công & tăng ca', 'Khóa kỳ (chốt công)'];

export function PeriodSteps({ status }) {
  const idx = FLOW.indexOf(status);
  return (
    <div className="steps">
      {STEP_NAME.map((n, i) => (
        <div key={n} className={i < idx || status === 'khoa' ? 'done' : i === idx ? 'now' : ''}>
          <div style={{ fontSize: 12, fontWeight: 600 }}>Bước {i + 1}</div>{n}
        </div>
      ))}
    </div>
  );
}

// Thanh chọn kỳ: hiện ở đầu các màn hình theo kỳ
export function PeriodBar({ showFlow = true }) {
  const { periods, period, setPeriodId, reload } = usePeriod();
  const { canTs, canTsDel, canTsApprove } = useAuth();
  const [creating, setCreating] = useState(false);
  const [editStd, setEditStd] = useState(false); // V2.0: sửa công định mức
  const [delPeriod, setDelPeriod] = useState(false); // V2.0: xóa kỳ (Quản trị, kỳ đang nhập liệu)

  const move = async (to) => {
    const { error } = await supabase.rpc('set_hr_period_status', { p_period: period.id, p_status: to });
    if (error) throw error;
    notify(to === 'khoa' ? 'Đã khóa kỳ công' : 'Đã mở lại kỳ công');
    reload();
  };

  const st = period?.status;
  const actions = [];
  // Tích Duyệt ở Chấm công: khóa kỳ (F10) / mở lại (F7)
  if (st === 'nhap' && canTsApprove) actions.push(['khoa', 'Khóa kỳ (chốt công)', 'primary', HK.approve]);
  if (st === 'khoa' && canTsApprove) actions.push(['nhap', 'Mở lại kỳ', '', HK.reject]);

  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div className="row">
          <Field label="Kỳ công">
            <select value={period?.id || ''} onChange={(e) => setPeriodId(Number(e.target.value))}>
              {periods.length === 0 && <option value="">Chưa có kỳ</option>}
              {periods.map((p) => <option key={p.id} value={p.id}>Tháng {periodLabel(p)}</option>)}
            </select>
          </Field>
          {period && <div className="sub" style={{ marginTop: 18 }}>Công định mức <b>{period.std_days}</b> · <PeriodBadge status={st} /></div>}
        </div>
        <div className="row">
          {period && actions.map(([to, label, cls, key]) => (
            <AsyncButton key={to} className={`btn ${cls || ''}`} hotkey={key} onClick={() => move(to)}
              confirm={to === 'khoa' ? 'Khóa kỳ: chấm công & tăng ca của kỳ sẽ không sửa được nữa (mở lại được). Tiếp tục?' : undefined}>{label}</AsyncButton>
          ))}
          {canTs && st === 'nhap' && <button className="btn" onClick={() => setEditStd(true)}>Sửa công định mức</button>}
          {canTsDel && st === 'nhap' && <button className="btn danger" onClick={() => setDelPeriod(true)}>Xóa kỳ</button>}
          {canTs && <button className="btn" onClick={() => setCreating(true)}>Tạo kỳ mới</button>}
        </div>
      </div>
      {showFlow && period && <PeriodSteps status={st} />}
      {editStd && <EditStd period={period} onClose={() => setEditStd(false)} onDone={async () => { await reload(); setEditStd(false); }} />}
      {delPeriod && (
        <ConfirmDelete title={`Xóa kỳ công ${periodLabel(period)}?`} typeText={periodLabel(period)} button="Xóa kỳ"
          onClose={() => setDelPeriod(false)}
          onConfirm={async () => {
            const { error } = await supabase.from('hr_periods').delete().eq('id', period.id);
            if (error) throw error;
            notify(`Đã xóa kỳ ${periodLabel(period)}`); await reload();
          }}>
          <div>Xóa kỳ <b>{periodLabel(period)}</b> cùng <b>toàn bộ dữ liệu của kỳ</b>: chấm công, tăng ca, chi tiết từng ngày.</div>
        </ConfirmDelete>
      )}
      {creating && <NewPeriod onClose={() => setCreating(false)} onDone={async (id) => { await reload(); setPeriodId(id); setCreating(false); }} />}
    </div>
  );
}

// V2.0: sửa công định mức của kỳ đang nhập liệu
function EditStd({ period, onClose, onDone }) {
  const [std, setStd] = useState(period.std_days);
  const save = async () => {
    if (!(Number(std) > 0)) throw new Error('Nhập công định mức');
    const { error } = await supabase.from('hr_periods').update({ std_days: Number(std) }).eq('id', period.id);
    if (error) throw error;
    notify('Đã sửa công định mức'); onDone();
  };
  return (
    <Modal title={`Sửa công định mức · kỳ ${periodLabel(period)}`} onClose={onClose} footer={<AsyncButton className="btn primary" hotkey={HK.save} onClick={save}>Lưu</AsyncButton>}>
      <Field label="Công định mức (số ngày)"><input type="number" step="0.5" value={std} onChange={(e) => setStd(e.target.value)} autoFocus /></Field>
      <div className="sub">Gợi ý theo lịch: {defaultStdDays(period.year, period.month)} ngày.</div>
    </Modal>
  );
}

function NewPeriod({ onClose, onDone }) {
  const now = new Date();
  const [y, setY] = useState(now.getFullYear());
  const [m, setM] = useState(now.getMonth() + 1);
  const [std, setStd] = useState(defaultStdDays(now.getFullYear(), now.getMonth() + 1));
  const upd = (yy, mm) => { setY(yy); setM(mm); setStd(defaultStdDays(yy, mm)); };
  const save = async () => {
    const { data, error } = await supabase.from('hr_periods').insert({ year: y, month: m, std_days: std }).select().single();
    if (error) throw new Error(error.code === '23505' ? 'Kỳ này đã tồn tại' : error.message);
    notify('Đã tạo kỳ công');
    onDone(data.id);
  };
  return (
    <Modal title="Tạo kỳ công mới" onClose={onClose} footer={<AsyncButton className="btn primary" hotkey={HK.save} onClick={save}>Tạo kỳ</AsyncButton>}>
      <div className="form-grid">
        <Field label="Tháng"><select value={m} onChange={(e) => upd(y, Number(e.target.value))}>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select></Field>
        <Field label="Năm"><input type="number" value={y} onChange={(e) => upd(Number(e.target.value), m)} /></Field>
        <Field label="Công định mức (số ngày − 4, sửa được)"><input type="number" step="0.5" value={std} onChange={(e) => setStd(Number(e.target.value))} /></Field>
      </div>
    </Modal>
  );
}
