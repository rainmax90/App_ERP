import { useEffect, useState } from 'react'
import { sb } from '../../lib/supabase'
import { PageHead, WorkspacePage } from '../../components/templates'

const count = (t: string, f?: (b: any) => any) => {
  let b: any = sb.from(t).select('id', { count: 'exact', head: true })
  if (f) b = f(b)
  return b.then((r: any) => r.count ?? 0)
}

/** ① Trang phân hệ: Danh mục chung */
export default function CatalogHome() {
  const [n, setN] = useState<Record<string, number>>({})
  useEffect(() => {
    Promise.all([
      count('partners', (b) => b.eq('is_customer', true)), count('partners', (b) => b.eq('is_supplier', true)),
      count('projects', (b) => b.eq('active', true)), count('departments'), count('items'),
    ]).then(([kh, ncc, da, pb, dvt]) => setN({ kh, ncc, da, pb, dvt }))
  }, [])

  return (
    <WorkspacePage
      head={<PageHead title="Danh mục chung" sub="Nhập một nơi, mọi phân hệ dùng chung" />}
      kpis={[
        { label: 'Khách hàng', value: n.kh ?? '…' },
        { label: 'Nhà cung cấp', value: n.ncc ?? '…' },
        { label: 'Dự án đang chạy', value: n.da ?? '…' },
        { label: 'Phòng ban', value: n.pb ?? '…' },
        { label: 'Mã vật tư', value: n.dvt ?? '…' },
      ]}
      shortcuts={[
        { label: 'Khách hàng & NCC', sub: 'CĐT, tổng thầu, nhà cung cấp', to: '/catalog/partners' },
        { label: 'Dự án, vị trí, hạng mục', sub: 'Cây vị trí nhiều cấp, mã T1.T05.CH01', to: '/catalog/projects' },
        { label: 'Danh mục vật tư', sub: 'Mã đá, vật tư chính / phụ', to: '/catalog/items' },
        { label: 'Phòng ban', sub: 'Theo sơ đồ tổ chức', to: '/catalog/departments' },
        { label: 'Danh mục khác', sub: 'ĐVT, tổ đội, lý do hủy, chi phí, kho', to: '/catalog/small' },
      ]}
      side={
        <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h2>Quy tắc</h2>
          <div className="alert-row"><b>Nhập một nơi</b><span>Phân hệ khác chỉ chọn từ danh mục, không gõ lại.</span></div>
          <div className="alert-row amber"><b>Xóa</b><span>Chưa phát sinh thì xóa được (tích rồi F8). Đã dùng ở dự án, phiếu… thì không xóa.</span></div>
          <div className="alert-row"><b>Nhật ký</b><span>Mọi thay đổi đều ghi lại người sửa và thời điểm.</span></div>
        </section>
      }
    />
  )
}
