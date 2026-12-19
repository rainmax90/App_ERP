// Của tôi: ai có tài khoản ERP nối với hồ sơ nhân viên thì xem hồ sơ của mình và tự gửi đơn nghỉ phép / công tác
// (thay Cổng nhân viên của HRM; phiếu lương của tôi làm ở đợt lương)
import { useMemo, useState } from 'react';
import { supabase, fetchAll } from '../lib/supabase';
import { EMP_STATUS, LEAVE_TYPE, dmy, maskCccd, num, today } from '../lib/format';
import { effectiveParams } from '../lib/engine';
import { AsyncButton, Empty, Loading, PageHead, ReqBadge, notify, useLoad } from '../components/ui';
import { HK, KButton, useRowCursor } from '../components/hotkeys';
import { LeaveForm } from './NghiPhep';

export default function CuaToi() {
  const [form, setForm] = useState(null);
  const year = new Date().getFullYear();
  const [d, reload] = useLoad(async () => {
    const { data: u } = await supabase.auth.getUser();
    const { data: emp, error } = await supabase.from('employees').select('*, departments(name), positions(name)').eq('user_id', u.user.id).maybeSingle();
    if (error) throw error;
    if (!emp) return { emp: null };
    const [priv, reqs, params] = await Promise.all([
      supabase.from('employee_private').select('cccd, bank_name, bank_account').eq('employee_id', emp.id).maybeSingle(),
      fetchAll('leave_requests', '*', (x) => x.eq('employee_id', emp.id).order('from_date', { ascending: false })),
      fetchAll('hr_params'),
    ]);
    const used = reqs.filter((r) => r.type === 'phep_nam' && r.status === 'da_duyet' && r.from_date.startsWith(String(year))).reduce((s, r) => s + Number(r.days), 0);
    return { emp, priv: priv.data, reqs, used, quota: effectiveParams(params, today()).PHEP_NAM ?? 12 };
  });
  const rows = useMemo(() => d?.reqs || [], [d]);
  const cur = useRowCursor(rows);

  if (!d) return <Loading />;
  if (!d.emp) return (
    <>
      <PageHead title="Của tôi" />
      <div className="note warn">Tài khoản của bạn chưa được nối với hồ sơ nhân viên. Nhờ phòng Nhân sự mở Hồ sơ nhân viên › tab "Tài khoản ERP" để nối.</div>
    </>
  );
  const e = d.emp;
  const del = async (r) => {
    const { error } = await supabase.from('leave_requests').delete().eq('id', r.id);
    if (error) throw error;
    notify('Đã rút đơn'); reload();
  };
  return (
    <>
      <PageHead sub={`${e.code} · ${e.departments?.name || ''}${e.positions?.name ? ` · ${e.positions.name}` : ''}`} title={e.full_name}>
        <KButton className="btn primary" hotkey={HK.create} onClick={() => setForm({})}>Gửi đơn nghỉ phép / công tác</KButton>
      </PageHead>
      <div className="grid4">
        <div className="card kpi"><div className="sub">Phép năm {year} còn lại</div><div className="v">{num(d.quota - d.used)} / {num(d.quota)}</div></div>
        <div className="card kpi"><div className="sub">Đơn chờ duyệt</div><div className="v">{rows.filter((r) => r.status === 'cho_duyet').length}</div></div>
        <div className="card kpi"><div className="sub">Trạng thái</div><div className="v" style={{ fontSize: 18 }}>{EMP_STATUS[e.status]}</div></div>
        <div className="card kpi"><div className="sub">Ngày vào làm</div><div className="v" style={{ fontSize: 18 }}>{dmy(e.join_date) || '—'}</div></div>
      </div>
      <div className="cols">
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <h2>Thông tin của tôi</h2>
          <div className="kv"><span>Ngày sinh</span><b>{dmy(e.birth_date)}</b></div>
          <div className="kv"><span>Điện thoại</span><b>{e.phone}</b></div>
          <div className="kv"><span>Email</span><b>{e.email}</b></div>
          <div className="kv"><span>Số CCCD</span><b>{maskCccd(d.priv?.cccd)}</b></div>
          <div className="kv"><span>Ngân hàng</span><b>{d.priv?.bank_name} {d.priv?.bank_account ? `· ${d.priv.bank_account}` : ''}</b></div>
          <div className="kv"><span>Mã số BHXH</span><b>{e.bhxh_no}</b></div>
          <div className="kv"><span>Mã số thuế</span><b>{e.tax_code}</b></div>
          <div className="sub">Thông tin sai: báo phòng Nhân sự sửa.</div>
        </div>
      </div>
      <div className="card flush">
        <div className="row" style={{ padding: '12px 14px' }}><h2 style={{ margin: 0 }}>Đơn của tôi</h2></div>
        {!rows.length ? <Empty>Chưa có đơn</Empty> : (
          <div className="scroll">
            <table className="t">
              <thead><tr><th>Loại</th><th>Từ</th><th>Đến</th><th className="n">Số ngày</th><th>Lý do</th><th>Trạng thái</th><th /></tr></thead>
              <tbody>{rows.map((r, i) => {
                const on = cur.is(i); const hk = (k) => (on ? k : undefined);
                return (
                  <tr key={r.id} className={cur.cls(i)} onMouseDown={() => cur.set(i)}>
                    <td>{LEAVE_TYPE[r.type]}</td><td>{dmy(r.from_date)}</td><td>{dmy(r.to_date)}</td><td className="n">{num(r.days)}</td>
                    <td style={{ whiteSpace: 'normal' }}>{r.reason}</td><td><ReqBadge status={r.status} /></td>
                    <td className="row" style={{ flexWrap: 'nowrap' }}>
                      {r.status !== 'da_duyet' && <KButton className="btn sm" hotkey={hk(HK.edit)} onClick={() => setForm({ ...r })}>{r.status === 'tu_choi' ? 'Sửa & gửi lại' : 'Sửa'}</KButton>}
                      {r.status === 'cho_duyet' && <AsyncButton className="btn sm danger" hotkey={hk(HK.del)} confirm="Rút đơn này?" onClick={() => del(r)}>Rút đơn</AsyncButton>}
                    </td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
        )}
      </div>
      <div className="sub">F4 Gửi đơn · ↑ ↓ chọn dòng · F2 Sửa · F8 Rút đơn (chỉ đơn chờ duyệt)</div>
      {form && <LeaveForm empId={e.id} row={form.id ? form : null} onClose={() => setForm(null)} onSaved={() => { setForm(null); reload(); }} />}
    </>
  );
}
