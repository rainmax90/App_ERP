// Bảng dòng chi tiết dùng chung: thêm / sửa / xóa dòng, thành tiền tự tính (làm tròn từng dòng rồi cộng),
// nhập dòng từ Excel theo tiêu đề cột, xuất Excel.
import { useRef } from 'react'
import dayjs from 'dayjs'
import { App as AntApp, Button, Table, Upload } from 'antd'
import { fmtMoney, fmtQty } from '../lib/format'
import { exportExcel } from '../btc/lib/excel'
import { readRows, norm } from '../btc/lib/importer'
import { enterToNext, focusLastRow } from '../hotkeys'
import { FieldInput, fieldText } from './Field'
import { loadRef } from './lookup'
import type { LinesDef, Rec } from './types'

let tmp = 0
export const newKey = () => `new-${++tmp}`
export const lineAmount = (def: LinesDef, r: Rec) => {
  if (!def.amount) return 0
  const v = Number(r[def.amount.qty] || 0) * Number(r[def.amount.price] || 0)
  const d = def.amount.decimals ?? 0
  return Math.round(v * 10 ** d) / 10 ** d
}
export const linesTotal = (def: LinesDef | undefined, rows: Rec[]) => (def?.amount ? rows.reduce((s, r) => s + lineAmount(def, r), 0) : 0)

export function LinesEditor({ def, rows, setRows, editing, rec, maps, extraCols }: {
  def: LinesDef; rows: Rec[]; setRows: (r: Rec[]) => void; editing: boolean; rec: Rec
  maps: Record<string, Map<string, any>>; extraCols?: any[]
}) {
  const { message } = AntApp.useApp()
  const box = useRef<HTMLDivElement>(null)
  const set = (key: string, patch: Rec) => setRows(rows.map((r) => (r._key === key ? { ...r, ...patch } : r)))
  const add = () => { setRows([...rows, { _key: newKey(), sort: rows.length }]); if (box.current) focusLastRow(box.current) }
  const money = (n: number) => (def.amount?.decimals === 2 ? fmtQty(n) : fmtMoney(n))

  // Nhập Excel: cột khớp theo tên (không phân biệt hoa thường, dấu). Cột danh mục khớp theo mã hoặc tên.
  const importExcel = async (file: File) => {
    try {
      const xs = await readRows(file)
      const refs: Record<string, any[]> = {}
      for (const f of def.fields.filter((x) => x.type === 'ref')) refs[f.ref!] = await loadRef(f.ref!)
      const out: Rec[] = []; const errs: string[] = []
      for (const x of xs) {
        const r: Rec = { _key: newKey() }
        for (const f of def.fields) {
          const k = Object.keys(x).find((h) => norm(h) === norm(f.label) || norm(h) === norm(f.name))
          if (!k) continue
          const v = x[k]
          if (v === '' || v === null || v === undefined) continue
          if (f.type === 'ref') {
            const hit = refs[f.ref!].find((o) => norm(o.code) === norm(v) || norm(o.name) === norm(v))
            if (!hit) { errs.push(`Dòng ${x.__n}: không có "${v}" trong ${f.label}`); continue }
            r[f.name] = hit.id
            Object.assign(r, f.onPick?.(hit.id, hit, r) || {})
          } else if (['qty', 'money', 'num', 'pct'].includes(f.type || '')) {
            const n = typeof v === 'number' ? v : Number(String(v).replace(/\./g, '').replace(',', '.'))
            if (Number.isNaN(n)) { errs.push(`Dòng ${x.__n}: ${f.label} "${v}" không phải số`); continue }
            r[f.name] = Math.round(n * 100) / 100
          } else if (f.type === 'date') r[f.name] = v instanceof Date ? dayjs(v).format('YYYY-MM-DD') : String(v)
          else r[f.name] = String(v)
        }
        const missing = def.fields.filter((f) => f.required && (r[f.name] === undefined || r[f.name] === ''))
        if (missing.length) errs.push(`Dòng ${x.__n}: thiếu ${missing.map((m) => m.label).join(', ')}`)
        else out.push(r)
      }
      setRows([...rows, ...out.map((r, i) => ({ ...r, sort: rows.length + i }))])
      if (errs.length) message.warning({ content: <div>Đã thêm {out.length} dòng, bỏ {errs.length} dòng lỗi:<br />{errs.slice(0, 8).map((e) => <div key={e}>{e}</div>)}{errs.length > 8 && '…'}</div>, duration: 10 })
      else message.success(`Đã thêm ${out.length} dòng từ Excel – kiểm tra rồi bấm F3 để ghi`)
    } catch (e: any) { message.error('Không đọc được file: ' + e.message) }
    return false
  }
  const toExcel = () => exportExcel(`${def.title}.xlsx`, [
    ...def.fields.map((f) => ({ title: f.label, value: (r: Rec) => (['qty', 'money', 'num', 'pct'].includes(f.type || '') ? Number(r[f.name] ?? 0) : fieldText(f, r[f.name], maps)) })),
    ...(def.amount ? [{ title: def.amount.label || 'Thành tiền', value: (r: Rec) => lineAmount(def, r) }] : []),
  ], rows)

  const cols: any[] = [
    { title: '#', width: 44, render: (_: any, __: any, i: number) => i + 1 },
    ...def.fields.map((f) => ({
      title: f.label + (editing && f.required ? ' *' : ''), key: f.name, width: f.width,
      align: ['qty', 'money', 'num', 'pct'].includes(f.type || '') ? 'right' as const : undefined,
      render: (_: any, r: Rec) => editing
        ? <FieldInput f={f} value={r[f.name]} rec={{ ...rec, ...r }} size="small"
            onChange={(v, row) => set(r._key, { [f.name]: v, ...(f.onPick?.(v, row, r) || {}) })} />
        : fieldText(f, r[f.name], maps),
    })),
    ...(extraCols || []),
    ...(def.amount ? [{ title: def.amount.label || 'Thành tiền', key: '_amt', align: 'right' as const, width: 130, render: (_: any, r: Rec) => <b>{money(lineAmount(def, r))}</b> }] : []),
    ...(editing ? [{ title: '', width: 44, render: (_: any, r: Rec) => <Button size="small" type="text" danger aria-label="Xóa dòng" onClick={() => setRows(rows.filter((x) => x._key !== r._key))}>✕</Button> }] : []),
  ]

  return (
    <section className="card" style={{ overflow: 'hidden' }}>
      <div className="list-toolbar" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <h2 style={{ margin: 0, flex: 1 }}>{def.title} <small style={{ fontWeight: 400, color: '#5B635D' }}>· {rows.length} dòng</small></h2>
        {editing && <Button onClick={add}>+ Thêm dòng</Button>}
        {editing && def.excel && <Upload accept=".xlsx,.xls" showUploadList={false} beforeUpload={importExcel}><Button>Nhập dòng từ Excel</Button></Upload>}
        {def.excel && !!rows.length && <Button onClick={toExcel}>Xuất Excel</Button>}
      </div>
      <div ref={box} onKeyDownCapture={editing ? enterToNext(() => add()) : undefined}>
        <Table className="lines-table" size="small" rowKey="_key" dataSource={rows} columns={cols} scroll={{ x: 'max-content' }}
          pagination={rows.length > 100 ? { pageSize: 100, showSizeChanger: false } : false}
          summary={() => def.amount && rows.length ? (
            <Table.Summary.Row>
              <Table.Summary.Cell index={0} colSpan={cols.length - (editing ? 2 : 1)} align="right"><b>Cộng</b></Table.Summary.Cell>
              <Table.Summary.Cell index={1} align="right"><b>{money(linesTotal(def, rows))}</b></Table.Summary.Cell>
              {editing && <Table.Summary.Cell index={2} />}
            </Table.Summary.Row>
          ) : null} />
      </div>
      {editing && def.excel && <div className="list-foot">Excel: dòng đầu là tiêu đề cột, đặt đúng tên như bảng ({def.fields.map((f) => f.label).join(', ')}). Cột danh mục ghi mã hoặc tên. Enter ở ô cuối = thêm dòng.</div>}
    </section>
  )
}
