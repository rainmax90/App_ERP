import type { ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Spin } from 'antd'
import { configured } from './lib/supabase'
import { useApp } from './context'
import type { Act } from './context'
import { useApp as useProject } from './btc/context'
import { NoProject } from './btc/components'
import { ShellBar } from './components/ShellBar'
import { CONSTRUCTION_PERMS, HR_PERMS } from './modules'
import Login, { ChangePasswordPage, SetupHelp } from './pages/Login'
import Home from './pages/Home'
import ComingSoon from './pages/ComingSoon'
import CatalogHome from './pages/catalog/CatalogHome'
import Partners from './pages/catalog/Partners'
import PartnerForm from './pages/catalog/PartnerForm'
import SimpleCatalog from './pages/catalog/SimpleCatalog'
import Users from './pages/system/Users'
import AuditLog from './pages/system/AuditLog'
// Ban Thi công (chuyển nguyên từ app BTC)
import Dashboard from './btc/pages/Dashboard'
import Items from './btc/pages/catalog/Items'
import ProjectTree from './btc/pages/catalog/ProjectTree'
import SmallCatalogs from './btc/pages/catalog/SmallCatalogs'
import PoList from './btc/pages/po/PoList'
import PoForm from './btc/pages/po/PoForm'
import StockList from './btc/pages/stock/StockList'
import StockForm from './btc/pages/stock/StockForm'
import AssetRegister from './btc/pages/assets/AssetRegister'
import AssetCardForm from './btc/pages/assets/AssetCardForm'
import AssetVoucherList from './btc/pages/assets/AssetVoucherList'
import AssetVoucherForm from './btc/pages/assets/AssetVoucherForm'
import CashList from './btc/pages/cash/CashList'
import CashForm from './btc/pages/cash/CashForm'
import StockReport from './btc/pages/reports/StockReport'
import IssueReport from './btc/pages/reports/IssueReport'
import ReturnCancelReport from './btc/pages/reports/ReturnCancelReport'
import SupplyReport from './btc/pages/reports/SupplyReport'
import CashReport from './btc/pages/reports/CashReport'
import ProgressReport from './btc/pages/reports/ProgressReport'
import ProgressUpdate from './btc/pages/progress/ProgressUpdate'
import FiscalYears from './btc/pages/system/FiscalYears'
import OpeningBalances from './btc/pages/system/OpeningBalances'
import Numbering from './btc/pages/system/Numbering'
import Locks from './btc/pages/system/Locks'
import PrintPage from './btc/pages/print/PrintPage'
// Nhân sự (chuyển từ HRM V2.0)
import HrShell from './hr/HrShell'
import HrHome from './hr/HrHome'
import NhanVien from './hr/pages/NhanVien'
import ChamCong from './hr/pages/ChamCong'
import NghiPhep from './hr/pages/NghiPhep'
import CuaToi from './hr/pages/CuaToi'

const Denied = () => <main className="page"><div className="card card-pad">Bạn không có quyền xem trang này.</div></main>

/** Chặn trang khi không có quyền (DB cũng chặn lần nữa bằng RLS) */
function Need({ module, act = 'view', admin, any, children }: { module?: string; act?: Act; admin?: boolean; any?: string[]; children: ReactNode }) {
  const { perm, isAdmin } = useApp()
  const ok = admin ? isAdmin : any ? any.some((m) => perm(m, 'view')) : perm(module!, act)
  return ok ? <>{children}</> : <Denied />
}

/** Màn hình Ban Thi công: giữ khung trang của BTC (.content) và yêu cầu có dự án như BTC */
function Btc({ module, any, children }: { module?: string; any?: string[]; children: ReactNode }) {
  const { projectId, isAdmin } = useProject()
  return (
    <Need module={module} any={any}>
      <div className="content">{!projectId && !isAdmin ? <NoProject /> : children}</div>
    </Need>
  )
}

export default function App() {
  const { session, loading, profile, recovery } = useApp()
  const loc = useLocation()
  if (!configured) return <SetupHelp />
  if (loading) return <div style={{ padding: 80, textAlign: 'center' }}><Spin size="large" /></div>
  if (!session) return <Login />
  if (profile && !profile.active) return <main className="page"><div className="card card-pad">Tài khoản đã ngừng hoạt động. Liên hệ Ban Quản trị hệ thống.</div></main>
  if (profile?.must_change_password || recovery) return <ChangePasswordPage />
  if (loc.pathname === '/') return <Home />
  if (loc.pathname.startsWith('/print/')) return <Routes><Route path="/print/:kind/:id" element={<PrintPage />} /></Routes>

  return (
    <>
      <ShellBar />
      <Routes>
        {/* Danh mục chung */}
        <Route path="/catalog" element={<Need any={['catalog', 'zone']}><CatalogHome /></Need>} />
        <Route path="/catalog/partners" element={<Need module="catalog"><Partners /></Need>} />
        <Route path="/catalog/partners/:id" element={<Need module="catalog"><PartnerForm /></Need>} />
        <Route path="/catalog/departments" element={<Need module="catalog"><SimpleCatalog kind="departments" /></Need>} />
        <Route path="/catalog/items" element={<Btc module="catalog"><Items /></Btc>} />
        <Route path="/catalog/projects" element={<Need module="zone"><div className="content"><ProjectTree /></div></Need>} />
        <Route path="/catalog/small" element={<Btc module="catalog"><SmallCatalogs /></Btc>} />
        <Route path="/catalog/units" element={<Navigate to="/catalog/small" replace />} />

        {/* Ban Thi công – đúng menu app BTC */}
        <Route path="/thi-cong" element={<Btc any={CONSTRUCTION_PERMS}><Dashboard /></Btc>} />
        <Route path="/po" element={<Btc module="po"><PoList /></Btc>} />
        <Route path="/po/:id" element={<Btc module="po"><PoForm key={loc.pathname} /></Btc>} />
        <Route path="/stock" element={<Btc module="stock"><StockList /></Btc>} />
        <Route path="/stock/:id" element={<Btc module="stock"><StockForm key={loc.pathname + loc.search} /></Btc>} />
        <Route path="/assets" element={<Btc module="asset"><AssetRegister /></Btc>} />
        <Route path="/assets/card/:id" element={<Btc module="asset"><AssetCardForm key={loc.pathname} /></Btc>} />
        <Route path="/assets/vouchers" element={<Btc module="asset"><AssetVoucherList /></Btc>} />
        <Route path="/assets/vouchers/:id" element={<Btc module="asset"><AssetVoucherForm key={loc.pathname + loc.search} /></Btc>} />
        <Route path="/cash" element={<Btc module="cash"><CashList /></Btc>} />
        <Route path="/cash/:id" element={<Btc module="cash"><CashForm key={loc.pathname + loc.search} /></Btc>} />
        <Route path="/progress/update" element={<Btc module="progress"><ProgressUpdate /></Btc>} />
        <Route path="/reports/stock" element={<Btc module="report"><StockReport /></Btc>} />
        <Route path="/reports/issue" element={<Btc module="report"><IssueReport /></Btc>} />
        <Route path="/reports/return-cancel" element={<Btc module="report"><ReturnCancelReport /></Btc>} />
        <Route path="/reports/supply" element={<Btc module="report"><SupplyReport /></Btc>} />
        <Route path="/reports/progress" element={<Btc module="report"><ProgressReport /></Btc>} />
        <Route path="/reports/cash" element={<Btc module="cash"><CashReport /></Btc>} />
        <Route path="/system/years" element={<Btc any={CONSTRUCTION_PERMS}><FiscalYears /></Btc>} />
        <Route path="/system/opening" element={<Btc module="system"><OpeningBalances /></Btc>} />
        <Route path="/system/numbering" element={<Btc module="system"><Numbering /></Btc>} />
        <Route path="/system/locks" element={<Btc module="lock"><Locks /></Btc>} />

        {/* Quản trị hệ thống */}
        <Route path="/hr" element={<Need any={HR_PERMS}><HrHome /></Need>} />
        <Route path="/hr/nhan-vien" element={<Need module="hr"><HrShell><NhanVien /></HrShell></Need>} />
        <Route path="/hr/cham-cong" element={<Need module="timesheet"><HrShell period><ChamCong /></HrShell></Need>} />
        <Route path="/hr/nghi-phep" element={<Need module="leave"><HrShell><NghiPhep /></HrShell></Need>} />
        <Route path="/hr/cua-toi" element={<HrShell><CuaToi /></HrShell>} />
        <Route path="/hr/danh-muc/chuc-vu" element={<Need module="hr"><SimpleCatalog key="pos" kind="positions" /></Need>} />
        <Route path="/hr/danh-muc/dia-diem" element={<Need module="hr"><SimpleCatalog key="ws" kind="work_sites" /></Need>} />
        <Route path="/hr/danh-muc/tham-so" element={<Need module="hr"><SimpleCatalog key="par" kind="hr_params" /></Need>} />
        <Route path="/system/users" element={<Need admin><Users /></Need>} />
        <Route path="/system/log" element={<Need module="system"><AuditLog /></Need>} />
        <Route path="/m/:key" element={<ComingSoon />} />
        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
    </>
  )
}
