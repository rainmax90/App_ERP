// "Việc cần xử lý" ở trang chủ: mỗi người chỉ thấy việc thuộc quyền mình (đếm nhanh, bấm để mở danh sách đã lọc).
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Empty } from 'antd'
import dayjs from 'dayjs'
import { sb } from '../lib/supabase'
import { useApp } from '../context'

type Rule = { need: [string, 'view' | 'edit' | 'approve']; label: string; to: string; red?: boolean; count: () => PromiseLike<{ count: number | null }> }
const head = (t: string) => sb.from(t).select('*', { count: 'exact', head: true })

export function Alerts() {
  const { perm } = useApp()
  const [rows, setRows] = useState<{ label: string; to: string; n: number; red?: boolean }[] | null>(null)
  useEffect(() => {
    const today = dayjs().format('YYYY-MM-DD'), in30 = dayjs().add(30, 'day').format('YYYY-MM-DD')
    const RULES: Rule[] = [
      { need: ['leave', 'approve'], label: 'Đơn nghỉ phép / công tác chờ duyệt', to: '/hr/nghi-phep', count: () => head('leave_requests').eq('status', 'cho_duyet') },
      { need: ['purchase', 'approve'], label: 'Đơn mua hàng chờ duyệt (Nháp)', to: '/d/purchase-orders?status=draft', count: () => head('purchase_orders').eq('status', 'draft') },
      { need: ['factory', 'approve'], label: 'Lệnh sản xuất chờ phát lệnh', to: '/d/production?status=planned', count: () => head('production_orders').eq('status', 'planned') },
      { need: ['settlement', 'approve'], label: 'Thanh toán tổ đội chờ duyệt', to: '/d/crew-settlements?status=submitted', count: () => head('crew_settlements').eq('status', 'submitted') },
      { need: ['settlement', 'view'], label: 'Đề nghị thanh toán chờ CĐT xác nhận', to: '/d/claims?status=submitted', count: () => head('payment_claims').eq('status', 'submitted') },
      { need: ['settlement', 'view'], label: 'Hợp đồng CĐT đến hạn hoàn thành trong 30 ngày', to: '/d/contracts?status=active', red: true, count: () => head('sales_contracts').eq('status', 'active').lte('end_date', in30) },
      { need: ['warehouse', 'edit'], label: 'Phiếu Tổng kho nháp chưa ghi sổ', to: '/d/wh?status=draft', count: () => head('wh_vouchers').eq('status', 'draft') },
      { need: ['warehouse', 'view'], label: 'PO cấp vật tư Ban Thi công chờ Tổng kho cấp', to: '/d/wh?type=XDA', count: () => head('pos').in('status', ['sent', 'supplying']) },
      { need: ['purchase', 'view'], label: 'Đơn mua quá ngày dự kiến về', to: '/purchase/report', red: true, count: () => head('purchase_orders').in('status', ['approved', 'ordered']).lt('expected_date', today) },
      { need: ['purchase', 'view'], label: 'Lô hàng nhập khẩu đã về cảng, chưa thông quan', to: '/d/shipments?status=arrived', count: () => head('import_shipments').eq('status', 'arrived') },
      { need: ['sales', 'view'], label: 'Việc chăm sóc khách hàng đến hạn', to: '/sales', red: true, count: () => head('sales_activities').lte('next_date', today).gte('next_date', dayjs().subtract(30, 'day').format('YYYY-MM-DD')) },
      { need: ['hr', 'view'], label: 'Hợp đồng lao động hết hạn trong 30 ngày', to: '/hr/nhan-vien', red: true, count: () => head('contracts').gte('end_date', today).lte('end_date', in30) },
      { need: ['payroll', 'approve'], label: 'Bảng lương đã tính, chờ khóa', to: '/hr/luong', count: () => head('payrolls').eq('status', 'draft') },
    ]
    const mine = RULES.filter((r) => perm(r.need[0], r.need[1]))
    Promise.all(mine.map((r) => Promise.resolve(r.count()).then((x) => x.count ?? 0).catch(() => 0)))
      .then((ns) => setRows(mine.map((r, i) => ({ label: r.label, to: r.to, n: ns[i], red: r.red })).filter((x) => x.n > 0)))
  }, [])
  return (
    <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 8 }} aria-label="Việc cần xử lý">
      <h2>Việc cần xử lý</h2>
      {rows === null ? <small style={{ color: '#5B635D' }}>Đang kiểm tra…</small>
        : !rows.length ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có việc tồn đọng" />
        : rows.map((r) => <Link key={r.label} to={r.to} className={'alert-row' + (r.red ? ' red' : '')}><b>{r.n} · {r.label}</b></Link>)}
    </section>
  )
}
