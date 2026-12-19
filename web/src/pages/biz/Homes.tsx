// Trang tổng quan (mẫu ① WorkspacePage) của các phân hệ nghiệp vụ: chỉ số cần chú ý + lối tắt.
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Empty } from 'antd'
import dayjs from 'dayjs'
import { sb, fetchAll } from '../../lib/supabase'
import { fmtDate, fmtMoney, fmtQty } from '../../lib/format'
import { PageHead, WorkspacePage } from '../../components/templates'
import type { Kpi, Shortcut } from '../../components/templates'
import { useApp } from '../../context'
import { PROB } from '../../docs/defs'

const cnt = async (table: string, f: (b: any) => any = (b) => b) => {
  const { count } = await f(sb.from(table).select('id', { count: 'exact', head: true }))
  return count ?? 0
}
const I = {
  doc: 'M6 3h9l5 5v13H6zM14 3v6h6', list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01', chart: 'M4 20V10M10 20V4M16 20v-8M22 20H2',
  plus: 'M12 5v14M5 12h14', users: 'M9 11a3 3 0 100-6 3 3 0 000 6M3 20a6 6 0 0112 0', box: 'M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10',
}

function Home({ title, sub, load, shortcuts, main }: { title: string; sub: string; load: () => Promise<Kpi[]>; shortcuts: Shortcut[]; main?: ReactNode }) {
  const [kpis, setKpis] = useState<Kpi[]>([])
  useEffect(() => { load().then(setKpis).catch(() => setKpis([])) }, [])
  return <WorkspacePage head={<PageHead title={title} sub={sub} />} kpis={kpis.length ? kpis : undefined} shortcuts={shortcuts} main={main} />
}

// ---------- Kinh doanh ----------
export function SalesHome() {
  const { perm } = useApp()
  const [opps, setOpps] = useState<any[]>([])
  const [todo, setTodo] = useState<any[]>([])
  useEffect(() => {
    fetchAll(() => sb.from('opportunities').select('id, no, name, status, est_value, probability, expected_date')).then(setOpps).catch(() => {})
    sb.from('sales_activities').select('id, next_date, next_action, content, opportunity_id').not('next_date', 'is', null)
      .lte('next_date', dayjs().add(7, 'day').format('YYYY-MM-DD')).gte('next_date', dayjs().subtract(30, 'day').format('YYYY-MM-DD'))
      .order('next_date').limit(20).then(({ data }) => setTodo(data || []))
  }, [])
  const open = opps.filter((o) => !['won', 'lost'].includes(o.status))
  const weighted = open.reduce((s, o) => s + Number(o.est_value || 0) * (o.probability ?? PROB[o.status]) / 100, 0)
  const y = dayjs().year()
  const won = opps.filter((o) => o.status === 'won' && dayjs(o.expected_date || undefined).year() === y)
  const stages: [string, string][] = [['lead', 'Tiếp cận'], ['survey', 'Khảo sát'], ['quote', 'Báo giá'], ['bid', 'Đấu thầu'], ['negotiate', 'Thương thảo']]
  return (
    <WorkspacePage head={<PageHead title="Kinh doanh & Đấu thầu" sub="Khách hàng, CĐT, dự án tiềm năng, báo giá – theo dõi đến khi ký hợp đồng" />}
      kpis={[
        { label: 'Dự án đang theo', value: open.length },
        { label: 'Giá trị kỳ vọng', value: fmtMoney(Math.round(weighted)), sub: 'Giá trị × khả năng thắng' },
        { label: `Thắng năm ${y}`, value: won.length, sub: fmtMoney(won.reduce((s, o) => s + Number(o.est_value || 0), 0)) + ' đ' },
        { label: 'Việc chăm sóc đến hạn', value: todo.filter((t) => t.next_date <= dayjs().format('YYYY-MM-DD')).length, warn: todo.some((t) => t.next_date < dayjs().format('YYYY-MM-DD')) },
      ]}
      shortcuts={[
        { label: 'Dự án tiềm năng', sub: 'Theo giai đoạn', to: '/d/opportunities', icon: I.doc },
        ...(perm('sales', 'edit') ? [{ label: '+ Dự án tiềm năng', to: '/d/opportunities/new', icon: I.plus }] : []),
        { label: 'Báo giá & dự thầu', to: '/d/quotations', icon: I.list },
        { label: 'Nhật ký chăm sóc', to: '/d/activities', icon: I.list },
        { label: 'Người liên hệ', to: '/d/contacts', icon: I.users },
        { label: 'Khách hàng & CĐT', sub: 'Danh mục chung', to: '/catalog/partners', icon: I.users },
      ]}
      main={<section className="card card-pad"><h2>Phễu dự án (đang theo)</h2>
        <div className="facts" style={{ marginTop: 12 }}>
          {stages.map(([k, l]) => { const xs = open.filter((o) => o.status === k); return (
            <Link key={k} to={`/d/opportunities?status=${k}`} className="fact" style={{ textDecoration: 'none', color: 'inherit' }}>
              <div className="l">{l} · {xs.length}</div><div className="v">{fmtMoney(xs.reduce((s, o) => s + Number(o.est_value || 0), 0))}</div>
            </Link>) })}
        </div></section>}
      side={<section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}><h2>Việc cần làm (7 ngày tới)</h2>
        {!todo.length ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có việc đến hạn" />
          : todo.map((t) => <Link key={t.id} to={`/d/activities/${t.id}`} className={'alert-row' + (t.next_date < dayjs().format('YYYY-MM-DD') ? ' red' : '')}>
            <b>{fmtDate(t.next_date)} · {t.next_action || 'Liên hệ lại'}</b><span>{t.content}</span></Link>)}
      </section>} />
  )
}

// ---------- Thiết kế – BOQ ----------
export const DesignHome = () => (
  <Home title="Thiết kế – BOQ" sub="Bảng khối lượng đá theo dự án; BOQ đã duyệt dùng cho hợp đồng CĐT và cấp vật tư"
    load={async () => [{ label: 'BOQ đang lập (Nháp)', value: await cnt('boqs', (b) => b.eq('status', 'draft')) }, { label: 'BOQ đã duyệt', value: await cnt('boqs', (b) => b.eq('status', 'approved')) }]}
    shortcuts={[{ label: 'Danh sách BOQ', to: '/d/boqs', icon: I.list }, { label: '+ BOQ mới', to: '/d/boqs/new', icon: I.plus }, { label: 'Dự án, vị trí, hạng mục', to: '/catalog/projects', icon: I.doc }]} />
)

// ---------- Thanh quyết toán ----------
export const SettlementHome = () => (
  <Home title="Thanh quyết toán" sub="Hợp đồng CĐT, nghiệm thu – đề nghị thanh toán từng đợt, quyết toán; thanh toán tổ đội"
    load={async () => [
      { label: 'Hợp đồng đang hiệu lực', value: await cnt('sales_contracts', (b) => b.eq('status', 'active')) },
      { label: 'Đề nghị chờ CĐT xác nhận', value: await cnt('payment_claims', (b) => b.eq('status', 'submitted')), warn: true },
      { label: 'Đề nghị đang lập', value: await cnt('payment_claims', (b) => b.eq('status', 'draft')) },
      { label: 'Tổ đội chờ duyệt', value: await cnt('crew_settlements', (b) => b.eq('status', 'submitted')) },
    ]}
    shortcuts={[{ label: 'Hợp đồng CĐT', to: '/d/contracts', icon: I.doc }, { label: 'Nghiệm thu & đề nghị TT', to: '/d/claims', icon: I.list },
      { label: 'Thanh toán tổ đội', to: '/d/crew-settlements', icon: I.users }, { label: 'Tổng hợp hợp đồng', to: '/settlement/report', icon: I.chart }]} />
)

// ---------- Mua hàng ----------
export const PurchaseHome = () => (
  <Home title="Mua hàng – XNK" sub="Đơn mua trong nước, nhập khẩu; theo dõi lô hàng đến khi nhập kho"
    load={async () => [
      { label: 'Đơn chờ duyệt (Nháp)', value: await cnt('purchase_orders', (b) => b.eq('status', 'draft')) },
      { label: 'Đơn đang chờ hàng', value: await cnt('purchase_orders', (b) => b.in('status', ['approved', 'ordered'])) },
      { label: 'Lô hàng đang về', value: await cnt('import_shipments', (b) => b.in('status', ['shipping', 'arrived', 'cleared'])) },
    ]}
    shortcuts={[{ label: 'Đơn mua hàng', to: '/d/purchase-orders', icon: I.doc }, { label: '+ Đơn mua', to: '/d/purchase-orders/new', icon: I.plus },
      { label: 'Lô hàng nhập khẩu', to: '/d/shipments', icon: I.box }, { label: 'Hàng chưa về đủ', to: '/purchase/report', icon: I.chart }, { label: 'Nhà cung cấp', to: '/catalog/partners', icon: I.users }]} />
)

// ---------- Tổng kho ----------
export const WarehouseHome = () => (
  <Home title="Tổng kho" sub="Nhập – xuất – chuyển kho đá khối, đá tấm, thành phẩm theo số lượng và số lô / kiện"
    load={async () => {
      const m0 = dayjs().startOf('month').format('YYYY-MM-DD')
      return [
        { label: 'Phiếu nháp chưa ghi sổ', value: await cnt('wh_vouchers', (b) => b.eq('status', 'draft')), warn: true },
        { label: 'Phiếu ghi sổ tháng này', value: await cnt('wh_vouchers', (b) => b.eq('status', 'posted').gte('date', m0)) },
        { label: 'Đơn mua chờ nhập', value: await cnt('purchase_orders', (b) => b.in('status', ['approved', 'ordered'])) },
        { label: 'PO thi công chờ cấp', value: await cnt('pos', (b) => b.in('status', ['sent', 'supplying'])) },
      ]
    }}
    shortcuts={[{ label: 'Tồn kho & thẻ kho', to: '/wh/stock', icon: I.chart }, { label: 'Tất cả phiếu', to: '/d/wh', icon: I.list },
      { label: 'Nhập mua', to: '/d/wh?type=NM', icon: I.plus }, { label: 'Xuất cho dự án', to: '/d/wh?type=XDA', icon: I.box },
      { label: 'Chuyển kho', to: '/d/wh?type=CK', icon: I.box }, { label: 'Kiểm kê', to: '/d/wh?type=KK', icon: I.doc }]} />
)

// ---------- Nhà máy ----------
export function FactoryHome() {
  return (
    <Home title="Nhà máy" sub="Lệnh sản xuất, sản lượng theo ca – công đoạn, tỷ lệ hỏng"
      load={async () => {
        const m0 = dayjs().startOf('month').format('YYYY-MM-DD')
        const logs = await fetchAll(() => sb.from('production_logs').select('qty_ok, qty_scrap, stage').gte('date', m0))
        const ok = logs.filter((l) => l.stage === 'Hoàn thiện – đóng kiện').reduce((s, l) => s + Number(l.qty_ok), 0)
        const sc = logs.reduce((s, l) => s + Number(l.qty_scrap), 0), all = logs.reduce((s, l) => s + Number(l.qty_ok), 0) + sc
        return [
          { label: 'Lệnh đang sản xuất', value: await cnt('production_orders', (b) => b.in('status', ['released', 'in_progress'])) },
          { label: 'Hoàn thiện tháng này', value: fmtQty(ok) },
          { label: 'Tỷ lệ hỏng tháng này', value: all ? fmtQty((sc / all) * 100) + '%' : '—', warn: all > 0 && sc / all > 0.05 },
        ]
      }}
      shortcuts={[{ label: 'Lệnh sản xuất', to: '/d/production', icon: I.doc }, { label: '+ Lệnh mới', to: '/d/production/new', icon: I.plus }, { label: 'Báo cáo sản lượng', to: '/production/report', icon: I.chart }]} />
  )
}
