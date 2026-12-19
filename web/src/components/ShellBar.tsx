import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { AutoComplete, Dropdown, Input, Modal, Select } from 'antd'
import { AreaChartOutlined, ExportOutlined, ImportOutlined, InboxOutlined, ToolOutlined } from '@ant-design/icons'
import { sb } from '../lib/supabase'
import { useApp } from '../context'
import { useApp as useProject } from '../btc/context'
import { CONSTRUCTION_PERMS, MODULES, activeTab, moduleOfPath } from '../modules'
import type { ModuleDef, Need, Tab } from '../modules'
import { PasswordForm } from '../pages/Login'

/** Kiểm tra quyền theo khai báo trong modules.ts */
export function useCan() {
  const { isAdmin, perm } = useApp()
  return (need?: Need) => !need || (need === 'admin' ? isAdmin : perm(need[0], need[1]))
}

/** Ai được thấy phân hệ: need (mặc định Xem ở mã key) hoặc có Xem ở bất kỳ mã nào trong anyOf */
export function useAllowed() {
  const can = useCan()
  const { perm } = useApp()
  return (m: ModuleDef) => (m.anyOf ? m.anyOf.some((k) => perm(k, 'view')) || can(m.need) : can(m.need ?? [m.key, 'view']))
}

/** Ô "Hỏi, tìm hoặc ra lệnh". Hiện tại: tìm phân hệ, đối tác, dự án. Trợ lý AI cắm vào đây ở giai đoạn sau. */
export function GlobalSearch({ big = false }: { big?: boolean }) {
  const nav = useNavigate()
  const allowed = useAllowed()
  const { perm } = useApp()
  const [opts, setOpts] = useState<any[]>([])
  const [text, setText] = useState('')

  const search = async (s: string) => {
    setText(s)
    const t = s.trim()
    if (!t) return setOpts([])
    const low = t.toLowerCase()
    const mods = MODULES.filter((m) => allowed(m) && m.name.toLowerCase().includes(low))
      .map((m) => ({ value: 'm:' + m.path, label: <span>Phân hệ · <b>{m.name}</b></span> }))
    const like = `%${t.replace(/[%_,()]/g, '')}%`
    const [partners, projects] = await Promise.all([
      perm('catalog', 'view')
        ? sb.from('partners').select('id, code, name').or(`code.ilike.${like},name.ilike.${like}`).limit(5).then((r) => r.data || [])
        : Promise.resolve([]),
      sb.from('projects').select('id, code, name').or(`code.ilike.${like},name.ilike.${like}`).limit(5).then((r) => r.data || []),
    ])
    setOpts([
      ...(perm('ai', 'view') ? [{ value: 'a:' + t, label: <span>Hỏi trợ lý AI · <b>{t}</b></span> }] : []),
      ...mods,
      ...partners.map((p: any) => ({ value: 'm:/catalog/partners/' + p.id, label: <span>Đối tác · <b>{p.code}</b> {p.name}</span> })),
      ...projects.map((p: any) => ({ value: 'p:' + p.id, label: <span>Dự án · <b>{p.code}</b> {p.name}</span> })),
    ])
  }
  const { setProjectId } = useProject()

  return (
    <AutoComplete
      value={text}
      options={opts}
      onSearch={search}
      onSelect={(v: string) => {
        setText(''); setOpts([])
        if (v.startsWith('a:')) nav('/ai?q=' + encodeURIComponent(v.slice(2)))
        else if (v.startsWith('p:')) {
          // Dự án: người có quyền Thi công mở trang Thi công của dự án đó; người khác mở danh mục dự án
          setProjectId(v.slice(2)); nav(CONSTRUCTION_PERMS.some((m) => perm(m, 'view')) ? '/thi-cong' : '/catalog/projects')
        } else nav(v.slice(2))
      }}
      style={{ flex: big ? 1 : '1 1 260px', maxWidth: big ? 'none' : 480, marginLeft: big ? 0 : 'auto' }}
      notFoundContent={text.trim() ? 'Không tìm thấy' : null}
    >
      <Input
        size={big ? 'large' : 'middle'}
        aria-label="Hỏi, tìm hoặc ra lệnh"
        placeholder={big ? 'Hỏi, tìm hoặc ra lệnh: phân hệ, dự án, khách hàng… (Ctrl+K)' : 'Tìm toàn hệ thống… (Ctrl+K)'}
        prefix={<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#1F6B37" strokeWidth="1.8"><path d="M12 3l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" /></svg>}
        id={big ? 'global-search' : 'global-search-bar'}
      />
    </AutoComplete>
  )
}

/** Thanh chọn Dự án / Năm tài chính (giống thanh trên cùng của app BTC) */
function ProjectBar() {
  const { projects, projectId, setProjectId, years, year, setYear } = useProject()
  return (
    <div className="project-bar no-print">
      <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>Dự án
        <Select value={projectId ?? undefined} onChange={setProjectId} style={{ minWidth: 280 }} placeholder="Chọn dự án" showSearch optionFilterProp="label"
          options={projects.map((p) => ({ value: p.id, label: `${p.code} – ${p.name}` }))} />
      </label>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>Năm
        <Select value={year} onChange={setYear} style={{ width: 130 }} options={[...years].reverse().map((y) => ({ value: y, label: `Năm ${y}` }))} />
      </label>
    </div>
  )
}

/** Thanh dưới cùng trên điện thoại (giống app BTC) */
function BottomNav() {
  const { perm } = useApp()
  if (!perm('stock', 'edit')) return null
  return (
    <nav className="bottom-nav no-print" aria-label="Thao tác nhanh">
      <Link to="/stock/new?type=NK"><ImportOutlined />Nhập kho</Link>
      <Link to="/stock/new?type=XK"><ExportOutlined />Xuất thi công</Link>
      <Link to="/progress/update"><AreaChartOutlined />Tiến độ</Link>
      <Link to="/assets"><ToolOutlined />Tài sản</Link>
      <Link to="/reports/stock"><InboxOutlined />Tồn kho</Link>
    </nav>
  )
}

/** Thanh trên cùng dùng chung: về trang chủ, logo, tên phân hệ, tìm kiếm, tài khoản, hàng tab (có menu con) của phân hệ */
export function ShellBar({ home = false }: { home?: boolean }) {
  const loc = useLocation()
  const nav = useNavigate()
  const can = useCan()
  const { profile } = useApp()
  const [pwOpen, setPwOpen] = useState(false)
  const mod = home ? undefined : moduleOfPath(loc.pathname)
  const active = activeTab(mod, loc.pathname, loc.search)
  const initial = (profile?.full_name || profile?.email || '?').trim().split(/\s+/).pop()![0]?.toUpperCase()

  // Tab hiện khi có quyền; tab có menu con hiện khi còn ít nhất một mục con được phép
  const visible = (tabs: Tab[] = []): Tab[] => tabs.filter((t) => can(t.need)).map((t) => (t.children ? { ...t, children: visible(t.children) } : t))
    .filter((t) => !t.children || t.children.length)
  const tabs = visible(mod?.tabs)
  const showProjectBar = !!mod?.projectBar || loc.pathname === '/catalog/projects'

  return (
    <>
      <header className="shell no-print">
        <div className="shell-row">
          {!home && (
            <Link to="/" className="icon-btn" aria-label="Về trang chủ" title="Về trang chủ">
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" /></svg>
            </Link>
          )}
          <Link to="/" className="shell-brand">
            <img src="/logo-mark.png" alt="Logo Thiên Sơn Stone Group" />
            <b>Thiên Sơn <span>ERP</span></b>
          </Link>
          {mod && <><span className="shell-sep" aria-hidden="true" /><span className="shell-module">{mod.name}</span></>}
          {!home ? <GlobalSearch /> : <span style={{ flex: 1 }} />}
          <Dropdown
            trigger={['click']}
            menu={{
              items: [
                { key: 'me', label: <div><b>{profile?.full_name}</b><br /><small>{profile?.email}</small></div>, disabled: true },
                { type: 'divider' },
                { key: 'mine', label: 'Hồ sơ & đơn nghỉ phép của tôi', onClick: () => nav('/hr/cua-toi') },
                { key: 'pw', label: 'Đổi mật khẩu', onClick: () => setPwOpen(true) },
                { key: 'out', label: 'Đăng xuất', onClick: () => sb.auth.signOut() },
                { type: 'divider' },
                { key: 'ver', label: <small>Phiên bản v{__APP_VERSION__} · {__BUILD_DATE__}</small>, disabled: true },
              ],
            }}
          >
            <button type="button" className="avatar" aria-label={`Tài khoản ${profile?.full_name ?? ''}`}>{initial}</button>
          </Dropdown>
        </div>
        {!!tabs.length && (
          <nav className="shell-tabs" aria-label={`Mục của ${mod!.name}`}>
            {tabs.map((t) => t.children ? (
              <Dropdown key={t.label} trigger={['click', 'hover']}
                menu={{ items: t.children.map((c) => ({ key: c.path!, label: c.label })), onClick: (e) => nav(e.key), selectedKeys: [loc.pathname + loc.search] }}>
                <button type="button" className={'tab-dd' + (t === active || t.label === active?.label ? ' on' : '')}>{t.label} ▾</button>
              </Dropdown>
            ) : (
              <Link key={t.path} to={t.path!} className={t.label === active?.label ? 'on' : ''}>{t.label}</Link>
            ))}
          </nav>
        )}
        {pwOpen && (
          <Modal open title="Đổi mật khẩu" footer={null} onCancel={() => setPwOpen(false)} width={380}>
            <PasswordForm onDone={() => setPwOpen(false)} />
          </Modal>
        )}
      </header>
      {showProjectBar && <ProjectBar />}
      {mod?.key === 'construction' && <BottomNav />}
    </>
  )
}
