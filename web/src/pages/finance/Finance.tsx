// Công nợ – Kế toán: NHẬP DỮ LIỆU TỪ EXCEL của app kế toán (sổ chính thức nằm ở app kế toán) và báo cáo quản trị.
// Theo chế độ kế toán doanh nghiệp – Thông tư 99/2025/TT-BTC (hiệu lực 01/01/2026): định khoản kép Nợ = Có,
// chỉ hạch toán tài khoản chi tiết, số dư đầu năm cân Nợ / Có, tài khoản theo dõi đối tượng trình bày theo từng đối tượng.
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Alert, App as AntApp, Button, DatePicker, Input, InputNumber, Segmented, Select, Table, Upload } from 'antd'
import dayjs from 'dayjs'
import type { Dayjs } from 'dayjs'
import * as XLSX from 'xlsx'
import { sb, q, rpc, fetchAll } from '../../lib/supabase'
import { fmtDate, fmtDateTime, fmtMoney } from '../../lib/format'
import { exportExcel } from '../../btc/lib/excel'
import { readRows, norm } from '../../btc/lib/importer'
import type { Row } from '../../btc/lib/importer'
import { ListPage, PageHead, WorkspacePage } from '../../components/templates'
import { useApp } from '../../context'

const ymd = (d: Dayjs) => d.format('YYYY-MM-DD')
const useAccounts = () => {
  const [acc, setAcc] = useState<any[]>([])
  useEffect(() => { fetchAll(() => sb.from('v_acc_accounts').select('*').order('code')).then(setAcc).catch(() => {}) }, [])
  return acc
}
const accName = (acc: any[], code: string) => acc.find((a) => a.code === code)?.name ?? ''
const yearRange = (): [Dayjs, Dayjs] => [dayjs().startOf('year'), dayjs()]

// ---------- Đọc file: khớp cột theo nhiều tên thường gặp ở MISA / FAST / Bravo / Excel tự làm ----------
type ColMap = Record<string, string[]>
const COLS: Record<'accounts' | 'opening' | 'journal', ColMap> = {
  accounts: {
    code: ['Số hiệu TK', 'Số hiệu tài khoản', 'Số tài khoản', 'Tài khoản', 'Mã TK', 'TK'],
    name: ['Tên tài khoản', 'Tên TK', 'Tên'],
    balance_side: ['Tính chất', 'Tính chất số dư'],
    track_partner: ['Theo dõi đối tượng', 'Chi tiết đối tượng', 'Theo dõi chi tiết đối tượng'],
  },
  opening: {
    account: ['Tài khoản', 'Số hiệu TK', 'Số tài khoản', 'TK', 'Mã TK'],
    partner_code: ['Mã đối tượng', 'Đối tượng', 'Mã khách hàng / NCC'],
    debit: ['Dư Nợ', 'Dư Nợ đầu kỳ', 'Dư Nợ đầu năm', 'Nợ'],
    credit: ['Dư Có', 'Dư Có đầu kỳ', 'Dư Có đầu năm', 'Có'],
  },
  journal: {
    date: ['Ngày hạch toán', 'Ngày HT', 'Ngày ghi sổ', 'Ngày'],
    voucher_no: ['Số chứng từ', 'Số CT', 'Số phiếu'],
    voucher_date: ['Ngày chứng từ', 'Ngày CT'],
    description: ['Diễn giải', 'Nội dung', 'Diễn giải chung'],
    debit_account: ['TK Nợ', 'Tài khoản Nợ', 'TK No'],
    credit_account: ['TK Có', 'Tài khoản Có', 'TK Co'],
    amount: ['Số tiền', 'Số tiền VND', 'Thành tiền', 'Số tiền quy đổi'],
    partner_code: ['Mã đối tượng', 'Đối tượng'],
    debit_partner_code: ['Đối tượng Nợ', 'Mã đối tượng Nợ'],
    credit_partner_code: ['Đối tượng Có', 'Mã đối tượng Có'],
    project_code: ['Công trình', 'Mã công trình', 'Vụ việc', 'Mã vụ việc', 'Mã dự án', 'Dự án'],
    cost_item: ['Khoản mục CP', 'Khoản mục chi phí', 'Khoản mục'],
  },
}
const SAMPLE: Record<string, any[][]> = {
  accounts: [['Số hiệu TK*', 'Tên tài khoản*', 'Tính chất', 'Theo dõi đối tượng'], ['111', 'Tiền mặt', 'Dư Nợ', ''], ['1111', 'Tiền Việt Nam', 'Dư Nợ', ''],
    ['131', 'Phải thu của khách hàng', 'Lưỡng tính', 'Có'], ['331', 'Phải trả cho người bán', 'Lưỡng tính', 'Có'], ['511', 'Doanh thu bán hàng và cung cấp dịch vụ', 'Dư Có', '']],
  opening: [['Tài khoản*', 'Mã đối tượng', 'Dư Nợ', 'Dư Có'], ['1111', '', 150000000, ''], ['131', 'KH-001', 300000000, ''], ['331', 'NCC-IT', '', 450000000], ['4111', '', '', 0]],
  journal: [['Ngày hạch toán*', 'Số chứng từ', 'Ngày chứng từ', 'Diễn giải', 'TK Nợ*', 'TK Có*', 'Số tiền*', 'Đối tượng Nợ', 'Đối tượng Có', 'Công trình', 'Khoản mục CP'],
    ['10/01/2026', 'BH001', '10/01/2026', 'Doanh thu nghiệm thu đợt 1', '131', '5111', 340000000, 'KH-001', '', 'TS-Mas-004', ''],
    ['15/01/2026', 'XK001', '15/01/2026', 'Xuất đá granite cho công trình', '621', '1521', 120000000, '', '', 'TS-Mas-004', 'NVL']],
}
const NOTES: Record<string, string[]> = {
  accounts: ['Xuất "Danh mục tài khoản" từ app kế toán. Số hiệu bắt đầu bằng 3 chữ số (tài khoản cấp 1 theo Phụ lục II Thông tư 99/2025/TT-BTC).',
    'Tính chất: Dư Nợ / Dư Có / Lưỡng tính. Theo dõi đối tượng: ghi "Có" cho 131, 331, 141… để số dư trình bày theo từng khách hàng / NCC.',
    'Nhập lại nhiều lần được: tài khoản đã có thì cập nhật tên, tính chất. Tài khoản cha tự xác định theo số hiệu.'],
  opening: ['Số dư đầu năm của tài khoản CHI TIẾT. Tổng Dư Nợ phải bằng tổng Dư Có.', 'Tài khoản theo dõi đối tượng: mỗi đối tượng một dòng, ghi Mã đối tượng (nên trùng mã ở Danh mục chung của ERP).',
    'Nhập lại cùng năm = thay toàn bộ số dư năm đó.'],
  journal: ['Mỗi dòng một định khoản: TK Nợ – TK Có – Số tiền (đồng). Chỉ dùng tài khoản chi tiết.',
    'Đối tượng Nợ / Đối tượng Có: mã khách hàng / NCC / nhân viên của bên tương ứng. Có thể dùng một cột "Mã đối tượng" – ERP tự gán vào bên có tài khoản theo dõi đối tượng.',
    'Công trình: ghi mã dự án như ERP (vd. TS-Mas-004) để xem chi phí – doanh thu theo công trình.',
    'Nhập lại một khoảng ngày = thay toàn bộ bút toán trong khoảng đó (nên nhập theo tháng).'],
}
function template(kind: string) {
  const wb = XLSX.utils.book_new()
  const ws = XLSX.utils.aoa_to_sheet(SAMPLE[kind]); ws['!cols'] = SAMPLE[kind][0].map((h: string) => ({ wch: Math.max(14, h.length + 4) }))
  XLSX.utils.book_append_sheet(wb, ws, 'Nhập liệu')
  const g = XLSX.utils.aoa_to_sheet([['Hướng dẫn'], ['Cột có dấu * là bắt buộc. Giữ dòng tiêu đề, xóa dòng ví dụ rồi dán dữ liệu.'], ...NOTES[kind].map((x) => [x])]); g['!cols'] = [{ wch: 130 }]
  XLSX.utils.book_append_sheet(wb, g, 'Hướng dẫn')
  XLSX.writeFile(wb, { accounts: 'Mau-danh-muc-tai-khoan.xlsx', opening: 'Mau-so-du-dau-nam.xlsx', journal: 'Mau-but-toan.xlsx' }[kind]!)
}
const pick = (r: Row, names: string[]) => { const k = Object.keys(r).find((h) => names.some((n) => norm(h) === norm(n))); return k ? r[k] : undefined }
const toNum = (v: any) => (v === '' || v === null || v === undefined ? 0 : typeof v === 'number' ? v : Number(String(v).replace(/\s/g, '').replace(/\./g, '').replace(',', '.')))
const toDate = (v: any): string | null => {
  if (!v) return null
  if (v instanceof Date) return dayjs(v).format('YYYY-MM-DD')
  if (typeof v === 'number') return dayjs(new Date(Math.round((v - 25569) * 86400000))).format('YYYY-MM-DD')
  const d = dayjs(String(v).trim(), ['DD/MM/YYYY', 'D/M/YYYY', 'YYYY-MM-DD', 'DD-MM-YYYY'], true)
  return d.isValid() ? d.format('YYYY-MM-DD') : null
}
const side = (v: any) => { const t = norm(v); return t.includes('luong') ? 'DC' : t.includes('no') ? 'D' : t.includes('co') ? 'C' : 'DC' }
const yes = (v: any) => ['co', 'x', '1', 'true', 'yes'].includes(norm(v))
const s = (v: any) => (v === null || v === undefined ? '' : String(v).trim())

// ---------- Trang nhập ----------
export function AccImport() {
  const { message, modal } = AntApp.useApp()
  const { perm } = useApp()
  const acc = useAccounts()
  const [kind, setKind] = useState<'accounts' | 'opening' | 'journal'>('journal')
  const [file, setFile] = useState<string>('')
  const [rows, setRows] = useState<any[]>([])
  const [errs, setErrs] = useState<string[]>([])
  const [range, setRange] = useState<[Dayjs, Dayjs] | null>(null)
  const [year, setYear] = useState(dayjs().year())
  const [busy, setBusy] = useState(false)
  const canEdit = perm('finance', 'edit')
  const reset = () => { setRows([]); setErrs([]); setFile('') }

  const read = async (f: File) => {
    try {
      const xs = await readRows(f)
      const map = COLS[kind]
      const out: any[] = []; const e: string[] = []
      const accBy = new Map(acc.map((a) => [a.code, a]))
      for (const x of xs) {
        const o: any = {}
        for (const [k, names] of Object.entries(map)) o[k] = pick(x, names)
        if (kind === 'accounts') {
          const r = { code: s(o.code), name: s(o.name), balance_side: side(o.balance_side), track_partner: yes(o.track_partner) }
          if (!/^\d{3}[0-9A-Za-z_.]*$/.test(r.code)) e.push(`Dòng ${x.__n}: số hiệu "${r.code}" không hợp lệ`)
          else if (!r.name) e.push(`Dòng ${x.__n}: thiếu tên tài khoản`)
          else out.push(r)
        } else if (kind === 'opening') {
          const r = { account: s(o.account), partner_code: s(o.partner_code), debit: Math.round(toNum(o.debit)), credit: Math.round(toNum(o.credit)) }
          const a = accBy.get(r.account)
          if (!r.debit && !r.credit) continue
          if (!a) e.push(`Dòng ${x.__n}: tài khoản ${r.account} chưa có trong danh mục`)
          else if (!a.is_detail) e.push(`Dòng ${x.__n}: ${r.account} có tài khoản con – nhập vào tài khoản chi tiết`)
          else if (Number.isNaN(r.debit) || Number.isNaN(r.credit) || r.debit < 0 || r.credit < 0) e.push(`Dòng ${x.__n}: số dư không hợp lệ`)
          else out.push(r)
        } else {
          const r: any = {
            date: toDate(o.date), voucher_no: s(o.voucher_no), voucher_date: toDate(o.voucher_date), description: s(o.description),
            debit_account: s(o.debit_account), credit_account: s(o.credit_account), amount: Math.round(toNum(o.amount)),
            debit_partner_code: s(o.debit_partner_code), credit_partner_code: s(o.credit_partner_code), project_code: s(o.project_code), cost_item: s(o.cost_item),
          }
          const da = accBy.get(r.debit_account), ca = accBy.get(r.credit_account)
          if (s(o.partner_code)) {   // một cột "Mã đối tượng": gán vào bên có tài khoản theo dõi đối tượng
            if (!r.debit_partner_code && da?.track_partner) r.debit_partner_code = s(o.partner_code)
            else if (!r.credit_partner_code && ca?.track_partner) r.credit_partner_code = s(o.partner_code)
            else if (!r.debit_partner_code && !r.credit_partner_code) r.debit_partner_code = s(o.partner_code)
          }
          if (!r.date) e.push(`Dòng ${x.__n}: ngày hạch toán "${s(o.date)}" không đọc được (dùng dd/mm/yyyy)`)
          else if (!da || !ca) e.push(`Dòng ${x.__n}: tài khoản ${!da ? r.debit_account : r.credit_account} chưa có trong danh mục`)
          else if (!da.is_detail || !ca.is_detail) e.push(`Dòng ${x.__n}: ${!da.is_detail ? r.debit_account : r.credit_account} có tài khoản con – hạch toán vào tài khoản chi tiết`)
          else if (!(r.amount > 0)) e.push(`Dòng ${x.__n}: số tiền phải lớn hơn 0`)
          else if (r.debit_account === r.credit_account) e.push(`Dòng ${x.__n}: TK Nợ trùng TK Có`)
          else out.push(r)
        }
      }
      if (kind === 'opening') {
        const d = out.reduce((t, r) => t + r.debit, 0), c = out.reduce((t, r) => t + r.credit, 0)
        if (d !== c) e.push(`Tổng Dư Nợ ${fmtMoney(d)} ≠ tổng Dư Có ${fmtMoney(c)} (lệch ${fmtMoney(d - c)})`)
      }
      if (kind === 'journal' && out.length) {
        const ds = out.map((r) => r.date).sort()
        setRange([dayjs(ds[0]).startOf('month'), dayjs(ds[ds.length - 1]).endOf('month')])
      }
      setRows(out); setErrs(e); setFile(f.name)
      if (kind === 'accounts' && !out.length) e.push('Không đọc được dòng nào – kiểm tra tiêu đề cột')
    } catch (er: any) { message.error('Không đọc được file: ' + er.message) }
    return false
  }

  const commit = () => {
    const meta: any = { file_name: file }
    if (kind === 'opening') meta.year = year
    if (kind === 'journal') {
      if (!range) return message.error('Chọn khoảng ngày')
      meta.from_date = ymd(range[0]); meta.to_date = ymd(range[1])
      if (rows.some((r) => r.date < meta.from_date || r.date > meta.to_date)) return message.error('Có bút toán nằm ngoài khoảng ngày đã chọn')
    }
    const what = kind === 'accounts' ? `${rows.length} tài khoản (thêm mới / cập nhật)`
      : kind === 'opening' ? `số dư đầu năm ${year} (${rows.length} dòng) – THAY số dư năm ${year} đang có`
      : `${rows.length} bút toán – THAY toàn bộ bút toán từ ${fmtDate(meta.from_date)} đến ${fmtDate(meta.to_date)}`
    modal.confirm({
      title: 'Ghi dữ liệu kế toán?', content: what, okText: 'Ghi', cancelText: 'Thôi',
      onOk: async () => {
        setBusy(true)
        try { const r = await rpc('acc_import', { p_kind: kind, p_meta: meta, p_rows: rows }); message.success(`Đã nhập ${r.rows} dòng`); reset() }
        catch (e: any) { message.error(e.message) } finally { setBusy(false) }
      },
    })
  }

  const cols = Object.keys(rows[0] || {}).map((k) => ({
    title: k, dataIndex: k, align: ['amount', 'debit', 'credit'].includes(k) ? 'right' as const : undefined,
    render: (v: any) => (['amount', 'debit', 'credit'].includes(k) ? fmtMoney(v) : ['date', 'voucher_date'].includes(k) ? fmtDate(v) : typeof v === 'boolean' ? (v ? 'Có' : '') : v),
  }))
  const total = kind === 'journal' ? rows.reduce((t, r) => t + r.amount, 0) : 0
  return (
    <main className="page">
      <PageHead title="Nhập dữ liệu từ app kế toán" sub="Theo Thông tư 99/2025/TT-BTC. Thứ tự lần đầu: ① Danh mục tài khoản → ② Số dư đầu năm → ③ Bút toán (hằng tháng)." />
      {!canEdit && <Alert type="info" showIcon title="Bạn chỉ có quyền xem. Cần tích Sửa ở Công nợ – Kế toán để nhập file." />}
      <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <Segmented value={kind} onChange={(v) => { setKind(v as any); reset() }}
          options={[{ value: 'accounts', label: '① Danh mục tài khoản' }, { value: 'opening', label: '② Số dư đầu năm' }, { value: 'journal', label: '③ Bút toán' }]} />
        <ul style={{ margin: 0, paddingLeft: 18, color: '#4A524C', fontSize: 13 }}>{NOTES[kind].map((n) => <li key={n}>{n}</li>)}</ul>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <Button onClick={() => template(kind)}>Tải file mẫu</Button>
          {canEdit && <Upload accept=".xlsx,.xls" showUploadList={false} beforeUpload={read}><Button type="primary">Chọn file Excel…</Button></Upload>}
          {kind === 'opening' && <>Năm <InputNumber value={year} min={2000} max={2100} onChange={(v) => setYear(v || dayjs().year())} /></>}
          {kind === 'journal' && <>Khoảng ngày thay thế <DatePicker.RangePicker format="DD/MM/YYYY" value={range} onChange={(v) => setRange(v as any)} /></>}
          {file && <span>File: <b>{file}</b> · đọc được {rows.length} dòng{kind === 'journal' ? ` · tổng ${fmtMoney(total)} đ` : ''}</span>}
        </div>
        {!!errs.length && <Alert type="error" showIcon title={`${errs.length} lỗi – sửa trong file rồi chọn lại (dòng lỗi không được ghi)`}
          description={<div style={{ maxHeight: 200, overflow: 'auto' }}>{errs.slice(0, 200).map((x) => <div key={x}>{x}</div>)}</div>} />}
        {!!rows.length && <Button type="primary" size="large" disabled={!!errs.length || !canEdit} loading={busy} onClick={commit} style={{ alignSelf: 'flex-start' }}>
          {errs.length ? 'Còn lỗi – chưa ghi được' : `Ghi ${rows.length} dòng`}</Button>}
      </section>
      {!!rows.length && <section className="card" style={{ overflow: 'hidden' }}>
        <Table size="small" rowKey={(_, i) => String(i)} dataSource={rows.slice(0, 500)} columns={cols} scroll={{ x: 'max-content' }} pagination={{ pageSize: 50, showSizeChanger: false }} />
        {rows.length > 500 && <div className="list-foot">Xem trước 500 dòng đầu.</div>}
      </section>}
    </main>
  )
}

// ---------- Trang tổng quan ----------
export function FinanceHome() {
  const { message, modal } = AntApp.useApp()
  const { perm } = useApp()
  const [d, setD] = useState<any>(null)
  const [imps, setImps] = useState<any[]>([])
  const load = () => {
    rpc('acc_dashboard', { p_date: ymd(dayjs()) }).then((r) => setD(r?.[0])).catch(() => {})
    q(sb.from('acc_imports').select('*').order('created_at', { ascending: false }).limit(30)).then(setImps).catch(() => {})
  }
  useEffect(load, [])
  const KIND: Record<string, string> = { accounts: 'Danh mục TK', opening: 'Số dư đầu năm', journal: 'Bút toán' }
  return (
    <WorkspacePage head={<PageHead title="Công nợ – Kế toán" sub={`Số liệu đọc từ dữ liệu nhập của app kế toán${d?.last_entry ? ` · bút toán mới nhất ${fmtDate(d.last_entry)}` : ''}`} />}
      kpis={d ? [
        { label: 'Tiền (TK 11x)', value: fmtMoney(d.cash) },
        { label: 'Phải thu khách hàng (131 dư Nợ)', value: fmtMoney(d.receivable) },
        { label: 'Phải trả người bán (331 dư Có)', value: fmtMoney(d.payable) },
        { label: `Doanh thu ${dayjs().year()} (511)`, value: fmtMoney(d.revenue_ytd) },
      ] : undefined}
      shortcuts={[
        { label: 'Nhập từ Excel', sub: 'Danh mục TK, số dư, bút toán', to: '/finance/import' },
        { label: 'Bảng cân đối số phát sinh', to: '/finance/trial-balance' },
        { label: 'Sổ chi tiết tài khoản', to: '/finance/ledger' },
        { label: 'Công nợ theo đối tượng', to: '/finance/debts' },
        { label: 'Chi phí – doanh thu công trình', to: '/finance/projects' },
        { label: 'Danh mục tài khoản', to: '/finance/accounts' },
      ]}
      main={<section className="card" style={{ overflow: 'hidden' }}>
        <div className="list-toolbar"><h2 style={{ margin: 0 }}>Lịch sử nhập</h2></div>
        <Table size="small" rowKey="id" dataSource={imps} pagination={false}
          columns={[
            { title: 'Lúc', render: (_, r) => fmtDateTime(r.created_at) },
            { title: 'Loại', render: (_, r) => KIND[r.kind] },
            { title: 'Nội dung', dataIndex: 'note' },
            { title: 'File', dataIndex: 'file_name' },
            { title: 'Số dòng', dataIndex: 'row_count', align: 'right' },
            { title: 'Tổng tiền', align: 'right', render: (_, r) => (r.total_amount ? fmtMoney(r.total_amount) : '') },
            ...(perm('finance', 'delete') ? [{ title: '', render: (_: any, r: any) => r.kind !== 'accounts' && <Button size="small" danger onClick={() => modal.confirm({
              title: 'Xóa lần nhập này?', content: 'Xóa toàn bộ bút toán / số dư của lần nhập.', okText: 'Xóa', okButtonProps: { danger: true }, cancelText: 'Thôi',
              onOk: async () => { try { await q(sb.from('acc_imports').delete().eq('id', r.id)); message.success('Đã xóa'); load() } catch (e: any) { message.error(e.message) } },
            })}>Xóa</Button> }] : []),
          ]} />
      </section>} />
  )
}

// ---------- Bảng cân đối số phát sinh ----------
export function TrialBalance() {
  const nav = useNavigate()
  const acc = useAccounts()
  const [range, setRange] = useState<[Dayjs, Dayjs]>(yearRange())
  const [level, setLevel] = useState<'1' | '2' | 'd'>('1')
  const [rows, setRows] = useState<any[]>([])
  const [loading, setLoading] = useState(false)
  useEffect(() => { setLoading(true); rpc('acc_trial_balance', { p_from: ymd(range[0]), p_to: ymd(range[1]) }).then(setRows).catch(() => setRows([])).finally(() => setLoading(false)) }, [range[0].valueOf(), range[1].valueOf()])
  const K = ['open_debit', 'open_credit', 'debit', 'credit', 'close_debit', 'close_credit']
  const view = useMemo(() => {
    const m = new Map<string, any>()
    for (const r of rows) {
      const k = level === '1' ? r.account.slice(0, 3) : level === '2' ? r.account.slice(0, 4) : r.account
      const x = m.get(k) || { id: k, account: k, ...Object.fromEntries(K.map((c) => [c, 0])) }
      K.forEach((c) => (x[c] += Number(r[c])))
      m.set(k, x)
    }
    return [...m.values()].sort((a, b) => a.account.localeCompare(b.account))
  }, [rows, level])
  const tot = Object.fromEntries(K.map((c) => [c, view.reduce((t, r) => t + r[c], 0)]))
  const money = (c: string) => ({ title: { open_debit: 'Nợ', open_credit: 'Có', debit: 'Nợ', credit: 'Có', close_debit: 'Nợ', close_credit: 'Có' }[c], align: 'right' as const, render: (_: any, r: any) => (r[c] ? fmtMoney(r[c]) : '') })
  return (
    <ListPage head={<PageHead title="Bảng cân đối số phát sinh" sub="Tài khoản theo dõi đối tượng trình bày số dư hai bên theo từng đối tượng (không bù trừ)."
      actions={<Button onClick={() => exportExcel(`CDPS_${range[0].format('DDMMYYYY')}_${range[1].format('DDMMYYYY')}`, [{ title: 'Tài khoản', key: 'account' }, { title: 'Tên', value: (r) => accName(acc, r.account) },
        ...K.map((c) => ({ title: { open_debit: 'Dư Nợ đầu kỳ', open_credit: 'Dư Có đầu kỳ', debit: 'PS Nợ', credit: 'PS Có', close_debit: 'Dư Nợ cuối kỳ', close_credit: 'Dư Có cuối kỳ' }[c]!, value: (r: any) => r[c] }))], view)}>Xuất Excel</Button>} />}
      toolbar={<div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <DatePicker.RangePicker format="DD/MM/YYYY" value={range} allowClear={false} onChange={(v) => v && setRange(v as any)} />
        <Segmented value={level} onChange={(v) => setLevel(v as any)} options={[{ value: '1', label: 'Cấp 1' }, { value: '2', label: 'Cấp 2' }, { value: 'd', label: 'Chi tiết' }]} />
      </div>}
      table={{
        loading, dataSource: view as any, pagination: false,
        onRow: (r: any) => ({ onClick: () => nav(`/finance/ledger?account=${r.account}&from=${ymd(range[0])}&to=${ymd(range[1])}`), style: { cursor: 'pointer' } }),
        columns: [
          { title: 'TK', dataIndex: 'account', render: (v) => <b style={{ color: '#1F6B37' }}>{v}</b> },
          { title: 'Tên tài khoản', render: (_, r: any) => accName(acc, r.account) },
          { title: 'Số dư đầu kỳ', children: [money('open_debit'), money('open_credit')] },
          { title: 'Phát sinh trong kỳ', children: [money('debit'), money('credit')] },
          { title: 'Số dư cuối kỳ', children: [money('close_debit'), money('close_credit')] },
        ] as any,
        summary: () => (
          <Table.Summary.Row>
            <Table.Summary.Cell index={0} colSpan={2}><b>Tổng cộng</b></Table.Summary.Cell>
            {K.map((c, i) => <Table.Summary.Cell key={c} index={i + 2} align="right"><b style={{ color: (i % 2 === 1 && tot[K[i - 1]] !== tot[c]) ? '#C62F28' : undefined }}>{fmtMoney(tot[c])}</b></Table.Summary.Cell>)}
          </Table.Summary.Row>
        ),
      }}
      foot="Tổng Nợ = tổng Có ở từng cặp cột; nếu lệch (chữ đỏ) kiểm tra lại số dư đầu năm đã nhập. Bấm vào dòng để xem sổ chi tiết." />
  )
}

// ---------- Sổ chi tiết tài khoản ----------
export function Ledger() {
  const [params, setParams] = useSearchParams()
  const acc = useAccounts()
  const account = params.get('account') || ''
  const partner = params.get('partner') || ''
  const range: [Dayjs, Dayjs] = [params.get('from') ? dayjs(params.get('from')) : yearRange()[0], params.get('to') ? dayjs(params.get('to')) : yearRange()[1]]
  const [rows, setRows] = useState<any[]>([])
  const [open, setOpen] = useState(0)
  const [loading, setLoading] = useState(false)
  const set = (k: string, v: string) => { const p = new URLSearchParams(params); if (v) p.set(k, v); else p.delete(k); setParams(p, { replace: true }) }
  useEffect(() => {
    if (!account) return
    setLoading(true)
    Promise.all([
      rpc('acc_ledger', { p_account: account, p_from: ymd(range[0]), p_to: ymd(range[1]), p_partner: partner || null }),
      rpc('acc_opening_at', { p_date: ymd(range[0]) }),
    ]).then(([l, o]) => {
      setRows(l)
      setOpen((o as any[]).filter((x) => x.account.startsWith(account) && (!partner || x.partner_code === partner)).reduce((t, x) => t + Number(x.net), 0))
    }).catch(() => setRows([])).finally(() => setLoading(false))
  }, [account, partner, params.get('from'), params.get('to')])
  let bal = open
  const data = rows.map((r, i) => { bal += Number(r.debit) - Number(r.credit); return { ...r, key: i, bal } })
  const D = data.reduce((t, r) => t + Number(r.debit), 0), C = data.reduce((t, r) => t + Number(r.credit), 0)
  const balText = (n: number) => (n >= 0 ? `Nợ ${fmtMoney(n)}` : `Có ${fmtMoney(-n)}`)
  return (
    <ListPage head={<PageHead title="Sổ chi tiết tài khoản" sub={account ? `${account} – ${accName(acc, account)}${partner ? ` · đối tượng ${partner}` : ''}` : 'Chọn tài khoản'}
      actions={!!data.length && <Button onClick={() => exportExcel(`So-chi-tiet-${account}`, [{ title: 'Ngày HT', value: (r) => fmtDate(r.date) }, { title: 'Số CT', key: 'voucher_no' }, { title: 'Diễn giải', key: 'description' }, { title: 'TK', key: 'account' }, { title: 'TK đối ứng', key: 'contra' }, { title: 'Đối tượng', key: 'partner_code' }, { title: 'Công trình', key: 'project_code' }, { title: 'PS Nợ', value: (r) => Number(r.debit) }, { title: 'PS Có', value: (r) => Number(r.credit) }, { title: 'Số dư (Nợ +)', key: 'bal' }], data)}>Xuất Excel</Button>} />}
      toolbar={<div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <Select showSearch optionFilterProp="label" placeholder="Tài khoản" value={account || undefined} onChange={(v) => set('account', v)} style={{ minWidth: 300 }}
          options={acc.map((a) => ({ value: a.code, label: `${a.code} – ${a.name}` }))} />
        <Input allowClear placeholder="Mã đối tượng (nếu có)" defaultValue={partner} onPressEnter={(e) => set('partner', (e.target as HTMLInputElement).value.trim())} onBlur={(e) => set('partner', e.target.value.trim())} style={{ width: 200 }} />
        <DatePicker.RangePicker format="DD/MM/YYYY" value={range} allowClear={false} onChange={(v) => { if (!v) return; const p = new URLSearchParams(params); p.set('from', ymd(v[0]!)); p.set('to', ymd(v[1]!)); setParams(p, { replace: true }) }} />
      </div>}
      table={{
        loading, dataSource: data as any, rowKey: 'key',
        columns: [
          { title: 'Ngày HT', render: (_, r: any) => fmtDate(r.date), width: 100 },
          { title: 'Số CT', dataIndex: 'voucher_no', width: 110 },
          { title: 'Diễn giải', dataIndex: 'description' },
          { title: 'TK', dataIndex: 'account', width: 80 },
          { title: 'TK đ.ứng', dataIndex: 'contra', width: 80 },
          { title: 'Đối tượng', dataIndex: 'partner_code', width: 110 },
          { title: 'Công trình', dataIndex: 'project_code', width: 110 },
          { title: 'PS Nợ', align: 'right', render: (_, r: any) => (Number(r.debit) ? fmtMoney(r.debit) : '') },
          { title: 'PS Có', align: 'right', render: (_, r: any) => (Number(r.credit) ? fmtMoney(r.credit) : '') },
          { title: 'Số dư', align: 'right', render: (_, r: any) => balText(r.bal) },
        ],
      }}
      foot={account ? <span>Số dư đầu kỳ: <b>{balText(open)}</b> · PS Nợ <b>{fmtMoney(D)}</b> · PS Có <b>{fmtMoney(C)}</b> · Số dư cuối kỳ: <b>{balText(open + D - C)}</b></span> : undefined} />
  )
}

// ---------- Công nợ theo đối tượng ----------
export function Debts() {
  const nav = useNavigate()
  const [account, setAccount] = useState('131')
  const [range, setRange] = useState<[Dayjs, Dayjs]>(yearRange())
  const [rows, setRows] = useState<any[]>([])
  const [loading, setLoading] = useState(false)
  const [text, setText] = useState('')
  useEffect(() => { setLoading(true); rpc('acc_partner_balance', { p_account: account, p_from: ymd(range[0]), p_to: ymd(range[1]) }).then(setRows).catch(() => setRows([])).finally(() => setLoading(false)) }, [account, range[0].valueOf(), range[1].valueOf()])
  const view = rows.filter((r) => !text || `${r.partner_code} ${r.partner_name ?? ''}`.toLowerCase().includes(text.toLowerCase()))
  const pos = (n: number) => (n > 0 ? fmtMoney(n) : ''), neg = (n: number) => (n < 0 ? fmtMoney(-n) : '')
  const tot = (f: (r: any) => number) => view.reduce((t, r) => t + f(r), 0)
  return (
    <ListPage head={<PageHead title="Tổng hợp công nợ theo đối tượng" sub="Mã đối tượng khớp mã ở Danh mục chung thì hiện tên. Bấm dòng để xem sổ chi tiết."
      actions={<Button onClick={() => exportExcel(`Cong-no-${account}`, [{ title: 'Mã đối tượng', key: 'partner_code' }, { title: 'Tên', key: 'partner_name' }, { title: 'Dư Nợ đầu kỳ', value: (r) => Math.max(0, r.open_net) }, { title: 'Dư Có đầu kỳ', value: (r) => Math.max(0, -r.open_net) }, { title: 'PS Nợ', value: (r) => Number(r.debit) }, { title: 'PS Có', value: (r) => Number(r.credit) }, { title: 'Dư Nợ cuối kỳ', value: (r) => Math.max(0, r.close_net) }, { title: 'Dư Có cuối kỳ', value: (r) => Math.max(0, -r.close_net) }], view)}>Xuất Excel</Button>} />}
      toolbar={<div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <Select value={account} onChange={setAccount} style={{ width: 260 }} options={[{ value: '131', label: '131 – Phải thu của khách hàng' }, { value: '331', label: '331 – Phải trả cho người bán' }, { value: '141', label: '141 – Tạm ứng' }, { value: '136', label: '136 – Phải thu nội bộ' }, { value: '138', label: '138 – Phải thu khác' }, { value: '338', label: '338 – Phải trả, phải nộp khác' }]} />
        <DatePicker.RangePicker format="DD/MM/YYYY" value={range} allowClear={false} onChange={(v) => v && setRange(v as any)} />
        <Input allowClear placeholder="Tìm mã, tên…" value={text} onChange={(e) => setText(e.target.value)} style={{ maxWidth: 240 }} />
      </div>}
      table={{
        loading, dataSource: view.map((r) => ({ ...r, id: r.partner_code || '(trống)' })) as any, pagination: { pageSize: 100, showSizeChanger: false },
        onRow: (r: any) => ({ onClick: () => nav(`/finance/ledger?account=${account}&partner=${encodeURIComponent(r.partner_code)}&from=${ymd(range[0])}&to=${ymd(range[1])}`), style: { cursor: 'pointer' } }),
        columns: [
          { title: 'Mã đối tượng', render: (_, r: any) => <b style={{ color: '#1F6B37' }}>{r.partner_code || '(không ghi đối tượng)'}</b> },
          { title: 'Tên', render: (_, r: any) => (r.partner_id ? <Link to={`/catalog/partners/${r.partner_id}`} onClick={(e) => e.stopPropagation()}>{r.partner_name}</Link> : <span style={{ color: '#9AA39C' }}>chưa có ở Danh mục chung</span>) },
          { title: 'Dư Nợ ĐK', align: 'right', render: (_, r: any) => pos(r.open_net) },
          { title: 'Dư Có ĐK', align: 'right', render: (_, r: any) => neg(r.open_net) },
          { title: 'PS Nợ', align: 'right', render: (_, r: any) => fmtMoney(r.debit) },
          { title: 'PS Có', align: 'right', render: (_, r: any) => fmtMoney(r.credit) },
          { title: 'Dư Nợ CK', align: 'right', render: (_, r: any) => <b>{pos(r.close_net)}</b> },
          { title: 'Dư Có CK', align: 'right', render: (_, r: any) => <b>{neg(r.close_net)}</b> },
        ],
      }}
      foot={<span>Cuối kỳ: Dư Nợ <b>{fmtMoney(tot((r) => Math.max(0, r.close_net)))}</b> · Dư Có <b>{fmtMoney(tot((r) => Math.max(0, -r.close_net)))}</b></span>} />
  )
}

// ---------- Chi phí – doanh thu theo công trình ----------
export function ProjectReport() {
  const [range, setRange] = useState<[Dayjs, Dayjs]>(yearRange())
  const [rows, setRows] = useState<any[]>([])
  const [loading, setLoading] = useState(false)
  useEffect(() => { setLoading(true); rpc('acc_project_report', { p_from: ymd(range[0]), p_to: ymd(range[1]) }).then(setRows).catch(() => setRows([])).finally(() => setLoading(false)) }, [range[0].valueOf(), range[1].valueOf()])
  const data = rows.map((r) => { const cost = ['c621', 'c622', 'c623', 'c627'].reduce((t, k) => t + Number(r[k]), 0); return { ...r, id: r.project_code, cost, gross: Number(r.revenue) - Number(r.cogs) } })
  const m = (k: string) => (_: any, r: any) => fmtMoney(r[k])
  return (
    <ListPage head={<PageHead title="Chi phí – doanh thu theo công trình" sub="Từ bút toán có ghi mã công trình. Bỏ bút toán kết chuyển với TK 911. CP trực tiếp = Nợ 621 + 622 + 623 + 627."
      actions={<Button onClick={() => exportExcel('Chi-phi-cong-trinh', [{ title: 'Công trình', key: 'project_code' }, { title: 'Tên', key: 'project_name' }, { title: 'NVL TT (621)', value: (r) => Number(r.c621) }, { title: 'NC TT (622)', value: (r) => Number(r.c622) }, { title: 'Máy TC (623)', value: (r) => Number(r.c623) }, { title: 'SX chung (627)', value: (r) => Number(r.c627) }, { title: 'Cộng CP', key: 'cost' }, { title: 'Doanh thu', value: (r) => Number(r.revenue) }, { title: 'Giá vốn', value: (r) => Number(r.cogs) }, { title: 'Lãi gộp', key: 'gross' }], data)}>Xuất Excel</Button>} />}
      toolbar={<DatePicker.RangePicker format="DD/MM/YYYY" value={range} allowClear={false} onChange={(v) => v && setRange(v as any)} />}
      table={{
        loading, dataSource: data as any, pagination: false,
        columns: [
          { title: 'Công trình', render: (_, r: any) => <b style={{ color: '#1F6B37' }}>{r.project_code}</b> },
          { title: 'Tên dự án (ERP)', render: (_, r: any) => r.project_name ?? <span style={{ color: '#9AA39C' }}>mã chưa có ở ERP</span> },
          { title: 'NVL TT', align: 'right', render: m('c621') }, { title: 'NC TT', align: 'right', render: m('c622') },
          { title: 'Máy TC', align: 'right', render: m('c623') }, { title: 'SX chung', align: 'right', render: m('c627') },
          { title: 'Cộng CP', align: 'right', render: (_, r: any) => <b>{fmtMoney(r.cost)}</b> },
          { title: 'Doanh thu', align: 'right', render: m('revenue') }, { title: 'Giá vốn', align: 'right', render: m('cogs') },
          { title: 'Lãi gộp', align: 'right', render: (_, r: any) => <b style={{ color: r.gross < 0 ? '#C62F28' : undefined }}>{fmtMoney(r.gross)}</b> },
        ],
      }} />
  )
}

// ---------- Danh mục tài khoản ----------
export function Accounts() {
  const acc = useAccounts()
  const [text, setText] = useState('')
  const view = acc.filter((a) => !text || `${a.code} ${a.name}`.toLowerCase().includes(text.toLowerCase()))
  const SIDE: Record<string, string> = { D: 'Dư Nợ', C: 'Dư Có', DC: 'Lưỡng tính' }
  return (
    <ListPage head={<PageHead title="Danh mục tài khoản" sub="Nhập từ app kế toán (Thông tư 99/2025/TT-BTC). Sửa ở app kế toán rồi nhập lại." actions={<Link to="/finance/import"><Button>Nhập lại</Button></Link>} />}
      toolbar={<Input allowClear placeholder="Tìm số hiệu, tên…" value={text} onChange={(e) => setText(e.target.value)} style={{ maxWidth: 300 }} />}
      table={{
        dataSource: view.map((a) => ({ ...a, id: a.code })) as any, pagination: { pageSize: 100, showSizeChanger: false },
        columns: [
          { title: 'Số hiệu', render: (_, a: any) => <b style={{ color: '#1F6B37', paddingLeft: (a.code.length - 3) * 10 }}>{a.code}</b> },
          { title: 'Tên tài khoản', render: (_, a: any) => (a.is_detail ? a.name : <b>{a.name}</b>) },
          { title: 'Tính chất', render: (_, a: any) => SIDE[a.balance_side] },
          { title: 'Theo dõi đối tượng', render: (_, a: any) => (a.track_partner ? 'Có' : '') },
          { title: 'Chi tiết', render: (_, a: any) => (a.is_detail ? <span className="tag green">Hạch toán được</span> : <span className="tag grey">Tổng hợp</span>) },
        ],
      }} />
  )
}

