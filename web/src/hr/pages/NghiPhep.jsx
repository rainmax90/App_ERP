// Nghỉ phép & công tác. V2.0: Sửa / Xóa đơn, phím tắt, bảng có lọc – sắp xếp – kéo cột
import { useMemo, useState } from 'react';
import { supabase, fetchAll } from '../lib/supabase';
import { LEAVE_TYPE, REQ_STATUS, dmy, num, parseNum, today } from '../lib/format';
import { effectiveParams } from '../lib/engine';
import { exportSheets } from '../lib/excel';
import { useAuth } from '../lib/auth';
import EmpPicker from '../components/EmpPicker';
import { AsyncButton, Empty, Field, Loading, Modal, PageHead, ReqBadge, notify, useLoad } from '../components/ui';
import { HK, KButton, useRowCursor } from '../components/hotkeys';
import { FilterNote, Th, useTable } from '../components/TableTools';

export default function NghiPhep() {
  const { canLeave: canHr, canLeaveDel, canLeaveApprove } = useAuth();
  const [status, setStatus] = useState('cho_duyet');
  const [year, setYear] = useState(new Date().getFullYear());
  const [q, setQ] = useState('');
  const [form, setForm] = useState(null); // {} = tạo mới, { ...đơn } = sửa

  const [d, reload] = useLoad(async () => {
    const [reqs, emps, params] = await Promise.all([
      fetchAll('leave_requests', '*', (x) => x.gte('from_date', `${year}-01-01`).lte('from_date', `${year}-12-31`).order('created_at', { ascending: false })),
      fetchAll('employees', 'id, code, full_name, status'), fetchAll('hr_params'),
    ]);
    const used = {};
    reqs.filter((r) => r.type === 'phep_nam' && r.status === 'da_duyet').forEach((r) => { used[r.employee_id] = (used[r.employee_id] || 0) + Number(r.days); });
    return { reqs, emps, E: Object.fromEntries(emps.map((e) => [e.id, e])), used, quota: effectiveParams(params, today()).PHEP_NAM ?? 12 };
  }, [year]);

  const E = d?.E || {};
  const left = (r) => (d ? d.quota - (d.used[r.employee_id] || 0) : 0);
  const cols = useMemo(() => ({
    ten: { label: 'Nhân viên', get: (r) => E[r.employee_id]?.full_name, type: 'name' },
    loai: { label: 'Loại', get: (r) => LEAVE_TYPE[r.type] },
    tu: { label: 'Từ', get: (r) => r.from_date, type: 'date' },
    den: { label: 'Đến', get: (r) => r.to_date, type: 'date' },
    so: { label: 'Số ngày', get: (r) => Number(r.days), type: 'num' },
    ly_do: { label: 'Lý do', get: (r) => r.reason },
    con: { label: 'Phép năm còn lại', get: left, type: 'num' },
    tt: { label: 'Trạng thái', get: (r) => REQ_STATUS[r.status]?.[0] },
  }), [d]); // eslint-disable-line react-hooks/exhaustive-deps
  const base = useMemo(() => (d?.reqs || []).filter((r) => (status === 'all' || r.status === status)
    && (!q || `${E[r.employee_id]?.code} ${E[r.employee_id]?.full_name}`.toLowerCase().includes(q.toLowerCase()))), [d, status, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const tb = useTable('nghi-phep', base, cols);
  const cur = useRowCursor(tb.rows);

  const decide = async (r, st) => {
    const { error } = await supabase.from('leave_requests').update({ status: st }).eq('id', r.id); // người duyệt, giờ duyệt: DB tự ghi
    if (error) throw error;
    notify(st === 'da_duyet' ? 'Đã duyệt' : 'Đã từ chối'); reload();
  };
  const del = async (r) => {
    const { error } = await supabase.from('leave_requests').delete().eq('id', r.id);
    if (error) throw error;
    notify(r.status === 'da_duyet' ? 'Đã xóa đơn. Vào Chấm công bấm "Cập nhật phép & công tác từ đơn" để cập nhật lại số ngày.' : 'Đã xóa đơn'); reload();
  };
  const canEdit = (r) => r.status !== 'da_duyet'; // đơn đã duyệt: không sửa, chỉ xóa
  const delAsk = (r) => `Xóa đơn ${LEAVE_TYPE[r.type]} ${dmy(r.from_date)} – ${dmy(r.to_date)} của ${E[r.employee_id]?.full_name}?`
    + (r.status === 'da_duyet' ? '\n\nĐơn ĐÃ DUYỆT: sau khi xóa, vào Chấm công bấm "Cập nhật phép & công tác từ đơn".' : '');

  if (!d) return <Loading />;
  const total = tb.rows.reduce((a, r) => a + Number(r.days || 0), 0);
  return (
    <>
      <PageHead sub={`Phép năm tiêu chuẩn: ${d.quota} ngày (sửa ở Danh mục nhân sự › Tham số). Đơn đã duyệt dùng để đối chiếu khi lập bảng chấm công.`} title="Nghỉ phép & công tác">
        <button className="btn" onClick={() => exportSheets(`NghiPhep_${year}.xlsx`, [{ name: 'Nghi phep', headers: ['Mã NV', 'Họ tên', 'Loại', 'Từ ngày', 'Đến ngày', 'Số ngày', 'Lý do', 'Trạng thái'], rows: tb.order(d.reqs).map((r) => [E[r.employee_id]?.code, E[r.employee_id]?.full_name, LEAVE_TYPE[r.type], dmy(r.from_date), dmy(r.to_date), Number(r.days), r.reason || '', r.status]) }])}>Xuất Excel</button>
        {canHr && <KButton className="btn primary" hotkey={HK.create} onClick={() => setForm({})}>Tạo đơn thay nhân viên</KButton>}
      </PageHead>
      <div className="row">
        <input data-filter value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm theo mã, tên…" aria-label="Tìm nhân viên" style={{ width: 240 }} />
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Trạng thái"><option value="cho_duyet">Chờ duyệt</option><option value="da_duyet">Đã duyệt</option><option value="tu_choi">Từ chối</option><option value="all">Tất cả</option></select>
        <input type="number" value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="Năm" style={{ width: 100 }} />
      </div>
      <div className="card flush">
        <FilterNote tb={tb} unit="đơn" />
        {!base.length ? <Empty /> : (
          <div className="scroll">
            <table className="t" ref={tb.ref}>
              <thead><tr><Th tb={tb} k="ten">Nhân viên</Th><Th tb={tb} k="loai">Loại</Th><Th tb={tb} k="tu">Từ</Th><Th tb={tb} k="den">Đến</Th><Th tb={tb} k="so" className="n">Số ngày</Th><Th tb={tb} k="ly_do">Lý do</Th><Th tb={tb} k="con" className="n">Phép năm còn lại</Th><Th tb={tb} k="tt">Trạng thái</Th>{(canHr || canLeaveDel || canLeaveApprove) && <th>Thao tác</th>}</tr></thead>
              <tbody>
                {tb.rows.map((r, i) => {
                  const on = cur.is(i); const hk = (k) => (on ? k : undefined);
                  return (
                    <tr key={r.id} className={cur.cls(i)} onMouseDown={() => cur.set(i)}>
                      <td><b>{E[r.employee_id]?.full_name}</b> <span className="sub">{E[r.employee_id]?.code}</span></td>
                      <td>{LEAVE_TYPE[r.type]}</td><td>{dmy(r.from_date)}</td><td>{dmy(r.to_date)}</td><td className="n">{num(r.days)}</td>
                      <td style={{ whiteSpace: 'normal' }}>{r.reason}</td><td className="n">{num(left(r))}</td><td><ReqBadge status={r.status} /></td>
                      {(canHr || canLeaveDel || canLeaveApprove) && (
                        <td className="row" style={{ flexWrap: 'nowrap' }}>
                          {canHr && canEdit(r) && <KButton className="btn sm" hotkey={hk(HK.edit)} onClick={() => setForm({ ...r })}>Sửa</KButton>}
                          {canLeaveDel && <AsyncButton className="btn sm danger" hotkey={hk(HK.del)} confirm={delAsk(r)} onClick={() => del(r)}>Xóa</AsyncButton>}
                          {canLeaveApprove && r.status === 'cho_duyet' && <>
                            <AsyncButton className="btn sm" hotkey={hk(HK.approve)} onClick={() => decide(r, 'da_duyet')}>Duyệt</AsyncButton>
                            <AsyncButton className="btn sm" hotkey={hk(HK.reject)} onClick={() => decide(r, 'tu_choi')}>Từ chối</AsyncButton>
                          </>}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot><tr><td colSpan={4}>{tb.filtered || q ? `Tổng (đang lọc) · ${tb.rows.length} / ${(d.reqs.filter((r) => status === 'all' || r.status === status)).length} đơn` : `Tổng · ${tb.rows.length} đơn`}</td><td className="n">{num(total)}</td><td colSpan={(canHr || canLeaveDel || canLeaveApprove) ? 4 : 3} /></tr></tfoot>
            </table>
          </div>
        )}
      </div>
      <div className="sub">↑ ↓ chọn dòng · F2 Sửa · F8 Xóa · F10 Duyệt · F7 Từ chối · F4 Tạo đơn · F5 Tìm · bấm ▾ ở tiêu đề để sắp xếp / lọc, kéo vạch giữa tiêu đề để đổi độ rộng cột</div>
      {form && <LeaveForm emps={d.emps} row={form.id ? form : null} onClose={() => setForm(null)} onSaved={() => { setForm(null); reload(); }} />}
    </>
  );
}

// Form đơn – dùng chung cho Nhân sự (chọn nhân viên, tạo / sửa) và Cổng nhân viên (empId cố định, chỉ tạo)
// V2.0: row = đơn đang sửa (chờ duyệt / từ chối). Sửa đơn bị từ chối = gửi lại → về Chờ duyệt.
export function LeaveForm({ emps, empId, row, onClose, onSaved }) {
  const [f, setF] = useState(row
    ? { employee_id: row.employee_id, type: row.type, from_date: row.from_date, to_date: row.to_date, days: row.days, reason: row.reason || '' }
    : { employee_id: empId || '', type: 'phep_nam', from_date: today(), to_date: today(), days: 1, reason: '' });
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => {
    if (!f.employee_id) throw new Error('Chọn nhân viên');
    if (f.to_date < f.from_date) throw new Error('Ngày kết thúc trước ngày bắt đầu');
    const days = parseNum(f.days);
    if (!(days >= 0)) throw new Error('Nhập số ngày');
    const { error } = row
      ? await supabase.from('leave_requests').update({ ...f, days, status: 'cho_duyet', decided_by: null, decided_at: null }).eq('id', row.id)
      : await supabase.from('leave_requests').insert({ ...f, days, status: 'cho_duyet' });
    if (error) throw error;
    notify(row ? (row.status === 'tu_choi' ? 'Đã sửa và gửi lại đơn (Chờ duyệt)' : 'Đã lưu đơn') : 'Đã gửi đơn'); onSaved();
  };
  return (
    <Modal title={row ? 'Sửa đơn nghỉ phép / công tác' : 'Đơn nghỉ phép / công tác'} onClose={onClose}
      footer={row ? <AsyncButton className="btn primary" hotkey={HK.save} onClick={save}>Lưu</AsyncButton> : <AsyncButton className="btn primary" hotkey={HK.send} onClick={save}>Gửi đơn</AsyncButton>}>
      {!empId && <Field label="Nhân viên"><EmpPicker emps={emps} value={f.employee_id} onChange={(v) => set('employee_id', v)} /></Field>}
      {row?.status === 'tu_choi' && <div className="note warn">Đơn đang ở trạng thái Từ chối. Lưu sẽ gửi lại đơn về Chờ duyệt.</div>}
      <div className="form-grid">
        <Field label="Loại"><select value={f.type} onChange={(e) => set('type', e.target.value)}>{Object.entries(LEAVE_TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Từ ngày"><input type="date" value={f.from_date} onChange={(e) => set('from_date', e.target.value)} /></Field>
        <Field label="Đến ngày"><input type="date" value={f.to_date} onChange={(e) => set('to_date', e.target.value)} /></Field>
        <Field label="Số ngày (có thể 0,5)"><input value={f.days} onChange={(e) => set('days', e.target.value)} /></Field>
      </div>
      <Field label="Lý do"><textarea value={f.reason} onChange={(e) => set('reason', e.target.value)} /></Field>
    </Modal>
  );
}
