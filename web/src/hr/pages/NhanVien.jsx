// Hồ sơ nhân viên – chuyển từ HRM V2.0 (▾ sắp xếp / lọc, kéo cột, ↑↓ chọn dòng, F1/F2 = mở hồ sơ, F4 = Thêm, F3 = Lưu trong hồ sơ)
// ERP: phòng ban lấy từ Danh mục chung; tài khoản = tài khoản email ERP nối với hồ sơ; phần lương (lương CB, BHXH, phụ cấp,
// người phụ thuộc, lịch sử lương) chuyển ở đợt Tính lương.
import { useMemo, useState } from 'react';
import { supabase, fetchAll, upsertChunks, uploadHrFile } from '../lib/supabase';
import { EMP_STATUS, dmy, maskCccd, toISODate } from '../lib/format';
import { downloadTemplate, exportSheets, readFirstSheet, pick } from '../lib/excel';
import { useAuth } from '../lib/auth';
import CrudList, { FileLink } from '../components/CrudList';
import { AsyncButton, Badge, Empty, Field, FileButton, Loading, Modal, PageHead, notify, notifyError, useLoad } from '../components/ui';
import { HK, KButton, useRowCursor } from '../components/hotkeys';
import { FilterNote, Th, useTable } from '../components/TableTools';

// Cột Excel hồ sơ nhân viên: [tiêu đề, trường, kiểu, bảng] – e: employees, x: tra theo tên, p: CCCD & ngân hàng (cần tích riêng)
const COLS_E = [
  ['Mã NV', 'code', 'text', 'e'], ['Họ tên', 'full_name', 'text', 'e'], ['Phòng ban', 'dept', 'text', 'x'], ['Chức vụ', 'pos', 'text', 'x'],
  ['Ngày sinh', 'birth_date', 'date', 'e'], ['Giới tính', 'gender', 'text', 'e'], ['Số điện thoại', 'phone', 'text', 'e'], ['Email', 'email', 'text', 'e'],
  ['Ngày vào làm', 'join_date', 'date', 'e'], ['Hết thử việc', 'probation_end', 'date', 'e'], ['Trạng thái', 'status', 'status', 'e'],
  ['Số sổ BHXH', 'bhxh_no', 'text', 'e'], ['Tham gia BHXH từ', 'bhxh_from', 'date', 'e'], ['Nơi KCB ban đầu', 'kcb_place', 'text', 'e'], ['Mã số thuế', 'tax_code', 'text', 'e'],
];
const COLS_P = [
  ['Số CCCD', 'cccd', 'text', 'p'], ['Ngày cấp CCCD', 'cccd_date', 'date', 'p'], ['Nơi cấp CCCD', 'cccd_place', 'text', 'p'],
  ['Địa chỉ', 'address', 'text', 'p'], ['Ngân hàng', 'bank_name', 'text', 'p'], ['Số tài khoản', 'bank_account', 'text', 'p'],
];
let COLS = COLS_E; // checkImport dùng: gán theo quyền khi mở màn hình
const STATUS_BY_LABEL = Object.fromEntries(Object.entries(EMP_STATUS).map(([k, v]) => [v.toLowerCase(), k]));

export default function NhanVien() {
  const { canHr, canPriv, canPrivEdit } = useAuth();
  COLS = canPrivEdit ? [...COLS_E, ...COLS_P] : COLS_E;
  const [q, setQ] = useState('');
  const [dept, setDept] = useState('');
  const [status, setStatus] = useState('active'); // 2 bảng: 'active' = đang làm + thử việc, 'nghi_viec' = đã nghỉ việc
  const [open, setOpen] = useState(null);
  const [preview, setPreview] = useState(null); // kết quả kiểm tra file Excel trước khi nhập

  const [d, reload] = useLoad(async () => {
    const [emps, depts, pos, privs, profiles] = await Promise.all([
      fetchAll('employees', '*', (x) => x.order('code')), fetchAll('departments', 'id, code, name, sort', (x) => x.order('sort').order('code')),
      fetchAll('positions', '*', (x) => x.order('sort').order('name')),
      canPriv ? fetchAll('employee_private') : Promise.resolve([]), fetchAll('profiles', 'id, email, full_name, active'),
    ]);
    return {
      emps, depts, pos, profiles,
      P: Object.fromEntries(privs.map((p) => [p.employee_id, p])),
      U: Object.fromEntries(profiles.map((p) => [p.id, p])),
      D: Object.fromEntries(depts.map((x) => [x.id, x.name])), PO: Object.fromEntries(pos.map((x) => [x.id, x.name])),
    };
  });

  const base = useMemo(() => (d?.emps || []).filter((e) => (status === 'active' ? e.status !== 'nghi_viec' : e.status === 'nghi_viec')
    && (!dept || e.department_id === dept)
    && (!q || `${e.code} ${e.full_name} ${d.P[e.id]?.cccd || ''} ${e.phone || ''}`.toLowerCase().includes(q.toLowerCase()))), [d, status, dept, q]);
  const ncols = useMemo(() => ({
    ma: { label: 'Mã NV', get: (e) => e.code }, ten: { label: 'Họ tên', get: (e) => e.full_name, type: 'name' },
    pb: { label: 'Phòng ban', get: (e) => d?.D[e.department_id] }, cv: { label: 'Chức vụ', get: (e) => d?.PO[e.position_id] },
    tt: { label: 'Trạng thái', get: (e) => EMP_STATUS[e.status] }, cccd: { label: 'Số CCCD', get: (e) => maskCccd(d?.P[e.id]?.cccd) },
    dt: { label: 'Điện thoại', get: (e) => e.phone }, email: { label: 'Email', get: (e) => e.email },
    vao: { label: 'Ngày vào làm', get: (e) => e.join_date, type: 'date', fmt: dmy },
    tk: { label: 'Tài khoản ERP', get: (e) => (e.user_id ? d?.U[e.user_id]?.email : 'Chưa có') },
  }), [d]);
  const tb = useTable('erp-nhan-vien', base, ncols);
  const list = tb.rows;
  const cur = useRowCursor(list, { onView: (e) => setOpen(e) });

  if (!d) return <Loading />;
  const nActive = d.emps.filter((e) => e.status !== 'nghi_viec').length;

  const template = () => downloadTemplate('Mau_HoSoNhanVien.xlsx', COLS.map((c) => c[0]),
    [['NV0001', 'Nguyễn Văn A', d.depts[0]?.name || 'Ban Thi công', 'Cán bộ kỹ thuật', '20/08/1990', 'Nam', '0901234567', 'a@thiensonstone.vn', '01/03/2021', '', 'Đang làm việc', '', '', '', '',
      ...(canPrivEdit ? ['001090001234', '15/03/2021', 'Cục CS QLHC về TTXH', '', '', ''] : [])]]);

  const exportXls = () => exportSheets('HoSoNhanVien.xlsx', [{
    name: 'Nhan vien', headers: (canPriv ? [...COLS_E, ...COLS_P] : COLS_E).map((c) => c[0]),
    rows: tb.order(base).map((e) => (canPriv ? [...COLS_E, ...COLS_P] : COLS_E).map(([, k, t, src]) => {
      const v = src === 'p' ? d.P[e.id]?.[k] : src === 'x' ? (k === 'dept' ? d.D[e.department_id] : d.PO[e.position_id]) : e[k];
      if (t === 'date') return dmy(v); if (t === 'status') return EMP_STATUS[v]; return v ?? '';
    })),
  }]);

  // Nhập Excel (HRM V1.1): bước 1 đọc file + kiểm tra trùng → hiện bảng xem trước; bước 2 người dùng đồng ý mới ghi
  const importXls = async (file) => {
    try {
      const rows = await readFirstSheet(file);
      const errors = []; const warns = [];
      const emps = []; const privs = [];
      const deptOf = Object.fromEntries(d.depts.flatMap((x) => [[x.name.toLowerCase(), x.id], [String(x.code).toLowerCase(), x.id]]));
      for (const r of rows) {
        const e = {}; const p = {};
        for (const [h, k, t, src] of COLS) {
          let v = pick(r, h);
          if (t === 'date') v = toISODate(v);
          else if (t === 'status') v = STATUS_BY_LABEL[String(v).trim().toLowerCase()] || 'dang_lam';
          else v = String(v ?? '').trim() || null;
          if (src === 'e') e[k] = v; if (src === 'p') p[k] = v; if (src === 'x') e[k] = v;
        }
        if (!e.code || !e.full_name) { errors.push(`Dòng ${r.__row}: thiếu mã hoặc họ tên`); continue; }
        if (p.cccd && !/^\d{12}$/.test(p.cccd)) errors.push(`Dòng ${r.__row}: số CCCD phải đủ 12 chữ số`);
        // Phòng ban nhập ở Danh mục chung, ở đây chỉ tham chiếu
        if (e.dept && !deptOf[e.dept.toLowerCase()]) errors.push(`Dòng ${r.__row}: phòng ban "${e.dept}" chưa có ở Danh mục chung › Phòng ban`);
        e.code = e.code.toUpperCase(); e.__row = r.__row;
        emps.push(e); if (canPrivEdit) privs.push({ code: e.code, ...p });
      }
      const pv = checkImport(emps, privs, d);
      setPreview({ emps, privs, ...pv, errors: [...errors, ...pv.errors], warns: [...warns, ...pv.warns] });
    } catch (e) { notifyError(e); }
  };

  const commitImport = async () => {
    const { emps, privs } = preview;
    const deptId = Object.fromEntries(d.depts.flatMap((x) => [[x.name.toLowerCase(), x.id], [String(x.code).toLowerCase(), x.id]]));
    const posId = Object.fromEntries(d.pos.map((x) => [x.name.toLowerCase(), x.id]));
    const ensurePos = async (name) => {
      if (!name) return null;
      const key = name.toLowerCase();
      if (!posId[key]) {
        const { data, error } = await supabase.from('positions').insert({ name }).select().single();
        if (error) throw error;
        posId[key] = data.id;
      }
      return posId[key];
    };
    const rowsE = [];
    for (const { dept: dn, pos: pn, __row, ...e } of emps) {
      rowsE.push({ ...e, department_id: dn ? deptId[dn.toLowerCase()] : null, position_id: await ensurePos(pn) });
    }
    await upsertChunks('employees', rowsE, 'code');
    if (privs.length) {
      const all = await fetchAll('employees', 'id, code');
      const id = Object.fromEntries(all.map((x) => [x.code, x.id]));
      await upsertChunks('employee_private', privs.map(({ code, ...p }) => ({ employee_id: id[code], ...p })), 'employee_id');
    }
    notify(`Đã nhập ${emps.length} hồ sơ nhân viên (${preview.added.length} mới, ${preview.updated.length} cập nhật)`);
    setPreview(null); reload();
  };

  return (
    <>
      <PageHead sub={`${nActive} nhân viên đang làm · phòng ban lấy từ Danh mục chung`} title="Hồ sơ nhân viên">
        {canHr && <button className="btn" onClick={template}>Tải file mẫu</button>}
        {canHr && <FileButton accept=".xlsx,.xls" onFile={importXls}>Nhập từ Excel</FileButton>}
        <button className="btn" onClick={exportXls}>Xuất Excel</button>
        {canHr && <KButton className="btn primary" hotkey={HK.create} onClick={() => setOpen({ id: null })}>Thêm nhân viên</KButton>}
      </PageHead>
      <div className="tabs">
        <a href="#" className={status === 'active' ? 'active' : ''} onClick={(e) => { e.preventDefault(); setStatus('active'); }}>Đang làm việc ({nActive})</a>
        <a href="#" className={status === 'nghi_viec' ? 'active' : ''} onClick={(e) => { e.preventDefault(); setStatus('nghi_viec'); }}>Đã nghỉ việc ({d.emps.length - nActive})</a>
      </div>
      <div className="row">
        <input data-filter placeholder="Tìm theo mã, tên, CCCD, SĐT… (F5)" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Tìm" style={{ width: 280 }} />
        <select value={dept} onChange={(e) => setDept(e.target.value)} aria-label="Phòng ban"><option value="">Tất cả phòng ban</option>{d.depts.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
      </div>
      <div className="card flush">
        <FilterNote tb={tb} unit="người" />
        {!base.length ? <Empty /> : (
          <div className="scroll">
            <table className="t" ref={tb.ref}>
              <thead><tr><Th tb={tb} k="ma">Mã NV</Th><Th tb={tb} k="ten">Họ tên</Th><Th tb={tb} k="pb">Phòng ban</Th><Th tb={tb} k="cv">Chức vụ</Th><Th tb={tb} k="tt">Trạng thái</Th>{canPriv && <Th tb={tb} k="cccd">Số CCCD</Th>}<Th tb={tb} k="dt">Điện thoại</Th><Th tb={tb} k="email">Email</Th><Th tb={tb} k="vao">Ngày vào làm</Th><Th tb={tb} k="tk">Tài khoản ERP</Th><th /></tr></thead>
              <tbody>
                {list.map((e, ix) => (
                  <tr key={e.id} className={`click ${cur.cls(ix)}`} onMouseDown={() => cur.set(ix)} onClick={() => setOpen(e)}>
                    <td>{e.code}</td><td style={{ fontWeight: 600 }}>{e.full_name}</td><td>{d.D[e.department_id]}</td><td>{d.PO[e.position_id]}</td>
                    <td><Badge kind={e.status === 'nghi_viec' ? '' : e.status === 'thu_viec' ? 'info' : 'ok'}>{EMP_STATUS[e.status]}</Badge></td>
                    {canPriv && <td>{maskCccd(d.P[e.id]?.cccd)}</td>}<td>{e.phone}</td><td>{e.email}</td><td>{dmy(e.join_date)}</td>
                    <td>{e.user_id ? d.U[e.user_id]?.email : <span className="sub">Chưa có</span>}</td>
                    <td>{cur.is(ix) && <KButton className="btn sm" hotkey={HK.edit} onClick={(ev) => { ev.stopPropagation(); setOpen(e); }}>{canHr ? 'Sửa' : 'Xem'}</KButton>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <div className="sub">↑ ↓ chọn dòng · F1 / F2 mở hồ sơ · F4 Thêm · F5 Tìm · trong hồ sơ: F3 Lưu, Esc Đóng · bấm ▾ ở tiêu đề để sắp xếp / lọc</div>
      {open && <EmployeeModal emp={open} data={d} onClose={() => setOpen(null)} onChanged={reload} />}
      {preview && <ImportPreview pv={preview} onCancel={() => setPreview(null)} onOk={commitImport} />}
    </>
  );
}

function EmployeeModal({ emp, data, onClose, onChanged }) {
  const { canHr, canHrDel, canPriv, canPrivEdit } = useAuth();
  const [tab, setTab] = useState('info');
  const [id, setId] = useState(emp.id);
  const [sub, reloadSub] = useLoad(async () => {
    if (!id) return null;
    const [contracts, priv] = await Promise.all([
      fetchAll('contracts', '*', (x) => x.eq('employee_id', id)),
      canPriv ? supabase.from('employee_private').select('*').eq('employee_id', id).maybeSingle() : Promise.resolve({ data: null }),
    ]);
    return { contracts, priv: priv.data || {} };
  }, [id]);
  const changed = () => { reloadSub(); onChanged(); };
  const cur = data.emps.find((e) => e.id === id) || emp;
  const tabs = [['info', 'Thông tin chung'], ...(canPriv ? [['private', 'CCCD & ngân hàng']] : []), ['contract', 'Hợp đồng'], ['account', 'Tài khoản ERP']];

  return (
    <Modal title={id ? `${cur.code} · ${cur.full_name}` : 'Thêm nhân viên'} onClose={onClose}>
      {id && <div className="tabs">{tabs.map(([k, l]) => <a key={k} href="#" className={tab === k ? 'active' : ''} onClick={(e) => { e.preventDefault(); setTab(k); }}>{l}</a>)}</div>}
      {tab === 'info' && <InfoForm emp={cur} data={data} canEdit={canHr} onSaved={(newId) => { setId(newId); changed(); }} />}
      {tab === 'info' && id && canHrDel && <DeleteEmployee emp={cur} onDeleted={() => { onChanged(); onClose(); }} />}
      {id && sub && tab === 'private' && <PrivateForm empId={id} priv={sub.priv} canEdit={canPrivEdit} onSaved={changed} />}
      {id && sub && tab === 'contract' && (
        <CrudList table="contracts" empId={id} rows={sub.contracts} canEdit={canHr} canDelete={canHrDel} onChanged={changed} title="Hợp đồng lao động" folder="hr-hd"
          order={(a, b) => String(b.start_date).localeCompare(String(a.start_date))} fields={[
          { k: 'contract_no', label: 'Số hợp đồng' }, { k: 'type', label: 'Loại hợp đồng' }, { k: 'start_date', label: 'Từ ngày', type: 'date' },
          { k: 'end_date', label: 'Đến ngày (trống = không thời hạn)', type: 'date' },
          { k: 'file_path', label: 'Bản scan', type: 'file' }, { k: 'note', label: 'Ghi chú', list: false }]} />
      )}
      {id && tab === 'account' && <AccountTab emp={cur} data={data} canEdit={canHr} onChanged={changed} />}
    </Modal>
  );
}

function InfoForm({ emp, data, canEdit, onSaved }) {
  const [f, setF] = useState({ status: 'dang_lam', ...emp });
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const T = (k, label, type = 'text') => <Field label={label}><input type={type} value={f[k] ?? ''} disabled={!canEdit} onChange={(e) => set(k, e.target.value)} /></Field>;
  const save = async () => {
    if (!f.code || !f.full_name) throw new Error('Nhập mã và họ tên');
    const row = {
      code: f.code.trim().toUpperCase(), full_name: f.full_name.trim(), department_id: f.department_id || null, position_id: f.position_id || null,
      birth_date: f.birth_date || null, gender: f.gender || null, phone: f.phone || null, email: f.email || null, join_date: f.join_date || null,
      probation_end: f.probation_end || null, status: f.status, leave_date: f.status === 'nghi_viec' ? f.leave_date || null : null,
      bhxh_no: f.bhxh_no || null, bhxh_from: f.bhxh_from || null, kcb_place: f.kcb_place || null, tax_code: f.tax_code || null,
    };
    const res = emp.id ? await supabase.from('employees').update(row).eq('id', emp.id).select().single() : await supabase.from('employees').insert(row).select().single();
    if (res.error) throw new Error(res.error.code === '23505' ? 'Mã nhân viên đã tồn tại' : res.error.message);
    notify('Đã lưu thông tin'); onSaved(res.data.id);
  };
  return (
    <>
      <div className="form-grid">
        {T('code', 'Mã nhân viên')}{T('full_name', 'Họ tên')}
        <Field label="Phòng ban"><select value={f.department_id || ''} disabled={!canEdit} onChange={(e) => set('department_id', e.target.value || null)}><option value="" />{data.depts.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
        <Field label="Chức vụ"><select value={f.position_id || ''} disabled={!canEdit} onChange={(e) => set('position_id', e.target.value || null)}><option value="" />{data.pos.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
        {T('birth_date', 'Ngày sinh', 'date')}{T('gender', 'Giới tính')}{T('phone', 'Số điện thoại')}{T('email', 'Email', 'email')}
        {T('join_date', 'Ngày vào làm', 'date')}{T('probation_end', 'Hết thử việc', 'date')}
        <Field label="Trạng thái"><select value={f.status} disabled={!canEdit} onChange={(e) => set('status', e.target.value)}>{Object.entries(EMP_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        {f.status === 'nghi_viec' && T('leave_date', 'Ngày nghỉ việc', 'date')}
        {T('bhxh_no', 'Mã số BHXH')}{T('bhxh_from', 'Tham gia BHXH từ', 'date')}
        {T('kcb_place', 'Nơi KCB ban đầu')}{T('tax_code', 'Mã số thuế cá nhân')}
      </div>
      <div className="sub">Phòng ban thêm / sửa ở Danh mục chung › Phòng ban. Chức vụ ở Danh mục nhân sự.</div>
      {canEdit && <div className="row" style={{ justifyContent: 'flex-end' }}><AsyncButton className="btn primary" hotkey={HK.save} onClick={save}>Lưu thông tin</AsyncButton></div>}
    </>
  );
}

function PrivateForm({ empId, priv, canEdit, onSaved }) {
  const [f, setF] = useState(priv);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const upload = async (side, file) => {
    try { set(`cccd_${side}_path`, await uploadHrFile('hr-cccd', empId, file)); notify('Đã tải ảnh, bấm Lưu để ghi lại'); } catch (e) { notifyError(e); }
  };
  const save = async () => {
    if (f.cccd && !/^\d{12}$/.test(f.cccd)) throw new Error('Số CCCD phải đủ 12 chữ số');
    const { employee_id: _x, ...rest } = f;
    const { error } = await supabase.from('employee_private').upsert({ ...rest, employee_id: empId, cccd: f.cccd || null });
    if (error) throw new Error(error.code === '23505' ? 'Số CCCD đã thuộc về nhân viên khác' : error.message);
    notify('Đã lưu'); onSaved();
  };
  const T = (k, label, type = 'text') => <Field label={label}><input type={type} value={f[k] ?? ''} disabled={!canEdit} onChange={(e) => set(k, e.target.value)} /></Field>;
  return (
    <>
      <div className="form-grid">
        {T('cccd', 'Số CCCD (12 số)')}{T('cccd_date', 'Ngày cấp', 'date')}{T('cccd_place', 'Nơi cấp')}{T('address', 'Địa chỉ')}{T('bank_name', 'Ngân hàng')}{T('bank_account', 'Số tài khoản')}
      </div>
      <div className="row">
        <span className="sub">Ảnh CCCD:</span>
        <FileLink path={f.cccd_front_path} label="Xem mặt trước" /><FileLink path={f.cccd_back_path} label="Xem mặt sau" />
        {canEdit && <FileButton accept="image/*,.pdf" onFile={(x) => upload('front', x)} className="btn sm">Tải mặt trước</FileButton>}
        {canEdit && <FileButton accept="image/*,.pdf" onFile={(x) => upload('back', x)} className="btn sm">Tải mặt sau</FileButton>}
      </div>
      {canEdit && <div className="row" style={{ justifyContent: 'flex-end' }}><AsyncButton className="btn primary" hotkey={HK.save} onClick={save}>Lưu</AsyncButton></div>}
    </>
  );
}

// Tài khoản ERP: chọn tài khoản email đã tạo ở Hệ thống › Người dùng để nối với hồ sơ.
// Nối xong người đó tự xem hồ sơ của mình và tự gửi đơn nghỉ phép ở "Của tôi".
function AccountTab({ emp, data, canEdit, onChanged }) {
  const linked = new Set(data.emps.filter((e) => e.user_id && e.id !== emp.id).map((e) => e.user_id));
  const free = data.profiles.filter((p) => p.active && !linked.has(p.id));
  const guess = !emp.user_id && emp.email ? free.find((p) => p.email?.toLowerCase() === emp.email.toLowerCase()) : null;
  const [uid, setUid] = useState(emp.user_id || guess?.id || '');
  const save = async (v) => {
    const { error } = await supabase.from('employees').update({ user_id: v || null }).eq('id', emp.id);
    if (error) throw error;
    notify(v ? 'Đã nối tài khoản' : 'Đã bỏ nối tài khoản'); onChanged();
  };
  const cur = emp.user_id ? data.U[emp.user_id] : null;
  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="kv"><span>Tài khoản đang nối</span><b>{cur ? `${cur.email}${cur.full_name ? ` · ${cur.full_name}` : ''}` : 'Chưa có'}</b></div>
      {canEdit && (
        <>
          <Field label="Chọn tài khoản ERP (đăng nhập bằng email)">
            <select value={uid} onChange={(e) => setUid(e.target.value)}>
              <option value="">— Không nối —</option>
              {free.map((p) => <option key={p.id} value={p.id}>{p.email}{p.full_name ? ` · ${p.full_name}` : ''}</option>)}
            </select>
          </Field>
          {guess && <div className="note info">Gợi ý: tài khoản {guess.email} trùng email trong hồ sơ.</div>}
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            {emp.user_id && <AsyncButton className="btn" onClick={() => save(null)} confirm="Bỏ nối tài khoản này với hồ sơ?">Bỏ nối</AsyncButton>}
            <AsyncButton className="btn primary" hotkey={HK.save} disabled={uid === (emp.user_id || '')} onClick={() => save(uid)}>Lưu</AsyncButton>
          </div>
        </>
      )}
      <div className="sub">Chưa có tài khoản: Quản trị tạo ở Hệ thống › Người dùng (đăng nhập bằng email), rồi quay lại đây nối.</div>
    </div>
  );
}

// Xóa hồ sơ nhân viên – cần tích Xóa ở Hồ sơ, gõ đúng mã NV. Hồ sơ đã có chấm công / đơn thì DB chặn.
function DeleteEmployee({ emp, onDeleted }) {
  const [code, setCode] = useState('');
  const del = async () => {
    const { error, count } = await supabase.from('employees').delete({ count: 'exact' }).eq('id', emp.id);
    if (error) throw new Error(error.code === '23503' ? 'Nhân viên đã có chấm công hoặc đơn từ nên không xóa được – hãy chuyển trạng thái "Đã nghỉ việc".' : error.message);
    if (!count) throw new Error('Không xóa được (không có quyền)');
    notify(`Đã xóa hồ sơ ${emp.code} · ${emp.full_name}`); onDeleted();
  };
  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8, borderColor: '#E7B4B4' }}>
      <b>Xóa hồ sơ nhân viên</b>
      <div className="sub">Xóa vĩnh viễn hồ sơ, CCCD, hợp đồng. Nhân viên đã có chấm công, tăng ca hoặc đơn từ thì không xóa được – hãy chuyển trạng thái "Đã nghỉ việc".</div>
      <div className="row" style={{ gap: 8 }}>
        <input placeholder={`Gõ mã "${emp.code}" để xác nhận`} value={code} onChange={(e) => setCode(e.target.value)} aria-label="Mã nhân viên xác nhận" style={{ width: 240 }} />
        <AsyncButton className="btn danger" disabled={code.trim().toUpperCase() !== String(emp.code).toUpperCase()} onClick={del}>Xóa hồ sơ</AsyncButton>
      </div>
    </div>
  );
}

// Kiểm tra file Excel trước khi nhập (V1.1): trùng mã/CCCD → lỗi; mã đã có → liệt kê thay đổi; trùng SĐT/email → cảnh báo
const showVal = (t, v) => (v == null || v === '' ? '(trống)' : t === 'date' ? dmy(v) : t === 'status' ? EMP_STATUS[v] : t === 'bool' ? (v ? 'x' : '(trống)') : String(v));
const normVal = (t, v) => (t === 'bool' ? (v ? '1' : '') : v == null ? '' : String(v).trim());

function checkImport(emps, privs, d) {
  const errors = []; const warns = []; const added = []; const updated = [];
  const byCode = Object.fromEntries(d.emps.map((e) => [e.code, e]));
  const P = Object.fromEntries(privs.map((p) => [p.code, p]));
  // Trùng trong chính file
  const seen = {}; const seenC = {};
  for (const e of emps) {
    if (seen[e.code]) errors.push(`Dòng ${seen[e.code]} và ${e.__row}: trùng mã ${e.code}`); else seen[e.code] = e.__row;
    const c = P[e.code]?.cccd;
    if (c) { if (seenC[c]) errors.push(`Dòng ${seenC[c]} và ${e.__row}: trùng CCCD ${c}`); else seenC[c] = e.__row; }
  }
  // So với hệ thống
  const cccdOwner = {}; Object.entries(d.P).forEach(([eid, p]) => { if (p.cccd) cccdOwner[p.cccd] = d.emps.find((x) => x.id === eid); });
  const fileVals = { phone: {}, email: {} };
  for (const e of emps) {
    const ex = byCode[e.code]; const p = P[e.code] || {};
    const owner = p.cccd && cccdOwner[p.cccd];
    if (owner && owner.code !== e.code) errors.push(`Dòng ${e.__row} (${e.code}): CCCD ${p.cccd} đã thuộc ${owner.code} · ${owner.full_name}`);
    for (const k of ['phone', 'email']) {
      const v = String(e[k] || '').trim().toLowerCase(); if (!v) continue;
      const other = d.emps.find((x) => x.code !== e.code && String(x[k] || '').trim().toLowerCase() === v);
      if (other) warns.push(`${e.code} · ${e.full_name}: trùng ${k === 'phone' ? 'SĐT' : 'email'} ${e[k]} với ${other.code} · ${other.full_name}`);
      else if (fileVals[k][v] && fileVals[k][v] !== e.code) warns.push(`${e.code} và ${fileVals[k][v]} trong file trùng ${k === 'phone' ? 'SĐT' : 'email'} ${e[k]}`);
      fileVals[k][v] = fileVals[k][v] || e.code;
    }
    if (!ex) { added.push(e); continue; }
    const cur = { ...ex, dept: d.D[ex.department_id] || null, pos: d.PO[ex.position_id] || null, ...(d.P[ex.id] || {}) };
    const changes = [];
    for (const [h, k, t, src] of COLS) {
      if (k === 'code') continue;
      const nv = src === 'p' ? p[k] : e[k];
      const a = normVal(t, cur[k]); const b = normVal(t, nv);
      if ((src === 'x' ? a.toLowerCase() !== b.toLowerCase() : a !== b)) changes.push({ label: h, from: showVal(t, cur[k]), to: showVal(t, nv), key: k });
    }
    updated.push({ code: e.code, name: ex.full_name, changes });
  }
  return { errors, warns, added, updated };
}

function ImportPreview({ pv, onCancel, onOk }) {
  const changedOnes = pv.updated.filter((u) => u.changes.length);
  const blocked = pv.errors.length > 0;
  return (
    <Modal title="Kiểm tra file trước khi nhập" onClose={onCancel} footer={<>
      <button className="btn" onClick={onCancel}>Hủy</button>
      <AsyncButton className="btn primary" disabled={blocked} onClick={onOk}>{blocked ? 'Sửa lỗi trong file trước' : 'Đồng ý nhập'}</AsyncButton>
    </>}>
      <div className="note ok">✓ {pv.added.length} nhân viên mới{pv.added.length ? `: ${pv.added.slice(0, 8).map((e) => e.code).join(', ')}${pv.added.length > 8 ? '…' : ''}` : ''}</div>
      <div className={`note ${changedOnes.length ? 'warn' : 'info'}`}>
        ⚠ {pv.updated.length} nhân viên đã có trong hệ thống – {changedOnes.length} người sẽ bị thay đổi thông tin{changedOnes.length ? ':' : ' (không có gì khác).'}
        {changedOnes.length > 0 && (
          <div className="scroll" style={{ maxHeight: 260, marginTop: 8 }}>
            <table className="t">
              <thead><tr><th>Nhân viên</th><th>Thông tin</th><th>Hiện tại</th><th>Theo file</th></tr></thead>
              <tbody>{changedOnes.flatMap((u) => u.changes.map((c, i) => (
                <tr key={u.code + c.key}><td>{i === 0 ? <b>{u.code} · {u.name}</b> : ''}</td><td>{c.label}</td><td>{c.from}</td><td style={{ fontWeight: c.key === 'full_name' || c.key === 'cccd' ? 700 : 400 }}>{c.to}</td></tr>
              )))}</tbody>
            </table>
          </div>
        )}
      </div>
      {pv.warns.length > 0 && <div className="note warn">⚠ Trùng thông tin với người khác ({pv.warns.length}) – vẫn nhập được, nhưng nên kiểm tra:<ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{pv.warns.slice(0, 20).map((w) => <li key={w}>{w}</li>)}</ul></div>}
      {blocked && <div className="note err">✗ {pv.errors.length} lỗi – phải sửa file rồi nhập lại:<ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{pv.errors.slice(0, 20).map((w) => <li key={w}>{w}</li>)}</ul></div>}
    </Modal>
  );
}
