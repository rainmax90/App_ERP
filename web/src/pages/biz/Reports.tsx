// Báo cáo của các phân hệ nghiệp vụ (chỉ xem; sửa ở chứng từ gốc). Mẫu ② ListPage + xuất Excel.
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { App as AntApp, Button, DatePicker, Drawer, Input, Select, Table } from 'antd'
import dayjs from 'dayjs'
import type { Dayjs } from 'dayjs'
import { sb, fetchAll } from '../../lib/supabase'
import { fmtDate, fmtMoney, fmtQty, viCompare } from '../../lib/format'
import { exportExcel } from '../../btc/lib/excel'
import { ListPage, PageHead } from '../../components/templates'
import { refLabel, useLookupTable, useRefMaps } from '../../docs/lookup'

const TYPE: Record<string, string> = { NM: 'Nhập mua', NSX: 'Nhập TP sản xuất', NTL: 'Nhập trả lại', XDA: 'Xuất cho dự án', XSX: 'Xuất cho SX', XB: 'Xuất bán', XH: 'Xuất hủy', CK: 'Chuyển kho', KK: 'Kiểm kê' }
const useLoad = <T,>(fn: () => Promise<T[]>, deps: any[]) => {
  const { message } = AntApp.useApp()
  const [rows, setRows] = useState<T[]>([]), [loading, setLoading] = useState(true)
  useEffect(() => { setLoading(true); fn().then(setRows).catch((e) => message.error(e.message)).finally(() => setLoading(false)) }, deps)
  return [rows, loading] as const
}

// ---------- Tồn kho & thẻ kho (Tổng kho) ----------
export function WhStock() {
  const [wh, setWh] = useState<string | undefined>()
  const [text, setText] = useState('')
  const [card, setCard] = useState<any>(null)
  const whs = useLookupTable('warehouses').filter((w) => w.kind === 'central')
  const maps = useRefMaps(['items', 'units', 'warehouses'])
  const [rows, loading] = useLoad(() => fetchAll(() => { let b: any = sb.from('v_wh_stock').select('*'); if (wh) b = b.eq('warehouse_id', wh); return b.order('item_id') }), [wh])
  const view = useMemo(() => {
    const t = text.trim().toLowerCase()
    return rows.map((r: any) => ({ ...r, id: `${r.warehouse_id}|${r.item_id}|${r.lot_no}`, item: maps.items?.get(r.item_id) }))
      .filter((r: any) => !t || `${r.item?.code} ${r.item?.name} ${r.lot_no}`.toLowerCase().includes(t))
      .sort((a: any, b: any) => viCompare(a.item?.code, b.item?.code))
  }, [rows, text, maps])
  const unit = (r: any) => maps.units?.get(r.item?.unit_id)?.name ?? ''
  const cols: any[] = [
    { title: 'Kho', render: (_: any, r: any) => maps.warehouses?.get(r.warehouse_id)?.name },
    { title: 'Mã', render: (_: any, r: any) => <b style={{ color: '#1F6B37' }}>{r.item?.code}</b> },
    { title: 'Tên vật tư / đá', render: (_: any, r: any) => r.item?.name },
    { title: 'Số lô / kiện', dataIndex: 'lot_no' },
    { title: 'Tồn', align: 'right', render: (_: any, r: any) => <b style={{ color: r.qty < 0 ? '#C62F28' : undefined }}>{fmtQty(r.qty)}</b> },
    { title: 'ĐVT', render: (_: any, r: any) => unit(r) },
  ]
  return (
    <>
      <ListPage head={<PageHead title="Tồn kho & thẻ kho" sub="Tính từ phiếu Tổng kho đã ghi sổ. Bấm vào dòng để xem thẻ kho."
        actions={<Button onClick={() => exportExcel('Ton-kho', [{ title: 'Kho', value: (r) => maps.warehouses?.get(r.warehouse_id)?.name }, { title: 'Mã', value: (r) => r.item?.code }, { title: 'Tên', value: (r) => r.item?.name }, { title: 'Số lô', key: 'lot_no' }, { title: 'Tồn', value: (r) => Number(r.qty) }, { title: 'ĐVT', value: unit }], view)}>Xuất Excel</Button>} />}
        toolbar={<div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Select allowClear placeholder="Mọi kho" value={wh} onChange={setWh} style={{ minWidth: 220 }} options={whs.map((w) => ({ value: w.id, label: w.name }))} />
          <Input allowClear placeholder="Tìm mã, tên, số lô…" value={text} onChange={(e) => setText(e.target.value)} style={{ maxWidth: 300 }} />
        </div>}
        table={{ loading, dataSource: view as any, columns: cols, onRow: (r: any) => ({ onClick: () => setCard(r), style: { cursor: 'pointer' } }) }}
        foot={`${view.length} dòng tồn`} />
      {card && <StockCard row={card} unit={unit(card)} onClose={() => setCard(null)} />}
    </>
  )
}
function StockCard({ row, unit, onClose }: { row: any; unit: string; onClose: () => void }) {
  const [rows, loading] = useLoad(() => fetchAll(() => sb.from('v_wh_moves').select('*').eq('warehouse_id', row.warehouse_id).eq('item_id', row.item_id).eq('lot_no', row.lot_no).order('date').order('no')), [row.id])
  let bal = 0
  const data = rows.map((r: any) => { bal += Number(r.qty); return { ...r, id: r.line_id + r.qty, bal } })
  return (
    <Drawer open onClose={onClose} size={760} title={`Thẻ kho · ${row.item?.code} – ${row.item?.name}${row.lot_no ? ` · lô ${row.lot_no}` : ''}`}>
      <Table size="small" rowKey="id" loading={loading} pagination={false} dataSource={data}
        columns={[
          { title: 'Ngày', render: (_, r: any) => fmtDate(r.date) },
          { title: 'Phiếu', render: (_, r: any) => <Link to={`/d/wh/${r.voucher_id}`}>{r.no}</Link> },
          { title: 'Loại', render: (_, r: any) => TYPE[r.type] },
          { title: 'Nhập', align: 'right', render: (_, r: any) => (r.qty > 0 ? fmtQty(r.qty) : '') },
          { title: 'Xuất', align: 'right', render: (_, r: any) => (r.qty < 0 ? fmtQty(-r.qty) : '') },
          { title: `Tồn (${unit})`, align: 'right', render: (_, r: any) => <b>{fmtQty(r.bal)}</b> },
        ]} />
    </Drawer>
  )
}

// ---------- Hàng chưa về đủ (Mua hàng) ----------
export function PurchaseReport() {
  const maps = useRefMaps(['items', 'partners', 'units'])
  const [rows, loading] = useLoad(async () => {
    const pos = await fetchAll(() => sb.from('purchase_orders').select('id, no, date, partner_id, expected_date, status').in('status', ['approved', 'ordered']))
    if (!pos.length) return []
    const pr = await fetchAll(() => sb.from('v_po_progress').select('*').in('po_id', pos.map((p) => p.id)))
    const byId = new Map(pos.map((p) => [p.id, p]))
    return pr.filter((r) => Number(r.received) < Number(r.qty)).map((r) => ({ ...r, id: r.po_line_id, po: byId.get(r.po_id) }))
  }, [])
  const today = dayjs().format('YYYY-MM-DD')
  return (
    <ListPage head={<PageHead title="Hàng đặt chưa về đủ" sub="Các dòng của đơn mua đã duyệt / đã đặt, số đã nhận theo phiếu nhập kho đã ghi sổ" />}
      table={{
        loading, dataSource: rows as any,
        columns: [
          { title: 'Đơn mua', render: (_, r: any) => <Link to={`/d/purchase-orders/${r.po_id}`}><b>{r.po.no}</b></Link> },
          { title: 'Nhà cung cấp', render: (_, r: any) => refLabel('partners', maps.partners?.get(r.po.partner_id)) },
          { title: 'Vật tư', render: (_, r: any) => refLabel('items', maps.items?.get(r.item_id)) },
          { title: 'Đặt', align: 'right', render: (_, r: any) => fmtQty(r.qty) },
          { title: 'Đã nhận', align: 'right', render: (_, r: any) => fmtQty(r.received) },
          { title: 'Còn thiếu', align: 'right', render: (_, r: any) => <b>{fmtQty(r.qty - r.received)}</b> },
          { title: 'Dự kiến về', render: (_, r: any) => <span style={{ color: r.po.expected_date && r.po.expected_date < today ? '#C62F28' : undefined }}>{fmtDate(r.po.expected_date)}</span> },
        ],
      }} />
  )
}

// ---------- Sản lượng nhà máy ----------
export function ProductionReport() {
  const [range, setRange] = useState<[Dayjs, Dayjs]>([dayjs().startOf('month'), dayjs()])
  const [by, setBy] = useState<'stage' | 'date' | 'machine'>('stage')
  const [rows, loading] = useLoad(() => fetchAll(() => sb.from('production_logs').select('date, stage, machine, qty_ok, qty_scrap').gte('date', range[0].format('YYYY-MM-DD')).lte('date', range[1].format('YYYY-MM-DD'))), [range[0].valueOf(), range[1].valueOf()])
  const agg = useMemo(() => {
    const m = new Map<string, { id: string; ok: number; scrap: number }>()
    rows.forEach((r: any) => { const k = (by === 'date' ? r.date : by === 'machine' ? r.machine || '(không ghi máy)' : r.stage) as string; const x = m.get(k) || { id: k, ok: 0, scrap: 0 }; x.ok += Number(r.qty_ok); x.scrap += Number(r.qty_scrap); m.set(k, x) })
    return [...m.values()].sort((a, b) => viCompare(a.id, b.id))
  }, [rows, by])
  return (
    <ListPage head={<PageHead title="Báo cáo sản lượng" sub="Tổng hợp từ sản lượng theo ca của các lệnh sản xuất" />}
      toolbar={<div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <DatePicker.RangePicker format="DD/MM/YYYY" value={range} allowClear={false} onChange={(v) => v && setRange(v as any)} />
        <Select value={by} onChange={setBy} style={{ width: 200 }} options={[{ value: 'stage', label: 'Theo công đoạn' }, { value: 'date', label: 'Theo ngày' }, { value: 'machine', label: 'Theo máy' }]} />
        <Button onClick={() => exportExcel('San-luong', [{ title: 'Nhóm', key: 'id' }, { title: 'Đạt', key: 'ok' }, { title: 'Hỏng', key: 'scrap' }], agg)}>Xuất Excel</Button>
      </div>}
      table={{
        loading, dataSource: agg as any, pagination: false,
        columns: [
          { title: by === 'date' ? 'Ngày' : by === 'machine' ? 'Máy' : 'Công đoạn', dataIndex: 'id', render: (v) => (by === 'date' ? fmtDate(v) : v) },
          { title: 'Đạt', align: 'right', render: (_, r: any) => fmtQty(r.ok) },
          { title: 'Hỏng / hao hụt', align: 'right', render: (_, r: any) => fmtQty(r.scrap) },
          { title: 'Tỷ lệ hỏng', align: 'right', render: (_, r: any) => { const p = r.ok + r.scrap ? (r.scrap / (r.ok + r.scrap)) * 100 : 0; return <b style={{ color: p > 5 ? '#C62F28' : undefined }}>{fmtQty(p)}%</b> } },
        ],
      }} />
  )
}

// ---------- Tổng hợp hợp đồng CĐT ----------
export function SettlementReport() {
  const maps = useRefMaps(['projects', 'partners'])
  const [rows, loading] = useLoad(async () => {
    const cs = await fetchAll(() => sb.from('sales_contracts').select('id, no, contract_no, project_id, partner_id, vat_rate, advance_amount, status').in('status', ['active', 'closed']))
    const ss = await fetchAll(() => sb.from('v_contract_summary').select('*'))
    const by = new Map(ss.map((s) => [s.contract_id, s]))
    return cs.map((c) => ({ ...c, ...by.get(c.id) }))
  }, [])
  const m = (k: string) => (_: any, r: any) => fmtMoney(r[k])
  return (
    <ListPage head={<PageHead title="Tổng hợp hợp đồng CĐT" sub="Giá trị trước VAT. Đã nghiệm thu = các đợt CĐT đã xác nhận; Còn phải thu = đã xác nhận − đã thu."
      actions={<Button onClick={() => exportExcel('Tong-hop-hop-dong', [{ title: 'Số HĐ', key: 'contract_no' }, { title: 'Dự án', value: (r) => maps.projects?.get(r.project_id)?.code }, { title: 'Giá trị HĐ', value: (r) => Number(r.contract_value) }, { title: 'Đã nghiệm thu', value: (r) => Number(r.approved) }, { title: 'Đã thu', value: (r) => Number(r.paid) }, { title: 'Giữ lại BH', value: (r) => Number(r.retention) }], rows)}>Xuất Excel</Button>} />}
      table={{
        loading, dataSource: rows as any,
        columns: [
          { title: 'Hợp đồng', render: (_, r: any) => <Link to={`/d/contracts/${r.id}`}><b>{r.contract_no}</b></Link> },
          { title: 'Dự án', render: (_, r: any) => maps.projects?.get(r.project_id)?.code },
          { title: 'CĐT', render: (_, r: any) => maps.partners?.get(r.partner_id)?.name },
          { title: 'Giá trị HĐ', align: 'right', render: m('contract_value') },
          { title: 'Đã nghiệm thu', align: 'right', render: m('approved') },
          { title: '% hoàn thành', align: 'right', render: (_, r: any) => (Number(r.contract_value) ? fmtQty((r.approved / r.contract_value) * 100) + '%' : '—') },
          { title: 'Đã thu', align: 'right', render: m('paid') },
          { title: 'Còn phải thu', align: 'right', render: (_, r: any) => <b>{fmtMoney(Number(r.approved) - Number(r.paid))}</b> },
          { title: 'Giữ lại BH', align: 'right', render: m('retention') },
        ],
      }} />
  )
}
