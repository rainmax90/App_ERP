import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Empty } from 'antd'
import dayjs from 'dayjs'
import { sb } from '../lib/supabase'
import { useApp } from '../context'
import { GROUPS, MODULES } from '../modules'
import { GlobalSearch, ShellBar, useAllowed } from '../components/ShellBar'
import { Icon } from '../components/Icon'

const WEEKDAY = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy']
const TABLE_NAME: Record<string, string> = {
  partners: 'Đối tác', projects: 'Dự án', departments: 'Phòng ban', units: 'Đơn vị tính',
  profiles: 'Người dùng', user_perms: 'Phân quyền', user_projects: 'Dự án được làm việc', auth_users: 'Tài khoản',
  items: 'Vật tư', zones: 'Vị trí', work_items: 'Hạng mục', crews: 'Tổ đội', cancel_reasons: 'Lý do hủy', expense_categories: 'Danh mục chi phí',
  positions: 'Chức vụ', work_sites: 'Địa điểm làm việc', hr_params: 'Tham số nhân sự', employees: 'Hồ sơ nhân viên', contracts: 'Hợp đồng lao động',
  hr_periods: 'Kỳ công', timesheets: 'Chấm công', leave_requests: 'Đơn nghỉ phép / công tác',
  warehouses: 'Kho', pos: 'PO', po_lines: 'Dòng PO', stock_vouchers: 'Phiếu kho', stock_lines: 'Dòng phiếu kho', assets: 'Thẻ tài sản / CCDC',
  asset_vouchers: 'Phiếu bàn giao', asset_voucher_lines: 'Dòng phiếu bàn giao', cash_vouchers: 'Phiếu thu chi', progress_updates: 'Tiến độ',
  period_locks: 'Khóa sổ', numbering_settings: 'Đánh số phiếu', fiscal_years: 'Năm tài chính',
}
const ACTION: Record<string, string> = { 'status:draft>posted': 'ghi sổ', 'status:posted>draft': 'đưa về Nháp', 'status:draft>sent': 'gửi', insert: 'tạo', update: 'sửa', delete: 'xóa', create_user: 'tạo tài khoản', reset_password: 'đặt lại mật khẩu' }

/** Trang chủ theo Phương án 5: dải trợ lý + ô phân hệ theo đơn vị + diễn biến trực tiếp */
export default function Home() {
  const { profile, perm } = useApp()
  const allowed = useAllowed()
  const [feed, setFeed] = useState<any[]>([])
  const [names, setNames] = useState<Record<string, string>>({})
  const canLog = perm('system', 'view')

  // Diễn biến: 8 thay đổi mới nhất; tự cập nhật khi có thay đổi mới (Supabase Realtime)
  useEffect(() => {
    if (!canLog) return
    const load = async () => {
      const { data } = await sb.from('audit_log').select('id, at, user_id, table_name, action, new_data, old_data').order('at', { ascending: false }).limit(8)
      setFeed(data || [])
      const ids = [...new Set((data || []).map((r) => r.user_id).filter(Boolean))]
      if (ids.length) {
        const { data: p } = await sb.from('profiles').select('id, full_name, email').in('id', ids)
        setNames(Object.fromEntries((p || []).map((x) => [x.id, x.full_name || x.email])))
      }
    }
    load()
    const ch = sb.channel('home-feed').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'audit_log' }, load).subscribe()
    return () => { sb.removeChannel(ch) }
  }, [canLog])

  const now = dayjs()
  const groups = GROUPS.map((g) => ({ g, mods: MODULES.filter((m) => m.group === g && allowed(m)) })).filter((x) => x.mods.length)

  return (
    <>
      <ShellBar home />
      <section className="hero" aria-label="Hỏi trợ lý">
        <div className="hero-in">
          <div>
            <h1>Chào {profile?.full_name || 'anh/chị'}</h1>
            <p>{WEEKDAY[now.day()]}, {now.format('DD/MM/YYYY')}</p>
          </div>
          <GlobalSearch big />
        </div>
      </section>
      <main className="page">
        <div className="split">
          <div className="main">
            {!groups.length && <div className="card card-pad"><Empty description="Tài khoản chưa được phân quyền phân hệ nào. Liên hệ Ban Quản trị hệ thống." /></div>}
            {groups.map(({ g, mods }) => (
              <section key={g} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <h2 className="grp-title">{g}</h2>
                <div className="tiles">
                  {mods.map((m) => (
                    <Link key={m.key} to={m.path} className={'tile' + (m.ready ? '' : ' off')}>
                      <span className="ic"><Icon d={m.icon} /></span>
                      <span><b>{m.name}</b><small>{m.ready ? 'Đang dùng' : 'Đang xây dựng'}</small></span>
                    </Link>
                  ))}
                </div>
              </section>
            ))}
          </div>
          <aside className="side">
            <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }} aria-label="Hệ thống tự phát hiện">
              <h2>Hệ thống tự phát hiện</h2>
              <small style={{ color: '#5B635D' }}>Cảnh báo (tiến độ chậm, hồ sơ sắp quá hạn, tồn kho thiếu…) sẽ hiện ở đây khi các phân hệ chạy.</small>
            </section>
            {canLog && (
              <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }} aria-label="Diễn biến trực tiếp">
                <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: '#C62F28' }} />Diễn biến trực tiếp</h2>
                {!feed.length ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có thay đổi" /> : feed.map((r) => {
                  const d = r.new_data || r.old_data || {}
                  return (
                    <div key={r.id} style={{ display: 'flex', gap: 10, fontSize: 13, lineHeight: 1.45, paddingBottom: 8, borderBottom: '1px solid #EEF0EE' }}>
                      <span style={{ flex: 'none', width: 40, color: '#5B635D', fontSize: 12 }}>{dayjs(r.at).format('HH:mm')}</span>
                      <span><b>{names[r.user_id] || 'Hệ thống'}</b> {ACTION[r.action] ?? r.action} {TABLE_NAME[r.table_name] ?? r.table_name} {d.code || d.full_name || d.email || ''}</span>
                    </div>
                  )
                })}
                <Link to="/system/log" style={{ fontSize: 13, fontWeight: 600 }}>Xem toàn bộ nhật ký →</Link>
              </section>
            )}
          </aside>
        </div>
      </main>
    </>
  )
}
