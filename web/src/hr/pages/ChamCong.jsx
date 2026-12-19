// Chấm công & tăng ca (V1.4): nhập BCC Cán bộ / BCC Công nhân, xem chi tiết từng ngày
// V1.6: chọn nhiều người / cả kỳ để xóa tăng ca hoặc xóa chấm công
// V1.8: dòng XK = công khoán; có số liệu ngày ngoài tháng của kỳ → lỗi, không nhận cả file
import { Fragment, useEffect, useMemo, useState } from 'react';
import { supabase, fetchAll, upsertChunks } from '../lib/supabase';
import { daysInMonth } from '../lib/engine';
import { num, periodLabel } from '../lib/format';
import { exportSheets } from '../lib/excel';
import { KHU_VUC, daysOutsideMonth, leaveDaysInMonth, norm, readBcc, sitesInFile, summarize } from '../lib/bcc';
import { useAuth } from '../lib/auth';
import { usePeriod, PeriodBar } from '../components/Period';
import DayGrid from '../components/DayGrid';
import { useRowCursor } from '../components/hotkeys';
import { FilterNote, Th, useTable } from '../components/TableTools';
import { ConfirmDelete, DeleteMenu, SelectAll, SelectBar, SelectBox, deleteRows, updateRows, useSelection } from '../components/BulkDelete';
import { AsyncButton, Badge, Empty, FileButton, Loading, PageHead, notify, notifyError, useLoad } from '../components/ui';

const SRC = { cbnv: ['CBNV', 'info'], cn: ['Công nhân', 'ok'] };
const COLS = {
  cong: [['cong_tt', 'Công thực tế'], ['cong_khoan', 'Công khoán (XK)'], ['le', 'Nghỉ lễ'], ['phep', 'Phép năm'], ['khong_luong', 'Không lương (x)'], ['cong_tac', 'Công tác'], ['cong_da_trong_hn', 'Công DA trong HN'], ['cong_da_ngoai_hn', 'Công DA ngoài HN']],
  tc: [['gio_thuong', 'Tăng ca CBNV (giờ thực)'], ['gio_tc_qd', 'Tăng ca CN (giờ đã nhân HS)'], ['gio_hcd', 'HCĐ (giờ đã nhân HS)']],
};
const OLD_OT = ['gio_nghi', 'gio_le', 'gio_dem', 'gio_tc_dem']; // cột tăng ca kiểu cũ (trước V1.4)
const OT_ZERO = { gio_thuong: 0, gio_tc_qd: 0, gio_hcd: 0, gio_nghi: 0, gio_le: 0, gio_dem: 0, gio_tc_dem: 0 };

export default function ChamCong() {
  const { period } = usePeriod();
  const { canTs, canTsDel } = useAuth();
  const [tab, setTab] = useState('cong');
  const [group, setGroup] = useState('dept');
  const [src, setSrc] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(null);   // employee_id đang mở chi tiết
  const [check, setCheck] = useState(null); // kết quả đọc file chờ ghi
  const sel = useSelection();
  const [del, setDel] = useState(null);     // { kind: 'tc' | 'cong', ids: [...] | null (cả kỳ) }
  useEffect(() => { sel.clear(); setDel(null); }, [period?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const [d, reload, loading] = useLoad(async () => {
    if (!period) return null;
    const [emps, depts, pos, ts, ot, sites] = await Promise.all([
      fetchAll('employees', 'id, code, full_name, department_id, position_id, status'),
      fetchAll('departments'), fetchAll('positions'),
      fetchAll('timesheets', '*', (x) => x.eq('period_id', period.id)),
      fetchAll('overtime', '*', (x) => x.eq('period_id', period.id)),
      fetchAll('work_sites'),
    ]);
    return {
      emps, sites,
      D: Object.fromEntries(depts.map((x) => [x.id, x.name])),
      P: Object.fromEntries(pos.map((x) => [x.id, x.name])),
      ts, O: Object.fromEntries(ot.map((o) => [o.employee_id, o])),
    };
  }, [period?.id]);

  const [days, , daysLoading] = useLoad(async () => (period && open
    ? fetchAll('timesheet_days', '*', (x) => x.eq('period_id', period.id).eq('employee_id', open).order('day')) : null), [period?.id, open]);

  const editable = canTs && period?.status === 'nhap';
  const siteKindMap = (extra = {}) => {
    const m = Object.fromEntries((d?.sites || []).map((s) => [norm(s.name), s.khu_vuc]));
    for (const [k, v] of Object.entries(extra)) if (v) m[norm(k)] = v;
    return (name) => m[norm(name)];
  };

  // ---------- Đọc file & kiểm tra ----------
  const onFile = (kind) => async (file) => {
    try {
      const res = await readBcc(file, kind);
      const errors = []; const warnings = [...res.warnings];
      if (res.month !== period.month || res.year !== period.year) errors.push(`Tháng trong file (${res.month}/${res.year}) khác kỳ đang chọn (${periodLabel(period)})`);
      const maxDay = daysInMonth(period.year, period.month);
      const byCode = Object.fromEntries(d.emps.map((e) => [String(e.code).trim().toUpperCase(), e]));
      const seen = {}; const matched = [];
      for (const p of res.persons) {
        const who = `Dòng ${p.row}${p.name ? ` (${p.name})` : ''}`;
        if (!p.code) { errors.push(`${who}: thiếu mã NV`); continue; }
        const key = p.code.toUpperCase();
        if (seen[key]) { errors.push(`${who}: mã ${p.code} trùng với dòng ${seen[key]}`); continue; }
        seen[key] = p.row;
        const emp = byCode[key];
        if (!emp) { errors.push(`${who}: mã ${p.code} không có trong hồ sơ nhân viên`); continue; }
        if (p.name && norm(p.name) !== norm(emp.full_name)) errors.push(`${who}: mã ${p.code} trong hồ sơ là "${emp.full_name}", trong file là "${p.name}"`);
        if (emp.status === 'nghi_viec') warnings.push(`${who}: ${p.code} đang ở trạng thái Đã nghỉ việc`);
        const out = daysOutsideMonth(p.days, maxDay);
        if (out.length) errors.push(`${who}: có số liệu ngày ${out.join(', ')} – tháng ${period.month}/${period.year} chỉ có ${maxDay} ngày (công của tháng khác). Xóa trắng các cột này rồi nhập lại`);
        for (const day of Object.keys(p.days)) if (Number(day) > maxDay) delete p.days[day];
        matched.push({ p, emp });
      }
      const known = siteKindMap();
      const unknownSites = sitesInFile(res.persons).filter((s) => !known(s));
      const siteChoice = Object.fromEntries(unknownSites.map((s) => [s, /văn phòng/i.test(s) ? 'van_phong' : '']));
      setCheck({ kind, file: file.name, sheet: res.sheet, total: res.persons.length, matched, errors, warnings, unknownSites, siteChoice });
    } catch (e) { notifyError(e); }
  };

  // Phép năm & công tác lấy từ đơn đã duyệt trong tháng
  const leaveTotals = async (empIds) => {
    const first = `${period.year}-${String(period.month).padStart(2, '0')}-01`;
    const last = `${period.year}-${String(period.month).padStart(2, '0')}-${daysInMonth(period.year, period.month)}`;
    const reqs = await fetchAll('leave_requests', 'employee_id, type, from_date, to_date, days',
      (x) => x.eq('status', 'da_duyet').in('type', ['phep_nam', 'cong_tac']).lte('from_date', last).gte('to_date', first));
    const ids = new Set(empIds); const out = {};
    for (const r of reqs) {
      if (!ids.has(r.employee_id)) continue;
      const o = (out[r.employee_id] = out[r.employee_id] || { phep: 0, cong_tac: 0 });
      o[r.type === 'phep_nam' ? 'phep' : 'cong_tac'] += leaveDaysInMonth(r, period.year, period.month);
    }
    return out;
  };

  // ---------- Ghi vào kỳ: chỉ thay dữ liệu của những người có trong file ----------
  const save = async () => {
    const pid = period.id;
    const newSites = Object.entries(check.siteChoice).map(([name, khu_vuc]) => ({ name, khu_vuc }));
    if (newSites.length) { const { error } = await supabase.from('work_sites').insert(newSites); if (error) throw error; }
    const kindOf = siteKindMap(check.siteChoice);
    const ids = check.matched.map((m) => m.emp.id);
    const leaves = await leaveTotals(ids);
    const tsRows = []; const otRows = []; const dayRows = [];
    for (const { p, emp } of check.matched) {
      const s = summarize(p.days, kindOf);
      const lv = leaves[emp.id] || { phep: 0, cong_tac: 0 };
      tsRows.push({ period_id: pid, employee_id: emp.id, source: check.kind, cong_tt: s.cong_tt, cong_khoan: s.cong_khoan, le: s.le, khong_luong: s.khong_luong,
        phep: lv.phep, cong_tac: lv.cong_tac, cong_da_trong_hn: s.cong_da_trong_hn, cong_da_ngoai_hn: s.cong_da_ngoai_hn });
      otRows.push({ period_id: pid, employee_id: emp.id, gio_thuong: check.kind === 'cbnv' ? s.tc : 0, gio_tc_qd: check.kind === 'cn' ? s.tc : 0,
        gio_hcd: s.hcd, gio_nghi: 0, gio_le: 0, gio_dem: 0, gio_tc_dem: 0 });
      for (const [day, x] of Object.entries(p.days)) {
        dayRows.push({ period_id: pid, employee_id: emp.id, day: Number(day), cong: x.cong || 0, ky_hieu: x.ky_hieu || null,
          nl: x.nl || 0, tc_gio: x.tc_gio || 0, hcd_gio: x.hcd_gio || 0, ck: x.ck || 0, shifts: x.shifts && x.shifts.length ? x.shifts : null });
      }
    }
    for (let i = 0; i < ids.length; i += 100) {
      const { error } = await supabase.from('timesheet_days').delete().eq('period_id', pid).in('employee_id', ids.slice(i, i + 100));
      if (error) throw error;
    }
    await upsertChunks('timesheet_days', dayRows, 'period_id,employee_id,day');
    await upsertChunks('timesheets', tsRows, 'period_id,employee_id');
    await upsertChunks('overtime', otRows, 'period_id,employee_id');
    notify(`Đã ghi chấm công & tăng ca của ${tsRows.length} người vào kỳ ${periodLabel(period)}`);
    setCheck(null); reload();
  };

  const syncLeaves = async () => {
    const ids = d.ts.map((t) => t.employee_id);
    const lv = await leaveTotals(ids);
    await upsertChunks('timesheets', ids.map((id) => ({ period_id: period.id, employee_id: id, phep: lv[id]?.phep || 0, cong_tac: lv[id]?.cong_tac || 0 })), 'period_id,employee_id');
    notify('Đã cập nhật Phép năm & Công tác theo đơn đã duyệt'); reload();
  };

  // ---------- Xóa (V1.6) ----------
  // tc: giờ tăng ca & HCĐ về 0, giữ ngày công. cong: xóa hẳn chấm công, tăng ca, chi tiết ngày và kết quả lương của người đó
  const doDelete = async ({ kind, ids }) => {
    const pid = period.id;
    const n = ids ? ids.length : d.ts.length;
    if (kind === 'tc') {
      await updateRows('overtime', OT_ZERO, { periodId: pid, ids });
      await updateRows('timesheet_days', { tc_gio: 0, hcd_gio: 0 }, { periodId: pid, ids });
      notify(`Đã xóa tăng ca của ${n} người`);
    } else {
      for (const t of ['timesheet_days', 'overtime', 'timesheets']) await deleteRows(t, { periodId: pid, ids });
      notify(`Đã xóa chấm công của ${n} người khỏi kỳ ${periodLabel(period)}`);
    }
    sel.clear(); setOpen(null); reload();
  };

  // ---------- File mẫu ----------
  const mm = String(period?.month).padStart(2, '0');
  const templateCbnv = () => exportSheets('Mau_BCC_CanBo.xlsx', [{
    name: 'BCC', headers: ['STT', 'Mã nhân viên', 'Tên', 'Phòng ban', 'Chức danh', 'Ngày', 'Ca làm', 'Giờ vào', 'Giờ ra', 'Số phút đi muộn', 'Số phút về sớm', 'Tổng', 'Ghi chú'],
    rows: [
      [1, 'NV0001', 'Nguyễn Văn A', 'Phòng Kinh doanh', 'NV Kinh doanh', `02-${mm}-${period?.year}`, 'Văn phòng 12C2 Mạc Thái Tông - ca sáng', '07:30', '12:00', '', '', 0.5, ''],
      [2, 'NV0001', 'Nguyễn Văn A', 'Phòng Kinh doanh', 'NV Kinh doanh', `02-${mm}-${period?.year}`, 'Mas.CT04 Hưng Yên - ca chiều', '13:30', '17:30', '', '', 0.5, ''],
      [3, 'NV0001', 'Nguyễn Văn A', 'Phòng Kinh doanh', 'NV Kinh doanh', `02-${mm}-${period?.year}`, 'Mas.CT04 Hưng Yên - tăng ca', '17:45', '20:15', '', '', '', 'Ca tăng ca: tính giờ theo Giờ vào – Giờ ra'],
    ],
  }]);
  const templateCn = () => {
    const n = daysInMonth(period.year, period.month);
    const dayCols = Array.from({ length: n }, (_, i) => i + 1);
    const blank = dayCols.map(() => '');
    exportSheets('Mau_BCC_CongNhan.xlsx', [{
      name: 'BCC chi tiết NM', headers: ['BẢNG CHẤM CÔNG', '', '', 'Tháng', period.month, 'Năm', period.year],
      rows: [
        ['TT', 'Mã NV', 'Họ và tên', 'Ca', ...dayCols, 'Tổng'],
        [1, 'NV0001', 'Nguyễn Văn A', 'N', ...dayCols.map((d) => (d === 3 ? 'x' : 1)), ''],
        ['', '', '', 'NL', ...blank, ''],
        ['', '', '', 'TC', ...dayCols.map((d) => (d % 2 ? 6 : '')), ''],
        ['', '', '', 'XK', ...dayCols.map((d) => (d === 5 ? 1.5 : '')), ''],
        ['', '', '', 'HCĐ', ...blank, ''],
        [],
        ['Ghi chú: Mã NV bắt buộc và không được trùng; N = công (1 / 0,5), x = nghỉ không lương, P = phạt; XK = công khoán (số công); TC, HCĐ ghi số giờ ĐÃ nhân hệ số; chỉ điền các ngày của tháng kỳ công'],
      ],
    }]);
  };

  // ---------- Bảng ----------
  const E = Object.fromEntries((d?.emps || []).map((e) => [e.id, e]));
  const cols = tab === 'cong' ? COLS.cong : [...COLS.tc, ...(d?.ts.some((t) => OLD_OT.some((k) => Number(d.O[t.employee_id]?.[k]))) ? [['_old', 'Giờ TC khác (trước V1.4)']] : [])];
  const val = (r, k) => (tab === 'cong' ? r[k] : k === '_old' ? OLD_OT.reduce((s, c) => s + Number(r.o[c] || 0), 0) : r.o[k]);
  const list = useMemo(() => (d?.ts || []).map((r) => ({ ...r, e: E[r.employee_id] || {}, o: d.O[r.employee_id] || {} }))
    .filter((r) => (!src || r.source === src) && (!q || `${r.e.code} ${r.e.full_name}`.toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => String(a.e.code).localeCompare(String(b.e.code))), [d, src, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const keyName = (r) => (group === 'dept' ? d.D[r.e.department_id] : d.P[r.e.position_id]) || 'Chưa phân loại';
  // V2.0: bảng có ▾ sắp xếp / lọc – sắp xếp bên trong từng nhóm, thứ tự nhóm giữ nguyên
  const tcols = useMemo(() => ({
    ma: { label: 'Mã NV', get: (r) => r.e.code }, ten: { label: 'Họ tên', get: (r) => r.e.full_name, type: 'name' },
    cv: { label: 'Chức vụ', get: (r) => d?.P[r.e.position_id] }, loai: { label: 'Loại', get: (r) => SRC[r.source]?.[0] },
    ...Object.fromEntries(cols.map(([k, l]) => [k, { label: l, get: (r) => Number(val(r, k) || 0), type: 'num' }])),
    ghi_chu: { label: 'Ghi chú', get: (r) => r.note },
  }), [d, tab, cols.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const tb = useTable(`cham-cong-${tab}`, list, tcols);
  const groups = {};
  tb.rows.forEach((r) => { (groups[keyName(r)] = groups[keyName(r)] || []).push(r); });
  const flat = Object.entries(groups).sort().flatMap(([, rows]) => rows);
  const pos = new Map(flat.map((r, i) => [r.employee_id, i]));
  const cur = useRowCursor(flat, { onView: (r) => setOpen((o) => (o === r.employee_id ? null : r.employee_id)) });
  const span = 6 + cols.length + (editable ? 1 : 0);
  const listIds = tb.rows.map((r) => r.employee_id);

  if (!period) return <><PageHead title="Chấm công & tăng ca" /><PeriodBar showFlow={false} /></>;


  const exportXls = () => exportSheets(`ChamCong_${periodLabel(period).replace('/', '-')}.xlsx`, [{
    name: tab === 'cong' ? 'Cham cong' : 'Tang ca', headers: ['Mã NV', 'Họ tên', 'Phòng ban', 'Chức vụ', 'Loại', ...cols.map((c) => c[1])],
    rows: tb.order(list).map((r) => [r.e.code, r.e.full_name, d.D[r.e.department_id] || '', d.P[r.e.position_id] || '', SRC[r.source]?.[0] || '', ...cols.map(([k]) => Number(val(r, k) || 0))]),
  }]);

  // Xem trước file
  const kindOf = check ? siteKindMap(check.siteChoice) : null;
  const preview = check?.matched.map((m) => ({ ...m, s: summarize(m.p.days, kindOf) }));
  const pvTotal = (k) => num((preview || []).reduce((s, x) => s + x.s[k], 0));
  const unclassified = check ? Object.values(check.siteChoice).filter((v) => !v).length : 0;

  return (
    <>
      <PageHead sub={`Kỳ ${periodLabel(period)} · ${daysInMonth(period.year, period.month)} ngày · công định mức ${period.std_days}`} title="Chấm công & tăng ca">
        <button className="btn" onClick={templateCbnv}>Tải file mẫu CBNV</button>
        <button className="btn" onClick={templateCn}>Tải file mẫu Công nhân</button>
        <button className="btn" onClick={exportXls}>Xuất Excel</button>
      </PageHead>
      <PeriodBar showFlow={false} />

      {editable && (
        <div className="cols">
          <div className="card row" style={{ border: '2px dashed #B8C4BC', justifyContent: 'space-between', flexWrap: 'nowrap' }}>
            <div><b>Nhập BCC Cán bộ (CBNV)</b><div className="sub">File máy chấm công: mỗi dòng 1 ca (sáng / chiều / tăng ca), có mã NV, giờ vào – ra</div></div>
            <FileButton accept=".xlsx,.xls" onFile={onFile('cbnv')} className="btn primary">Chọn file</FileButton>
          </div>
          <div className="card row" style={{ border: '2px dashed #B8C4BC', justifyContent: 'space-between', flexWrap: 'nowrap' }}>
            <div><b>Nhập BCC Công nhân (Nhà máy)</b><div className="sub">Đọc sheet "BCC chi tiết NM": các ngày của tháng kỳ công, mỗi người các dòng N · NL · TC · XK (công khoán) · HCĐ (bắt buộc cột Mã NV)</div></div>
            <FileButton accept=".xlsx,.xls" onFile={onFile('cn')} className="btn primary">Chọn file</FileButton>
          </div>
        </div>
      )}
      {!editable && <div className="note warn">Kỳ đang ở trạng thái chờ duyệt hoặc đã khóa (hoặc bạn không có quyền sửa) nên không nhập được dữ liệu.</div>}

      {check && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div><Badge kind={SRC[check.kind][1]}>{SRC[check.kind][0]}</Badge> <b>{check.file}</b> <span className="sub">· sheet "{check.sheet}" · {check.total} người</span></div>
            <div className="sub">Chưa ghi gì vào kỳ – kiểm tra rồi bấm Ghi</div>
          </div>
          <div className="grid4">
            <div className="card kpi"><div className="sub">Tổng công</div><div className="v">{pvTotal('cong_tt')}</div></div>
            {check.kind === 'cn' && <div className="card kpi"><div className="sub">Công khoán (XK)</div><div className="v">{pvTotal('cong_khoan')}</div></div>}
            <div className="card kpi"><div className="sub">Nghỉ lễ</div><div className="v">{pvTotal('le')}</div></div>
            <div className="card kpi"><div className="sub">Tăng ca (giờ)</div><div className="v">{pvTotal('tc')}</div></div>
            <div className="card kpi"><div className="sub">HCĐ (giờ)</div><div className="v">{pvTotal('hcd')}</div></div>
          </div>
          {!!check.errors.length && (
            <div className="note err"><b>{check.errors.length} lỗi – không nhận dữ liệu của cả file. Sửa file rồi nhập lại</b>
              {check.errors.slice(0, 30).map((e) => <div key={e}>{e}</div>)}{check.errors.length > 30 && <div>… và {check.errors.length - 30} lỗi khác</div>}</div>
          )}
          {!!check.warnings.length && (
            <div className="note warn"><b>Cảnh báo – vẫn ghi được</b>
              {check.warnings.slice(0, 30).map((e) => <div key={e}>{e}</div>)}{check.warnings.length > 30 && <div>… và {check.warnings.length - 30} cảnh báo khác</div>}</div>
          )}
          {!!check.unknownSites.length && (
            <div className="note info" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <b>{check.unknownSites.length} địa điểm mới – chọn nhóm để tính công dự án (lưu luôn vào Danh mục nhân sự › Địa điểm làm việc)</b>
              {check.unknownSites.map((s) => (
                <label key={s} className="row" style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
                  <span style={{ color: 'var(--text)' }}>{s}</span>
                  <select value={check.siteChoice[s]} onChange={(e) => setCheck({ ...check, siteChoice: { ...check.siteChoice, [s]: e.target.value } })} aria-label={`Nhóm của ${s}`}>
                    <option value="">– Chọn nhóm –</option>{Object.entries(KHU_VUC).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </label>
              ))}
            </div>
          )}
          <div className="scroll" style={{ maxHeight: 360 }}>
            <table className="t">
              <thead><tr><th>Dòng</th><th>Mã NV</th><th>Họ tên</th><th className="n">Công</th>{check.kind === 'cn' && <th className="n">Công khoán</th>}<th className="n">Nghỉ lễ</th><th className="n">x</th><th className="n">TC (giờ)</th><th className="n">HCĐ (giờ)</th>{check.kind === 'cbnv' && <><th className="n">DA trong HN</th><th className="n">DA ngoài HN</th></>}</tr></thead>
              <tbody>{preview.map(({ p, emp, s }) => (
                <tr key={emp.id}><td>{p.row}</td><td>{emp.code}</td><td>{emp.full_name}</td><td className="n">{num(s.cong_tt)}</td>{check.kind === 'cn' && <td className="n">{num(s.cong_khoan)}</td>}<td className="n">{num(s.le)}</td><td className="n">{num(s.khong_luong)}</td>
                  <td className="n">{num(s.tc)}</td><td className="n">{num(s.hcd)}</td>{check.kind === 'cbnv' && <><td className="n">{num(s.cong_da_trong_hn)}</td><td className="n">{num(s.cong_da_ngoai_hn)}</td></>}</tr>
              ))}</tbody>
            </table>
          </div>
          <div className="row">
            <AsyncButton className="btn primary" onClick={save} disabled={!!check.errors.length || !!unclassified || !check.matched.length}>Ghi {check.matched.length} người vào kỳ {periodLabel(period)}</AsyncButton>
            <button className="btn" onClick={() => setCheck(null)}>Hủy</button>
            <span className="sub">{unclassified ? `Còn ${unclassified} địa điểm chưa chọn nhóm. ` : ''}Khi ghi: chỉ thay dữ liệu của những người có trong file; người khác giữ nguyên. Phép năm & công tác lấy từ đơn đã duyệt.</span>
          </div>
        </div>
      )}

      <div className="card flush">
        <div className="row" style={{ padding: '12px 14px', justifyContent: 'space-between' }}>
          <div className="row">
            <div className="seg">
              <button className={tab === 'cong' ? 'on' : ''} onClick={() => setTab('cong')}>Bảng chấm công</button>
              <button className={tab === 'tc' ? 'on' : ''} onClick={() => setTab('tc')}>Bảng tăng ca</button>
            </div>
            <span className="sub">Nhóm theo:</span>
            <div className="seg">
              <button className={group === 'dept' ? 'on' : ''} onClick={() => setGroup('dept')}>Phòng ban</button>
              <button className={group === 'pos' ? 'on' : ''} onClick={() => setGroup('pos')}>Chức vụ</button>
            </div>
            <select value={src} onChange={(e) => setSrc(e.target.value)} aria-label="Loại"><option value="">CBNV + Công nhân</option><option value="cbnv">Chỉ CBNV</option><option value="cn">Chỉ Công nhân</option></select>
          </div>
          <div className="row">
            {editable && tab === 'cong' && !!d?.ts.length && <AsyncButton className="btn sm" onClick={syncLeaves}>Cập nhật phép & công tác từ đơn</AsyncButton>}
            {editable && canTsDel && !!d?.ts.length && (
              <DeleteMenu items={[
                { label: 'Xóa tăng ca cả kỳ', sub: 'Giữ ngày công, giờ tăng ca & HCĐ về 0', onClick: () => setDel({ kind: 'tc', ids: null }) },
                { label: 'Xóa chấm công cả kỳ', sub: 'Xóa công, tăng ca, chi tiết ngày', onClick: () => setDel({ kind: 'cong', ids: null }) },
              ]} />
            )}
            <input data-filter placeholder="Tìm theo mã, tên… (F5)" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Tìm nhân viên" />
          </div>
        </div>
        {editable && <SelectBar sel={sel} actions={[
          { label: 'Xóa tăng ca', onClick: () => setDel({ kind: 'tc', ids: sel.list }) },
          ...(canTsDel ? [{ label: 'Xóa chấm công', onClick: () => setDel({ kind: 'cong', ids: sel.list }) }] : []),
        ]} />}
        {tab === 'tc' && <div className="sub" style={{ padding: '0 14px 10px' }}>Tăng ca CBNV tính theo giờ thực và nhân hệ số ở bảng lương (đợt sau); giờ tăng ca, HCĐ của công nhân trên bảng chấm công đã nhân hệ số nên không nhân thêm.</div>}
        {loading && !d ? <Loading /> : !(d?.ts || []).length ? <Empty>Kỳ này chưa có dữ liệu chấm công</Empty> : (
          <div className="scroll">
            <FilterNote tb={tb} unit="người" />
            <table className="t" ref={tb.ref}>
              <thead><tr>{editable && <th className="ck"><SelectAll sel={sel} ids={listIds} /></th>}<th aria-label="Mở" /><Th tb={tb} k="ma">Mã NV</Th><Th tb={tb} k="ten">Họ tên</Th><Th tb={tb} k="cv">Chức vụ</Th><Th tb={tb} k="loai">Loại</Th>{cols.map(([k, l]) => <Th key={k} tb={tb} k={k} className="n">{l}</Th>)}<Th tb={tb} k="ghi_chu">Ghi chú</Th></tr></thead>
              <tbody>
                {Object.entries(groups).sort().map(([g, rows]) => (
                  <Fragment key={g}>
                    <tr className="grp"><td colSpan={span}>{g} · {rows.length} người</td></tr>
                    {rows.map((r) => {
                      const isOpen = open === r.employee_id;
                      return (
                        <Fragment key={r.employee_id}>
                          <tr className={`click ${isOpen ? 'sel' : ''} ${cur.cls(pos.get(r.employee_id))}`} onMouseDown={() => cur.set(pos.get(r.employee_id))} onClick={() => setOpen(isOpen ? null : r.employee_id)} aria-expanded={isOpen}>
                            {editable && <td className="ck"><SelectBox sel={sel} id={r.employee_id} label={`Chọn ${r.e.code}`} /></td>}
                            <td>{isOpen ? '▾' : '▸'}</td><td>{r.e.code}</td><td>{r.e.full_name}</td><td>{d.P[r.e.position_id]}</td>
                            <td>{r.source ? <Badge kind={SRC[r.source][1]}>{SRC[r.source][0]}</Badge> : ''}</td>
                            {cols.map(([k]) => <td key={k} className="n">{num(val(r, k))}</td>)}<td>{r.note}</td>
                          </tr>
                          {isOpen && (
                            <tr><td colSpan={span} style={{ background: '#FBFCFE', padding: '12px 14px 16px 34px', whiteSpace: 'normal' }}>
                              {daysLoading ? <Loading /> : <DayGrid days={days} employeeId={r.employee_id} year={period.year} month={period.month} source={r.source} mode={tab} />}
                            </td></tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {del && (
        <ConfirmDelete
          title={`${del.kind === 'tc' ? 'Xóa tăng ca' : 'Xóa chấm công'} ${del.ids ? `${del.ids.length} người` : `cả kỳ ${periodLabel(period)}`}?`}
          typeText={del.ids ? null : periodLabel(period)}
          button={`Xóa ${del.ids ? del.ids.length : d.ts.length} người`}
          onConfirm={() => doDelete(del)} onClose={() => setDel(null)}>
          {del.kind === 'tc'
            ? <div>Giờ tăng ca và HCĐ của <b>{del.ids ? del.ids.length : d.ts.length} người</b> sẽ về 0 (cả bảng tổng và chi tiết từng ngày). Ngày công giữ nguyên.</div>
            : <div>Sẽ xóa của <b>{del.ids ? del.ids.length : d.ts.length} người</b>: ngày công, tăng ca và chi tiết từng ngày của kỳ {periodLabel(period)}.</div>}
        </ConfirmDelete>
      )}
    </>
  );
}
