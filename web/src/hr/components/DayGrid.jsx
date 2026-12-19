// Lưới chấm công theo ngày của 1 người trong 1 tháng (V1.4) – dùng chung cho màn Quản trị và Cổng nhân viên
// V2.0: tự tô màu ngày có đơn đã duyệt (xanh = vẫn tính công: phép năm, công tác; đỏ = trừ công: ốm đau, không lương)
import { useState } from 'react';
import { dmy, num, LEAVE_TYPE } from '../lib/format';
import { fetchAll } from '../lib/supabase';
import { LEAVE_COLOR, leaveDayMap } from '../lib/bcc';
import { useLoad } from './ui';

const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const LINES = {
  cong: [['cong', 'Công'], ['ck', 'Công khoán'], ['nl', 'Nghỉ lễ'], ['hcd_gio', 'HCĐ (giờ)']],
  tc: [['tc_gio', 'Tăng ca (giờ)'], ['hcd_gio', 'HCĐ (giờ)']],
  all: [['cong', 'Công'], ['ck', 'Công khoán'], ['nl', 'Nghỉ lễ'], ['tc_gio', 'Tăng ca (giờ)'], ['hcd_gio', 'HCĐ (giờ)']],
};

// days: các dòng của bảng timesheet_days; mode: 'cong' | 'tc' | 'all'; employeeId: để đọc đơn đã duyệt trong tháng
export default function DayGrid({ days, employeeId, year, month, source, mode = 'all' }) {
  const [sel, setSel] = useState(null);
  const [hov, setHov] = useState(null); // ngày có đơn đang rê chuột
  const n = new Date(year, month, 0).getDate();
  const mm = String(month).padStart(2, '0');
  const [reqs] = useLoad(async () => (employeeId ? fetchAll('leave_requests', 'type, from_date, to_date, days, reason, decided_at',
    (x) => x.eq('employee_id', employeeId).eq('status', 'da_duyet').in('type', Object.keys(LEAVE_COLOR))
      .lte('from_date', `${year}-${mm}-${n}`).gte('to_date', `${year}-${mm}-01`).order('from_date')) : []), [employeeId, year, month]);
  const LV = leaveDayMap(reqs, year, month);
  const D = Object.fromEntries((days || []).map((d) => [d.day, d]));
  // Chỉ hiện dòng có số liệu (luôn hiện dòng đầu)
  const lines = LINES[mode].filter(([k], i) => i === 0 || Object.values(D).some((d) => Number(d[k])));
  const wd = (d) => new Date(year, month - 1, d).getDay();
  const cell = (d, k) => {
    const r = D[d];
    if (!r) return '';
    if (k === 'cong' && r.ky_hieu) return r.ky_hieu;
    return Number(r[k]) ? num(r[k]) : '';
  };
  const total = (k) => Object.values(D).reduce((s, r) => s + (Number(r[k]) || 0), 0);
  const cur = sel || hov; // ô đang xem: ô đã bấm, nếu không thì ô có đơn đang rê chuột
  const r = cur && D[cur];
  const lv = cur && LV[cur];
  const lvText = (q) => `${LEAVE_TYPE[q.type]} · đơn ${dmy(q.from_date)} – ${dmy(q.to_date)} (${num(q.days)} ngày)${q.reason ? ` · Lý do: ${q.reason}` : ''}${q.decided_at ? ` · Duyệt ${dmy(q.decided_at.slice(0, 10))}` : ''}`;

  if (!days?.length) return <div className="sub" style={{ padding: '8px 0' }}>Kỳ này không có chi tiết theo ngày (nhập bằng bảng tổng trước V1.4).</div>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div className="scroll" style={{ maxHeight: 'none' }}>
        <table className="t daygrid">
          <thead>
            <tr><th>Ngày</th>{Array.from({ length: n }, (_, i) => <th key={i} className={wd(i + 1) === 0 ? 'sun' : ''}>{i + 1}<br />{WD[wd(i + 1)]}</th>)}<th className="n">Tổng</th></tr>
          </thead>
          <tbody>
            {lines.map(([k, label]) => (
              <tr key={k}>
                <td><b>{label}</b></td>
                {Array.from({ length: n }, (_, i) => {
                  const d = i + 1; const v = cell(d, k);
                  const q = LV[d];
                  const cls = [wd(d) === 0 && 'sun', (v === 'x' || v === 'P') && 'mark', q && `lv-${LEAVE_COLOR[q.type]}`, sel === d && 'on'].filter(Boolean).join(' ');
                  return (
                    <td key={d} className={cls} onMouseEnter={() => q && setHov(d)} onMouseLeave={() => setHov(null)}>
                      <button type="button" onClick={() => setSel(sel === d ? null : d)} aria-label={`${label} ngày ${d}${q ? ` – ${LEAVE_TYPE[q.type]}` : ''}`}>{v}</button>
                    </td>
                  );
                })}
                <td className="n"><b>{num(total(k))}</b></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {cur && (
        <div className={`note ${lv ? (LEAVE_COLOR[lv.type] === 'co_cong' ? 'ok' : 'err') : 'info'}`} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <b>{WD[wd(cur)]}, {String(cur).padStart(2, '0')}/{mm}/{year}</b>
          {lv && <div>{lvText(lv)}</div>}
          {!r && !lv && <div>Không có dữ liệu ngày này</div>}
          {r?.ky_hieu === 'x' && <div>Nghỉ không lương (x)</div>}
          {r?.ky_hieu === 'P' && <div>P – phạt, không tính công (tiền phạt ở khoản Phạt)</div>}
          {r && source === 'cbnv' && (r.shifts || []).map((s, i) => (
            <div key={i}>
              {s.ca} · {s.vao || '?'} – {s.ra || '?'}
              {Number(s.tc_gio) ? ` · tăng ca ${num(s.tc_gio)} giờ` : ` · ${num(s.cong)} công`}
              {Number(s.muon) ? ` · đi muộn ${s.muon} phút` : ''}{Number(s.som) ? ` · về sớm ${s.som} phút` : ''}
            </div>
          ))}
          {r && source !== 'cbnv' && !r.ky_hieu && (
            <div>Công {num(r.cong)}{Number(r.ck) ? ` · Công khoán ${num(r.ck)}` : ''} · Nghỉ lễ {num(r.nl)} · Tăng ca {num(r.tc_gio)} giờ · HCĐ {num(r.hcd_gio)} giờ</div>
          )}
        </div>
      )}
      <div className="sub" style={{ fontSize: 12 }}>
        1 / 0,5 = công · x = nghỉ không lương · P = phạt (không công) · dòng Tăng ca, HCĐ tính bằng giờ · ô xám = Chủ nhật · bấm vào 1 ô để xem chi tiết ngày
        <br />Đơn đã duyệt:<span className="lv-swatch" style={{ background: 'var(--ok-s)', border: '1px solid var(--ok)' }} />Phép năm, Công tác (vẫn tính công)
        <span className="lv-swatch" style={{ background: 'var(--err-s)', border: '1px solid var(--err)' }} />Ốm đau, Nghỉ không lương (trừ công) · rê chuột vào ô màu để xem đơn
        {source === 'cn' && ' · Giờ tăng ca, HCĐ của công nhân là giờ đã nhân hệ số'}
      </div>
    </div>
  );
}
