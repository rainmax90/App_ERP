import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { sb } from '../lib/supabase'
import { useApp } from '../context'
import { PageHead, WorkspacePage } from '../components/templates'

const count = (t: string, f?: (b: any) => any) => {
  let b: any = sb.from(t).select('*', { count: 'exact', head: true })
  if (f) b = f(b)
  return b.then((r: any) => r.count ?? 0)
}
// Ngày theo giờ máy (toISOString là giờ quốc tế → lệch về hôm trước từ 0h–7h sáng ở Việt Nam)
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** ① Trang phân hệ: Hành chính – Nhân sự (theo mockup H1, phần lương làm ở đợt sau) */
export default function HrHome() {
  const { perm } = useApp()
  const [n, setN] = useState<Record<string, any>>({})
  useEffect(() => {
    const today = new Date(), in30 = new Date(Date.now() + 30 * 864e5)
    Promise.all([
      perm('hr', 'view') ? count('employees', (b) => b.neq('status', 'nghi_viec')) : null,
      perm('hr', 'view') ? count('employees', (b) => b.eq('status', 'thu_viec')) : null,
      perm('leave', 'view') ? count('leave_requests', (b) => b.eq('status', 'cho_duyet')) : null,
      perm('hr', 'view') ? count('contracts', (b) => b.gte('end_date', iso(today)).lte('end_date', iso(in30))) : null,
      perm('timesheet', 'view') ? sb.from('hr_periods').select('year, month, status').order('year', { ascending: false }).order('month', { ascending: false }).limit(1).then((r: any) => r.data?.[0]) : null,
    ]).then(([nv, tv, don, hd, ky]) => setN({ nv, tv, don, hd, ky }))
  }, [])
  const v = (x: any) => (x === null ? '—' : x ?? '…')
  const ky = n.ky ? `${String(n.ky.month).padStart(2, '0')}/${n.ky.year}` : n.ky === null ? '—' : 'Chưa có'

  return (
    <WorkspacePage
      head={<PageHead title="Hành chính – Nhân sự" sub="Hồ sơ nhân viên · Chấm công & tăng ca · Nghỉ phép & công tác (chuyển từ HRM V2.0)" />}
      kpis={[
        { label: 'Nhân viên đang làm', value: v(n.nv), sub: n.tv ? `${n.tv} người thử việc` : undefined },
        { label: 'Đơn chờ duyệt', value: v(n.don), warn: n.don > 0 },
        { label: 'Hợp đồng hết hạn trong 30 ngày', value: v(n.hd), warn: n.hd > 0 },
        { label: 'Kỳ công mới nhất', value: ky, sub: n.ky ? (n.ky.status === 'khoa' ? 'Đã khóa' : 'Đang nhập liệu') : undefined },
      ]}
      shortcuts={[
        { label: 'Hồ sơ nhân viên', sub: 'Thông tin, CCCD, hợp đồng, tài khoản', to: '/hr/nhan-vien' },
        { label: 'Chấm công & tăng ca', sub: 'Nhập BCC Cán bộ / Công nhân theo kỳ', to: '/hr/cham-cong' },
        { label: 'Nghỉ phép & công tác', sub: 'Duyệt đơn, phép năm còn lại', to: '/hr/nghi-phep' },
        { label: 'Của tôi', sub: 'Hồ sơ của tôi, gửi đơn nghỉ phép', to: '/hr/cua-toi' },
      ].filter((s) => s.to === '/hr/cua-toi' || perm(({ '/hr/nhan-vien': 'hr', '/hr/cham-cong': 'timesheet', '/hr/nghi-phep': 'leave' } as any)[s.to], 'view'))}
      side={
        <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h2>Quy trình kỳ công</h2>
          <div className="alert-row"><b>1. Tạo kỳ</b><span>Tháng + công định mức (gợi ý: số ngày của tháng − 4).</span></div>
          <div className="alert-row"><b>2. Nhập BCC</b><span>File máy chấm công (CBNV) hoặc sheet "BCC chi tiết NM" (công nhân). Phép năm, công tác lấy từ đơn đã duyệt.</span></div>
          <div className="alert-row amber"><b>3. Khóa kỳ</b><span>Người có tích Duyệt ở Chấm công khóa kỳ; khóa rồi không sửa được (mở lại được).</span></div>
          <div className="alert-row"><b>Sau</b><span>Bảng lương, thuế TNCN, phiếu lương: đợt sau. <Link to="/hr/danh-muc/chuc-vu">Danh mục nhân sự</Link></span></div>
        </section>
      }
    />
  )
}
