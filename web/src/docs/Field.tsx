// Một ô nhập / hiển thị theo khai báo FieldDef (dùng ở form đầu chứng từ và bảng dòng chi tiết)
import { Checkbox, DatePicker, Input, InputNumber, Select } from 'antd'
import dayjs from 'dayjs'
import { decFormatter, decParser, fmtDate, fmtMoney, fmtQty, numFormatter, numParser } from '../lib/format'
import { REF, refLabel, useLookupTable } from './lookup'
import type { FieldDef, Rec } from './types'

export const isRO = (f: FieldDef, rec: Rec) => (typeof f.readOnly === 'function' ? f.readOnly(rec) : !!f.readOnly)

/** Chữ hiển thị của một giá trị (danh sách, chế độ Xem) */
export function fieldText(f: FieldDef, v: any, maps?: Record<string, Map<string, any>>): string {
  if (v === null || v === undefined || v === '') return ''
  switch (f.type) {
    case 'money': return fmtMoney(v)
    case 'qty': case 'num': return fmtQty(v)
    case 'pct': return fmtQty(v) + '%'
    case 'date': return fmtDate(v)
    case 'bool': return v ? 'Có' : 'Không'
    case 'select': return f.options?.find((o) => o[0] === v)?.[1] ?? String(v)
    case 'ref': return refLabel(f.ref!, maps?.[f.ref!]?.get(v)) || ''
    default: return String(v)
  }
}

export function RefSelect({ f, value, onChange, rec, disabled, size }: { f: FieldDef; value: any; onChange: (v: any, row?: any) => void; rec: Rec; disabled?: boolean; size?: 'small' }) {
  const rows = useLookupTable(f.ref)
  const opts = rows
    .filter((r) => r.id === value || ((r.active ?? true) && (!f.refFilter || f.refFilter(r, rec))))
    .map((r) => ({ value: r.id, label: refLabel(f.ref!, r), row: r }))
  return (
    <Select showSearch allowClear optionFilterProp="label" value={value ?? undefined} disabled={disabled} size={size}
      placeholder={REF[f.ref!] ? 'Chọn…' : ''} style={{ width: '100%', minWidth: 160 }} popupMatchSelectWidth={false}
      onChange={(v, o: any) => onChange(v ?? null, o?.row)} options={opts} />
  )
}

export function FieldInput({ f, value, onChange, rec, disabled, size }: {
  f: FieldDef; value: any; onChange: (v: any, row?: any) => void; rec: Rec; disabled?: boolean; size?: 'small'
}) {
  const dis = disabled || isRO(f, rec)
  const num = (decimals: number) => (
    <InputNumber value={value ?? null} disabled={dis} size={size} style={{ width: '100%', minWidth: 90 }} min={f.type === 'qty' || f.type === 'money' ? undefined : undefined}
      precision={decimals} formatter={decimals ? decFormatter : numFormatter} parser={decimals ? decParser : numParser} inputMode="decimal" onChange={(v) => onChange(v)} />
  )
  switch (f.type) {
    case 'money': return num(0)
    case 'qty': case 'num': return num(2)
    case 'pct': return <InputNumber value={value ?? null} disabled={dis} size={size} min={0} max={100} precision={2} addonAfter="%" style={{ width: '100%' }} onChange={(v) => onChange(v)} />
    case 'date': return <DatePicker value={value ? dayjs(value) : null} disabled={dis} size={size} format="DD/MM/YYYY" style={{ width: '100%' }} onChange={(d) => onChange(d ? d.format('YYYY-MM-DD') : null)} />
    case 'bool': return <Checkbox checked={!!value} disabled={dis} onChange={(e) => onChange(e.target.checked)}>{f.label}</Checkbox>
    case 'select': return <Select value={value ?? undefined} disabled={dis} size={size} allowClear={!f.required} style={{ width: '100%', minWidth: 140 }} popupMatchSelectWidth={false}
      options={f.options!.map(([v, l]) => ({ value: v, label: l }))} onChange={(v) => onChange(v ?? null)} />
    case 'ref': return <RefSelect f={f} value={value} onChange={onChange} rec={rec} disabled={dis} size={size} />
    case 'textarea': return <Input.TextArea value={value ?? ''} disabled={dis} autoSize={{ minRows: 2, maxRows: 6 }} onChange={(e) => onChange(e.target.value)} />
    default: return <Input value={value ?? ''} disabled={dis} size={size} onChange={(e) => onChange(e.target.value)} />
  }
}
