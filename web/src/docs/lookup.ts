// Danh mục tra cứu dùng chung cho các phân hệ mới (đối tác, dự án, vật tư, kho…): nạp một lần, dùng nhiều nơi.
// Sau khi lưu vào một bảng thì gọi invalidate(bảng) để lần sau nạp lại.
import { useEffect, useState } from 'react'
import { sb, fetchAll } from '../lib/supabase'

type Spec = { select: string; order: string; label: (r: any) => string }
const code = (r: any) => `${r.code} – ${r.name}`
export const REF: Record<string, Spec> = {
  partners: { select: 'id, code, name, is_customer, is_supplier, customer_type', order: 'code', label: code },
  projects: { select: 'id, code, name, customer_id, active', order: 'code', label: code },
  items: { select: 'id, code, name, unit_id, kind, spec, active', order: 'code', label: code },
  units: { select: 'id, code, name', order: 'code', label: (r) => r.name },
  warehouses: { select: 'id, code, name, kind, project_id, active', order: 'code', label: code },
  crews: { select: 'id, code, name, leader', order: 'code', label: code },
  profiles: { select: 'id, full_name, email, active', order: 'email', label: (r) => r.full_name || r.email },
  employees: { select: 'id, code, full_name, status, department_id', order: 'code', label: (r) => `${r.code} – ${r.full_name}` },
  departments: { select: 'id, code, name', order: 'code', label: (r) => r.name },
  opportunities: { select: 'id, no, name, investor_id, status', order: 'no', label: (r) => `${r.no} – ${r.name}` },
  partner_contacts: { select: 'id, full_name, partner_id, phone', order: 'full_name', label: (r) => r.full_name },
  boqs: { select: 'id, no, name, project_id, status, version', order: 'no', label: (r) => `${r.no} – ${r.name}` },
  sales_contracts: { select: 'id, no, contract_no, name, project_id, partner_id, vat_rate, retention_pct, status', order: 'no', label: (r) => `${r.contract_no} (${r.no})` },
  purchase_orders: { select: 'id, no, partner_id, status, warehouse_id, currency', order: 'no', label: (r) => r.no },
  production_orders: { select: 'id, no, product_item_id, status, warehouse_id, planned_qty', order: 'no', label: (r) => r.no },
  pos: { select: 'id, no, project_id, status', order: 'no', label: (r) => r.no || '(PO nháp)' },
}

const cache = new Map<string, Promise<any[]>>()
export function loadRef(table: string): Promise<any[]> {
  const spec = REF[table]
  if (!spec) return Promise.resolve([])
  let p = cache.get(table)
  if (!p) {
    p = fetchAll(() => sb.from(table).select(spec.select).order(spec.order)).catch(() => [])
    cache.set(table, p)
  }
  return p
}
export const invalidate = (...tables: string[]) => tables.forEach((t) => cache.delete(t))

/** Lấy danh mục (đã nạp thì dùng lại). */
export function useRef_(table?: string) {
  const [rows, setRows] = useState<any[]>([])
  useEffect(() => { if (table) loadRef(table).then(setRows) }, [table])
  return rows
}
export { useRef_ as useLookupTable }

/** Nhiều danh mục một lúc, trả về map bảng → (id → dòng) để hiện tên trong danh sách */
export function useRefMaps(tables: string[]) {
  const [maps, setMaps] = useState<Record<string, Map<string, any>>>({})
  const key = [...new Set(tables)].sort().join(',')
  useEffect(() => {
    const list = key ? key.split(',') : []
    Promise.all(list.map(loadRef)).then((all) => setMaps(Object.fromEntries(list.map((t, i) => [t, new Map(all[i].map((r) => [r.id, r]))]))))
  }, [key])
  return maps
}

export const refLabel = (table: string, row: any) => (row ? REF[table]?.label(row) ?? row.name ?? row.id : '')
