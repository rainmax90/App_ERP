import { useEffect, useState } from 'react'
import { App as AntApp, Select } from 'antd'
import { sb, q } from '../../lib/supabase'
import { fmtDateTime as dateTime } from '../../lib/format'
import { ListPage, PageHead } from '../../components/templates'

const TABLES: Record<string, string> = {
  partners: 'Đối tác', projects: 'Dự án', departments: 'Phòng ban', units: 'Đơn vị tính',
  profiles: 'Người dùng', user_perms: 'Phân quyền', user_projects: 'Dự án được làm việc', auth_users: 'Tài khoản',
  items: 'Vật tư', zones: 'Vị trí', work_items: 'Hạng mục', crews: 'Tổ đội', cancel_reasons: 'Lý do hủy', expense_categories: 'Danh mục chi phí',
  positions: 'Chức vụ', work_sites: 'Địa điểm làm việc', hr_params: 'Tham số nhân sự', employees: 'Hồ sơ nhân viên', contracts: 'Hợp đồng lao động',
  hr_periods: 'Kỳ công', timesheets: 'Chấm công', leave_requests: 'Đơn nghỉ phép / công tác',
  warehouses: 'Kho', pos: 'PO', po_lines: 'Dòng PO', stock_vouchers: 'Phiếu kho', stock_lines: 'Dòng phiếu kho', assets: 'Thẻ tài sản / CCDC',
  asset_vouchers: 'Phiếu bàn giao', asset_voucher_lines: 'Dòng phiếu bàn giao', cash_vouchers: 'Phiếu thu chi', progress_updates: 'Tiến độ',
  period_locks: 'Khóa sổ', numbering_settings: 'Đánh số phiếu', fiscal_years: 'Năm tài chính',
}
const ACTION: Record<string, string> = { 'status:draft>posted': 'ghi sổ', 'status:posted>draft': 'đưa về Nháp', 'status:draft>sent': 'gửi', insert: 'Tạo', update: 'Sửa', delete: 'Xóa', create_user: 'Tạo tài khoản', reset_password: 'Đặt lại mật khẩu' }

/** ② Danh sách: Nhật ký hệ thống (chỉ xem, không ai sửa / xóa được) */
export default function AuditLog() {
  const { message } = AntApp.useApp()
  const [rows, setRows] = useState<any[]>([])
  const [names, setNames] = useState<Record<string, string>>({})
  const [table, setTable] = useState<string | undefined>()
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    setLoading(true)
    let b: any = sb.from('audit_log').select('*').order('at', { ascending: false }).limit(500)
    if (table) b = b.eq('table_name', table)
    Promise.all([q(b), q(sb.from('profiles').select('id, full_name, email'))])
      .then(([r, p]: any) => { setRows(r); setNames(Object.fromEntries(p.map((x: any) => [x.id, x.full_name || x.email]))) })
      .catch((e) => message.error(e.message)).finally(() => setLoading(false))
  }, [table])

  return (
    <ListPage
      head={<PageHead title="Nhật ký hệ thống" sub="500 thay đổi gần nhất" />}
      toolbar={<Select allowClear placeholder="Loại dữ liệu: Tất cả" style={{ width: 240 }} value={table} onChange={setTable} options={Object.entries(TABLES).map(([value, label]) => ({ value, label }))} />}
      table={{
        loading, dataSource: rows.map((r) => ({ ...r, id: String(r.id) })),
        columns: [
          { title: 'Thời điểm', dataIndex: 'at', width: 150, render: dateTime },
          { title: 'Người làm', dataIndex: 'user_id', width: 200, render: (v) => names[v] || 'Hệ thống' },
          { title: 'Dữ liệu', dataIndex: 'table_name', width: 170, render: (v) => TABLES[v] ?? v },
          { title: 'Thao tác', dataIndex: 'action', width: 140, render: (v) => ACTION[v] ?? v },
          { title: 'Mã / tên', render: (_, r) => { const d = r.new_data || r.old_data || {}; return [d.code, d.name || d.full_name || d.email || d.module].filter(Boolean).join(' – ') } },
        ],
      }}
    />
  )
}
